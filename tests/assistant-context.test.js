import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { appRequest } from './support/http.mjs';
import { chatStream } from '../src/lib/api.js';

test('助手示例分别使用个人匹配、当前政策与可引用的经验快照', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'gct-assistant-test-'));
  process.env.GCT_DATA_DIR = dataDir;
  process.env.LLM_API_KEY = 'test-only';
  process.env.LLM_MODEL = 'test-only';
  process.env.LLM_BASE_URL = 'https://llm.test';
  process.env.ZHIHU_ACCESS_SECRET = 'test-only';

  const prompts = [];
  const questions = [];
  const url = 'https://zhuanlan.zhihu.com/p/123';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (target, init) => {
    if (target.startsWith('https://developer.zhihu.com/')) {
      return Response.json({
        Code: 0,
        Data: { Items: [{
          Title: '香港大学学生签证申请经验',
          Url: url,
          ContentText: '录取后，我按照大学的通知准备了经济证明，再递交香港学生签证申请。'
        }] }
      });
    }
    assert.equal(target, 'https://llm.test/chat/completions');
    const messages = JSON.parse(init.body).messages;
    prompts.push(messages[0].content);
    questions.push(messages[1].content);
    const delta = JSON.stringify({ choices: [{ delta: { content: '原帖参考（经验 1）' } }] });
    return new Response(`data: ${delta}\n\ndata: [DONE]\n\n`);
  };

  try {
    const { createApp } = await import('../server/app.js');
    const request = appRequest(createApp({ serveStatic: false }));
    const sid = '11111111-2222-3333-4444-555555555555';
    const profile = {
      goals: ['study'], nationality: 'CN', admissionOffer: 'yes',
      eligibleCourse: 'yes', sponsor: 'yes', financialProof: 'unknown'
    };
    const saved = await request('PUT', '/api/memory', { sid, body: { profile } });
    assert.equal(saved.status, 200);
    const { plan } = JSON.parse(saved.text).memory;
    const sources = await request('POST', '/api/zhihu/experiences', { sid, body: { policyId: 'study' } });
    const { snapshotId, results } = JSON.parse(sources.text);
    assert.equal(results[0]?.url, url);

    const experience = { kind: 'experience', question: '这些经历对我有什么参考价值？', policyId: 'study', snapshotId };
    const cases = [
      { kind: 'general', question: '我可以申请哪些来港政策' },
      { kind: 'policy', question: '我下一步要准备什么资料？', policyId: 'study', plan },
      experience,
      { kind: 'policy', question: '审批时间大概多久？', policyId: 'study', plan }
    ];
    for (const body of cases) {
      const response = await request('POST', '/api/chat', { sid, body });
      assert.equal(response.status, 200);
      assert.match(response.text, /经验 1/);
    }
    assert.match(prompts[0], /已核对的政策：\s*- 来港就读签证／进入许可/);
    assert.match(prompts[1], /材料：.+规则结论：/);
    assert.match(prompts[2], /经济能力证明/);
    assert.ok(prompts[2].includes(url));
    assert.equal(prompts[3], prompts[1]);

    const stale = await request('POST', '/api/chat', { sid, body: { ...experience, snapshotId: 'expired' } });
    assert.equal(stale.status, 409);
    assert.equal(prompts.length, cases.length);

    const multiSid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const savedRoutes = await request('PUT', '/api/memory', { sid: multiSid, body: { profile: {
      ...profile, goals: ['study', 'stay', 'work'], residency: 'mainland',
      nonLocalStudent: 'yes', hkAccredited: 'yes', courseYear: 'yes', exploreTalent: 'yes'
    } } });
    assert.equal(savedRoutes.status, 200);
    const matchedIds = JSON.parse(savedRoutes.text).memory.plan.policies.map(policy => policy.id);
    assert.ok(matchedIds.includes('iang') && matchedIds.includes('ttps'));

    // Exercise the browser request and response handling against the actual chat route.
    const mockModelFetch = globalThis.fetch;
    globalThis.fetch = async (target, init) => {
      if (target !== '/api/chat') return mockModelFetch(target, init);
      const response = await request('POST', target, { sid: multiSid, body: JSON.parse(init.body) });
      return new Response(response.text, { status: response.status, headers: response.headers });
    };
    async function ask(question, context) {
      let text = '';
      const result = await chatStream({ kind: 'assistant', question, context, onDelta: chunk => { text += chunk; } });
      return { ...result, text };
    }

    const detail = { page: 'detail', policyId: 'ttps' };
    const question = '这条要准备什么材料？';
    assert.deepEqual((await ask(question, detail)).resolution.policyIds, ['ttps']);
    assert.match(prompts.at(-1), /材料：有效旅行证件.*A 类：上一年收入证明/);
    assert.doesNotMatch(prompts.at(-1), /毕业证书或院校毕业证明/);

    const previous = { question, policyIds: ['ttps'] };
    const switched = await ask('这个呢？', { page: 'detail', policyId: 'iang', previous });
    assert.deepEqual(switched.resolution, { policyIds: ['iang'], needsPolicy: false, reuseQuestion: true });
    assert.match(prompts.at(-1), /材料：毕业证书或院校毕业证明/);
    assert.doesNotMatch(prompts.at(-1), /A 类：上一年收入证明/);
    assert.ok(questions.at(-1).includes(question));
    assert.ok(questions.at(-1).includes('本次问题：这个呢？'));

    assert.deepEqual((await ask('ＩＡＮＧ需要什么材料？', detail)).resolution.policyIds, ['iang']);
    assert.deepEqual((await ask('这个和 IANG 有什么区别？', detail)).resolution.policyIds, ['ttps', 'iang']);
    assert.deepEqual((await ask('我可以申请哪些来港政策？', detail)).resolution.policyIds, []);
    assert.match(prompts.at(-1), /已核对的政策/);
    assert.deepEqual((await ask('这个网站怎么用？', { page: 'plan' })).resolution.policyIds, []);

    const callCount = prompts.length;
    const ambiguous = await ask(question, { page: 'plan' });
    assert.equal(ambiguous.resolution.needsPolicy, true);
    assert.match(ambiguous.text, /你指的是哪条政策？.*IANG 毕业留港.*高才通/);
    const resultsAmbiguous = await ask(question, { page: 'match', candidatePolicyIds: ['iang', 'ttps', 'unknown'] });
    assert.equal(resultsAmbiguous.resolution.needsPolicy, true);
    assert.doesNotMatch(resultsAmbiguous.text, /输入内地人才计划|来港读书|unknown/);
    assert.equal(prompts.length, callCount);

    const clarified = await ask('我选 IANG', { page: 'plan', previous: { question, needsPolicy: true } });
    assert.deepEqual(clarified.resolution, { policyIds: ['iang'], needsPolicy: false, reuseQuestion: true });
    assert.ok(questions.at(-1).includes(question));
    assert.deepEqual((await ask('这条可以续签吗？', { page: 'plan', previous: { question, policyIds: ['iang'] } })).resolution.policyIds, ['iang']);
    assert.deepEqual((await ask(question, { page: 'plan', policyId: 'ttps' })).resolution.policyIds, ['ttps']);
    assert.deepEqual((await ask(question, { page: 'match', candidatePolicyIds: ['study'] })).resolution.policyIds, ['study']);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dataDir, { recursive: true, force: true });
  }
});
