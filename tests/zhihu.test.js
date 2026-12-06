import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, searchExperiences, readExperienceSnapshot, clearExperiencesCache } from '../server/zhihu.js';

const policy = { id: 'iang', name: '非本地毕业生留港／回港就业安排', short: 'IANG 毕业留港' };

function withFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => { globalThis.fetch = original; };
}

test('buildQuery 按政策选词，其他目标不污染政策检索', () => {
  assert.equal(buildQuery(policy, { intent: 'stay' }), 'IANG 毕业留港 经验');
  assert.equal(buildQuery(policy, {}), 'IANG 毕业留港 经验');
  assert.equal(buildQuery(policy, { intent: 'study' }), 'IANG 毕业留港 经验');
  assert.equal(buildQuery(policy, { intent: 'work' }), 'IANG 毕业留港 经验');
  assert.equal(buildQuery({ name: '某政策' }, { intent: 'unknown-x' }), '某政策 经验');
});

test('searchExperiences：正常响应映射标题、摘要、链接、作者与日期', async () => {
  clearExperiencesCache();
  const restore = withFetch(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      Code: 0,
      Data: { Items: [{ Title: ' IANG 申请记录 ', ContentType: 'Article', Url: 'https://zhuanlan.zhihu.com/p/1?utm=x', ContentText: ' 我的完整经历 ', AuthorName: '知乎用户', EditTime: 1710000000, VoteUpCount: 10 }] }
    })
  }));
  try {
    process.env.ZHIHU_ACCESS_SECRET = 'test-secret';
    const { results, cached } = await searchExperiences(policy, { intent: 'stay' });
    assert.equal(cached, false);
    assert.equal(results.length, 1);
    assert.deepEqual(results[0], { id: 'https://zhuanlan.zhihu.com/p/1', evidence: {}, tags: [], title: 'IANG 申请记录', excerpt: '我的完整经历', url: 'https://zhuanlan.zhihu.com/p/1?utm=x', author: '知乎用户', date: '2024-03-09' });
  } finally {
    delete process.env.ZHIHU_ACCESS_SECRET;
    restore();
    clearExperiencesCache();
  }
});

test('searchExperiences：相同检索词命中缓存，只请求一次知乎', async () => {
  clearExperiencesCache();
  let calls = 0;
  const restore = withFetch(async () => {
    calls += 1;
    return { ok: true, status: 200, json: async () => ({ Code: 0, Data: { Items: [{ Title: 'IANG 申请经验', Url: 'https://zhihu.com/q/1', ContentText: 'x', AuthorName: 'a', EditTime: 0 }] } }) };
  });
  try {
    process.env.ZHIHU_ACCESS_SECRET = 'test-secret';
    await searchExperiences(policy, { intent: 'work' });
    const second = await searchExperiences(policy, { intent: 'work' });
    assert.equal(calls, 1);
    assert.equal(second.cached, true);
    assert.equal(second.results[0].date, '');
  } finally {
    delete process.env.ZHIHU_ACCESS_SECRET;
    restore();
    clearExperiencesCache();
  }
});

test('searchExperiences：知乎错误码映射（20001 鉴权失败、30001 频率限制）', async () => {
  clearExperiencesCache();
  const restore = withFetch(async () => ({ ok: true, status: 200, json: async () => ({ Code: 20001 }) }));
  try {
    process.env.ZHIHU_ACCESS_SECRET = 'test-secret';
    await assert.rejects(searchExperiences(policy, { intent: 'study' }), (e) => e.code === 'zhihu_auth');
    restore();
    const restore2 = withFetch(async () => ({ ok: true, status: 200, json: async () => ({ Code: 30001 }) }));
    try { await assert.rejects(searchExperiences(policy, { intent: 'study' }), (e) => e.code === 'zhihu_rate_limited'); }
    finally { restore2(); }
    const restore3 = withFetch(async () => ({ ok: false, status: 500, json: async () => ({ Code: 90001 }) }));
    try { await assert.rejects(searchExperiences(policy, { intent: 'study' }), (e) => e.code === 'zhihu_error'); }
    finally { restore3(); }
  } finally {
    delete process.env.ZHIHU_ACCESS_SECRET;
    restore();
    clearExperiencesCache();
  }
});

test('searchExperiences：未配置 Access Secret 时明确报 not_configured，不发起请求', async () => {
  clearExperiencesCache();
  let called = false;
  const restore = withFetch(async () => { called = true; return { ok: true, status: 200, json: async () => ({ Code: 0, Data: { Items: [] } }) }; });
  try {
    delete process.env.ZHIHU_ACCESS_SECRET;
    await assert.rejects(searchExperiences(policy, {}), (e) => e.code === 'not_configured');
    assert.equal(called, false);
  } finally {
    restore();
    clearExperiencesCache();
  }
});

test('政策相关性、办理要点、去重与引用快照', async (t) => {
  /* 办理要点：可执行动作 + 可核验要素 + 自带办理对象，且句子完整。 */
  const keypoint = '毕业证书日期起 6 个月内递交申请属应届，超期须先取得聘用证明。';
  const items = [
    ['IANG 申请记录', '背景。'.repeat(50) + keypoint],
    ['IANG 常见问题', '如果我去询问毕业证明日期，可以拿到答复吗？'],
    ['香港高中插班', '小学或中一插班，家长是大学毕业生。'],
    ['香港大学学生签证', '本科新生获录取后办学生签证。'],
    ['日本工作签证', '出国就业。'],
    ['香港 GEP 雇主担保', '香港一般就业政策。'],
    ['香港专才签证', '输入内地人才计划。']
  ].map(([Title, ContentText], i) => ({ Title, ContentText, ContentID: String(i + 1), ContentType: 'answer', Url: 'https://www.zhihu.com/question/1/answer/' + (i + 1) }));
  const old = process.env.ZHIHU_ACCESS_SECRET;
  process.env.ZHIHU_ACCESS_SECRET = 'test';
  t.after(() => { clearExperiencesCache(); if (old) process.env.ZHIHU_ACCESS_SECRET = old; else delete process.env.ZHIHU_ACCESS_SECRET; });
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ Code: 0, Data: { Items: items } }) }));
  const batch = await searchExperiences(policy, {}, ['date']);
  assert.equal(batch.results.length, 2);
  assert.equal(batch.results[0].evidence.date, keypoint);
  assert.deepEqual(batch.results[1].evidence, {});
  assert.deepEqual(readExperienceSnapshot('iang', batch.snapshotId), batch.results);
  assert.equal(readExperienceSnapshot('gep', batch.snapshotId), null);
  for (const [id, title] of [['study', '香港大学学生签证'], ['gep', '香港 GEP 雇主担保'], ['asmtp', '香港专才签证']]) {
    const result = await searchExperiences({ id }, { intent: 'study' });
    assert.deepEqual(result.results.map(item => item.title), [title]);
  }
});
