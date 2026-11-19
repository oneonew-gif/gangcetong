/* WorkBuddy 云服务客户端
   publicConfig 来自云服务开通时返回的公开配置，可随前端发布（publishableKey 本身不含权限，
   服务端只校验 Origin）。不要改成从环境变量或接口读取。 */
import { createWorkBuddyCloud } from '@tencent-ai/workbuddy-cloud-sdk';

const publicConfig = {
  endpoint: 'https://gangcetong.app.workbuddy.host',
  oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
  publishableKey: 'wbpk_3BfJ8MUY5MlB5tXqK9abXa_00U0oTrlhVgSwMtk565GK3xn36z7Wkwy'
};

let client = null;
export function getCloud() {
  if (!client) client = createWorkBuddyCloud(publicConfig);
  return client;
}

/* 模型目录：一次成功即缓存，失败后允许下次重试 */
let modelsPromise = null;
export function listModels() {
  if (!modelsPromise) {
    modelsPromise = getCloud().llm.models.list().catch((error) => { modelsPromise = null; throw error; });
  }
  return modelsPromise;
}

export async function pickModel() {
  const models = await listModels();
  const model = models.find((item) => item.disabled !== true);
  return model ? model.id : null;
}

/* 把云端错误码翻译成用户能看懂的一句话，不暴露内部细节 */
export function describeLlmError(error) {
  const code = String(error?.error?.code || error?.code || '');
  if (code.startsWith('quota_')) return code === 'quota_rate_limited' ? '请求过于频繁，请稍后再试。' : 'AI 调用额度已用完，请稍后再试。';
  if (code.startsWith('auth_')) return 'AI 服务鉴权未通过，请确认访问域名与应用配置一致。';
  if (code.startsWith('gateway_') || code.startsWith('model_')) return '模型服务暂时不可用，请重试。';
  if (code.startsWith('request_')) return '请求参数不被模型接受，请换一种问法。';
  if (code === 'gateway_stream_interrupted') return '回答中断，已保留生成的部分内容，可重新提问。';
  if (error?.name === 'AbortError') return '';
  return 'AI 暂时无法回答，请稍后重试。';
}
