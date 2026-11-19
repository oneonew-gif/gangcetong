/* 知乎开放平台接入：服务端调用「知乎搜索」API。
   文档：https://developer.zhihu.com/ （GET /api/v1/content/zhihu_search，Bearer 鉴权）
   Access Secret 只存在于服务端环境变量 ZHIHU_ACCESS_SECRET：不进前端、不进仓库、不进日志。
   检索词只由政策名称与来港目的等粗粒度枚举生成，姓名、证件号等个人字段不会进入请求。 */

const API_URL = 'https://developer.zhihu.com/api/v1/content/zhihu_search';
const TIMEOUT_MS = 8000;
/* 公共搜索结果按合理有效期缓存；key 只含检索词，不含任何个人数据，不共享个人化回答 */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 120;

const INTENT_WORD = { study: '读书申请', stay: '毕业留港', work: '工作签证' };

export function buildQuery(policy, profile = {}) {
  const base = policy?.short || policy?.name || '';
  const parts = [base].filter(Boolean);
  const intent = INTENT_WORD[profile?.intent];
  /* 政策名已包含该目的词时不再重复拼接，避免检索词冗余 */
  if (intent && !(base && base.includes(intent))) parts.push(intent);
  parts.push('经验');
  return parts.join(' ');
}

function zhihuError(code, message) {
  return Object.assign(new Error(message), { code });
}

/* 按官方响应结构映射，作者、日期仅在接口实际返回时保留；不编造任何字段 */
function mapItems(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => ({
      title: String(item?.Title || '').trim(),
      excerpt: String(item?.ContentText || '').trim().slice(0, 120),
      url: String(item?.Url || '').trim(),
      author: String(item?.AuthorName || '').trim(),
      date: Number(item?.EditTime) > 0 ? new Date(Number(item?.EditTime) * 1000).toISOString().slice(0, 10) : ''
    }))
    .filter((item) => item.title && item.url);
}

async function callZhihuSearch(query) {
  const secret = process.env.ZHIHU_ACCESS_SECRET;
  if (!secret) throw zhihuError('not_configured', '知乎接入未配置');
  let response;
  try {
    response = await fetch(`${API_URL}?Query=${encodeURIComponent(query)}&Count=10`, {
      headers: {
        Authorization: `Bearer ${secret}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw zhihuError('timeout', '知乎搜索超时');
    throw zhihuError('network', '知乎搜索暂时不可用');
  }
  let body = null;
  try { body = await response.json(); } catch { /* 非 JSON 响应按服务错误处理 */ }
  if (response.status === 401 || response.status === 403) throw zhihuError('zhihu_auth', '知乎鉴权失败');
  const code = body?.Code;
  if (!response.ok || code === undefined || code === null) throw zhihuError('zhihu_error', '知乎搜索服务异常');
  if (Number(code) !== 0) {
    if (Number(code) === 20001) throw zhihuError('zhihu_auth', '知乎鉴权失败');
    if (Number(code) === 30001) throw zhihuError('zhihu_rate_limited', '知乎搜索频率受限');
    throw zhihuError('zhihu_error', '知乎搜索服务异常');
  }
  return mapItems(body?.Data?.Items);
}

const cache = new Map();
const inflight = new Map();

export async function searchExperiences(policy, profile) {
  const query = buildQuery(policy, profile);
  const hit = cache.get(query);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return { query, results: hit.data, cached: true };
  let pending = inflight.get(query);
  if (!pending) {
    pending = callZhihuSearch(query)
      .then((data) => {
        cache.set(query, { ts: Date.now(), data });
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        return data;
      })
      .finally(() => inflight.delete(query));
    inflight.set(query, pending);
  }
  return { query, results: await pending, cached: false };
}

/* 测试用：清空进程内缓存 */
export function clearExperiencesCache() { cache.clear(); inflight.clear(); }
