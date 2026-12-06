/* 回归测试：问卷 → 保存资料 → 读回匹配结果，这条真实链路上高才通路线不能丢。

   背景：服务端曾把 exploreTalent 归一成布尔 true 落盘，而规则层用 === 'yes' 判断，
   于是「先存资料再算」比「直接算」少一条高才通路线和一个待办。
   前端 runMatch 正是先 saveMemory 再用返回的 plan，用户在第 3 关看到的就是丢失后的结果。 */

import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { appRequest } from './support/http.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'gct-explore-test-'));
process.env.GCT_DATA_DIR = dataDir;

const { createApp } = await import('../server/app.js');
const { computePlan } = await import('../server/rules.js');

const request = appRequest(createApp({ serveStatic: false }));

after(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

async function api(method, path, { sid, body } = {}) {
  const response = await request(method, path, { sid, body });
  return { status: response.status, body: JSON.parse(response.text) };
}

const sid = '11111111-2222-3333-4444-555555555555';

/* 用户只回答了「要不要顺便核对高才通 A／B／C 类资格 = 要」，其余高才通问题留空 */
const profile = {
  goals: ['work'], location: 'mainland', residency: 'mainland', nationality: 'CN',
  hkStatus: 'none', jobOffer: 'no', exploreTalent: 'yes'
};

test('保存资料后返回的 plan 仍包含高才通路线', async () => {
  const saved = await api('PUT', '/api/memory', { sid, body: { profile, todos: [] } });
  assert.equal(saved.status, 200);
  const policies = saved.body.memory.plan.policies.map((r) => r.id);
  assert.ok(policies.includes('asmtp'), '应保留输入内地人才计划');
  assert.ok(policies.includes('ttps'), '存盘后仍应有高才通路线');

  /* 与不落盘的 /api/plan 对照：两条路径必须给出相同结论 */
  const direct = await api('POST', '/api/plan', { body: { profile } });
  assert.deepEqual(policies, direct.body.plan.policies.map((r) => r.id));
});

test('保存资料后仍派生出「核对高才通」待办', async () => {
  const saved = await api('PUT', '/api/memory', { sid, body: { profile, todos: [] } });
  assert.ok(saved.body.memory.todos.some((t) => t.id === 'work-talent'), '缺少 work-talent 待办');
});

test('落盘后的是/否字段统一为字符串口径，不再写入布尔值', async () => {
  const saved = await api('PUT', '/api/memory', { sid, body: { profile, todos: [] } });
  assert.equal(saved.body.memory.profile.exploreTalent, 'yes');

  const skipped = await api('PUT', '/api/memory', {
    sid: '22222222-3333-4444-5555-666666666666',
    body: { profile: { ...profile, exploreTalent: 'no' }, todos: [] }
  });
  assert.equal(skipped.body.memory.profile.exploreTalent, 'no');
  assert.equal(skipped.body.memory.plan.policies.some((r) => r.id === 'ttps'), false);
  assert.equal(skipped.body.memory.todos.some((t) => t.id === 'work-talent'), false);
});

test('历史会话里已存成布尔 true 的资料，重算后仍判定为高才通', async () => {
  const legacySid = '99999999-8888-7777-6666-555555555555';
  await mkdir(join(dataDir, 'sessions'), { recursive: true });
  await writeFile(join(dataDir, 'sessions', `${legacySid}.json`), JSON.stringify({
    goals: profile.goals,
    profile: { ...profile, exploreTalent: true },
    todos: [],
    plan: null,
    savedAt: null
  }));

  /* 规则层直接对旧布尔值判定 */
  assert.ok(computePlan({ ...profile, exploreTalent: true }).policies.some((r) => r.id === 'ttps'));

  /* 旧会话经 recompute 后也能补回高才通待办 */
  const recomputed = await api('POST', '/api/todos/recompute', { sid: legacySid, body: {} });
  assert.equal(recomputed.status, 200);
  assert.ok(recomputed.body.plan.policies.some((r) => r.id === 'ttps'), '旧会话重算仍应有高才通路线');
  assert.ok(recomputed.body.todos.some((t) => t.id === 'work-talent'), '旧会话重算仍应有 work-talent 待办');
});
