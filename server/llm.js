/* 服务端模型适配层：供应商、接口地址、模型全部可替换，密钥只来自环境变量。
   通道优先级：
   1) 环境变量 OpenAI 兼容配置（LLM_API_KEY + LLM_MODEL，可选 LLM_BASE_URL）——部署环境自主接入
   2) WorkBuddy 云 SDK 模型目录（本地开发/WorkBuddy 托管环境可用）
   都不可用 → { available:false }，调用方必须如实呈现「聊天不可用」，不得用预设文本冒充。 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const envConfig = () => {
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!apiKey || !model) return null;
  return { apiKey, model, baseUrl: process.env.LLM_BASE_URL || 'https://api.openai.com/v1' };
};

/* WorkBuddy 云 SDK：与前端 cloud.js 同一套 publicConfig（publishableKey 不含权限） */
let cloudPromise = null;
function getCloud() {
  if (!cloudPromise) {
    cloudPromise = import('@tencent-ai/workbuddy-cloud-sdk').then(({ createWorkBuddyCloud }) => {
      /* publicConfig 由云服务开通时返回，可随代码发布（服务端只校验 Origin） */
      const publicConfigPath = path.join(root, 'shared', 'cloud-config.json');
      const publicConfig = JSON.parse(fs.readFileSync(publicConfigPath, 'utf8'));
      return createWorkBuddyCloud(publicConfig);
    }).catch((error) => { cloudPromise = null; throw error; });
  }
  return cloudPromise;
}

async function pickCloudModel() {
  try {
    const cloud = await getCloud();
    const models = await cloud.llm.models.list();
    const model = Array.isArray(models) ? models.find((m) => m.disabled !== true) : null;
    return model ? { cloud, model: model.id } : null;
  } catch { return null; }
}

export async function llmStatus() {
  if (envConfig()) return { available: true, provider: 'env' };
  const cloud = await pickCloudModel();
  if (cloud) return { available: true, provider: 'workbuddy' };
  return { available: false, reason: 'not_configured' };
}

/* 统一流式对话：onDelta 增量回调；返回完整文本。不可用抛 LlmUnavailable。 */
export class LlmUnavailable extends Error {
  constructor(reason = 'not_configured') { super('模型不可用'); this.name = 'LlmUnavailable'; this.reason = reason; }
}

export async function chatStream({ messages, temperature = 0.2, signal, onDelta = () => {} }) {
  const env = envConfig();
  if (env) {
    const response = await fetch(`${env.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.apiKey}` },
      body: JSON.stringify({ model: env.model, messages, temperature, stream: true }),
      signal
    });
    if (!response.ok || !response.body) throw new LlmUnavailable('request_failed');
    let text = '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload);
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) { text += delta; onDelta(delta); }
        } catch { /* 跳过无法解析的心跳行 */ }
      }
    }
    if (!text.trim()) throw new LlmUnavailable('empty_response');
    return text;
  }

  const cloud = await pickCloudModel();
  if (!cloud) throw new LlmUnavailable('not_configured');
  let text = '';
  for await (const chunk of cloud.cloud.llm.chat.completions.create({
    model: cloud.model,
    messages,
    stream: true,
    temperature,
    signal
  })) {
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) { text += delta; onDelta(delta); }
  }
  if (!text.trim()) throw new LlmUnavailable('empty_response');
  return text;
}

/* 非流式 JSON 提取（「帮我整理」）：内部复用流式，聚合后再解析 */
export async function chatJson({ system, user, signal }) {
  const raw = await chatStream({
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    signal,
    onDelta: () => {}
  });
  return raw;
}
