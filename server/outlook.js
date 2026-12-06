import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const OUTLOOK_CALLBACK = '/api/plan/email/outlook/callback';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Read';
const TIMEOUT_MS = 8000;
const DAY_MS = 86400000;

function outlookError(code, message) {
  return Object.assign(new Error(message), { code });
}

export function outlookConfig() {
  const clientId = process.env.OUTLOOK_CLIENT_ID?.trim();
  const clientSecret = process.env.OUTLOOK_CLIENT_SECRET?.trim();
  const redirectUri = process.env.OUTLOOK_REDIRECT_URI?.trim();
  const tenant = process.env.OUTLOOK_TENANT?.trim() || 'consumers';
  const key = Buffer.from(process.env.OUTLOOK_TOKEN_ENCRYPTION_KEY || '', 'base64');
  let callback;
  try { callback = new URL(redirectUri); } catch { return null; }
  const local = callback.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(callback.hostname);
  if (!clientId || !clientSecret || key.length !== 32 || !['consumers', 'common'].includes(tenant)
      || (!local && callback.protocol !== 'https:') || callback.pathname !== OUTLOOK_CALLBACK
      || callback.username || callback.password || callback.search || callback.hash) return null;
  return {
    clientId, clientSecret, redirectUri, key,
    secureCookie: !local,
    authority: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0`
  };
}

export function outlookAuthorizationUrl(config, state, verifier) {
  const url = new URL(config.authority + '/authorize');
  url.search = new URLSearchParams({
    client_id: config.clientId, redirect_uri: config.redirectUri, response_type: 'code', response_mode: 'query',
    scope: SCOPE, prompt: 'select_account', state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  });
  return url.href;
}

function encryptTokens(tokens, config, sessionId) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', config.key, iv);
  cipher.setAAD(Buffer.from(sessionId));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString('base64url')).join('.');
}

function decryptTokens(value, config, sessionId) {
  try {
    const [iv, tag, encrypted] = value.split('.').map(part => Buffer.from(part, 'base64url'));
    const decipher = createDecipheriv('aes-256-gcm', config.key, iv);
    decipher.setAAD(Buffer.from(sessionId));
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'));
  } catch {
    throw outlookError('auth_expired', 'Outlook 授权无法读取，请重新连接。');
  }
}

async function getTokens(config, grant, previous = {}) {
  const res = await fetch(config.authority + '/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, scope: SCOPE, ...grant }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.access_token !== 'string' || !data.access_token) {
    if (data.error === 'invalid_grant' || data.error === 'interaction_required') {
      throw outlookError('auth_expired', 'Outlook 授权已失效，请重新连接。');
    }
    throw outlookError('outlook_error', '暂时无法获取 Outlook 授权，请稍后重试。');
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || previous.refreshToken || '',
    expiresAt: Date.now() + (Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600) * 1000
  };
}

function graphRequest(path, accessToken, prefer) {
  return fetch(GRAPH + path, {
    headers: { Authorization: `Bearer ${accessToken}`, ...(prefer ? { Prefer: prefer } : {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error'
  });
}

export async function connectOutlook(config, code, verifier, sessionId) {
  const tokens = await getTokens(config, {
    grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: config.redirectUri
  });
  const res = await graphRequest('/me?$select=id,mail,userPrincipalName', tokens.accessToken);
  if (!res.ok) throw outlookError('outlook_error', '暂时无法读取 Outlook 账号，请重新连接。');
  const profile = await res.json();
  if (typeof profile.id !== 'string' || !profile.id) throw outlookError('outlook_error', '无法确认 Outlook 账号。');
  return {
    account: String(profile.mail || profile.userPrincipalName || '').slice(0, 254),
    mailboxId: profile.id,
    tokens: encryptTokens(tokens, config, sessionId)
  };
}

export async function fetchOutlookMails(config, connection, sessionId, onRefresh) {
  let tokens = decryptTokens(connection.tokens, config, sessionId);
  const refresh = async () => {
    if (!tokens.refreshToken) throw outlookError('auth_expired', 'Outlook 授权已失效，请重新连接。');
    tokens = await getTokens(config, { grant_type: 'refresh_token', refresh_token: tokens.refreshToken }, tokens);
    onRefresh(encryptTokens(tokens, config, sessionId));
  };
  const expiresSoon = tokens.expiresAt <= Date.now() + 60000;
  if (expiresSoon) await refresh();
  const query = new URLSearchParams({
    $select: 'id,subject,from,receivedDateTime,body,bodyPreview',
    $filter: `receivedDateTime ge ${new Date(Date.now() - 30 * DAY_MS).toISOString()}`,
    $orderby: 'receivedDateTime desc',
    $top: '10'
  });
  const prefer = 'outlook.body-content-type="text", IdType="ImmutableId"';
  const read = () => graphRequest('/me/mailFolders/inbox/messages?' + query, tokens.accessToken, prefer);
  let res = await read();
  if (res.status === 401 && !expiresSoon) {
    await refresh();
    res = await read();
  }
  if (res.status === 401 || res.status === 403) throw outlookError('auth_expired', 'Outlook 读信权限已失效，请重新连接。');
  if (res.status === 429) throw outlookError('outlook_rate_limited', 'Outlook 暂时限制同步频率，请稍后再试。');
  if (!res.ok) throw outlookError('outlook_error', '暂时无法同步 Outlook 邮件，请稍后再试。');
  const data = await res.json();
  if (!Array.isArray(data.value)) throw outlookError('outlook_error', 'Outlook 邮件响应异常，请稍后重试。');
  const mails = data.value.slice(0, 10).filter(mail => typeof mail?.id === 'string' && mail.id);
  return Promise.all(mails.map(async mail => {
    const subject = String(mail.subject || '无主题').slice(0, 160);
    const snippet = String(mail.bodyPreview || '').slice(0, 200);
    const id = createHash('sha256').update(connection.mailboxId).update('\0').update(mail.id).digest('base64url');
    let body = mail.body?.contentType === 'text' ? mail.body.content : '';
    if (mail.body?.contentType === 'html') {
      /* 列表接口有时返回 HTML，单封接口可单独请求纯文本，避免截掉正文后半的截止日期。 */
      const detail = await graphRequest('/me/messages/' + encodeURIComponent(mail.id) + '?$select=body', tokens.accessToken, prefer)
        .then(response => response.ok ? response.json() : null)
        .catch(() => null);
      if (detail?.body?.contentType === 'text') body = detail.body.content;
    }
    return {
      id: `outlook-${id}`,
      subject,
      from: String(mail.from?.emailAddress?.address || '').slice(0, 254),
      label: `Outlook：${subject}`,
      snippet,
      body: String(body || snippet).slice(0, 2000)
    };
  }));
}
