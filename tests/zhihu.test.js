import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, searchExperiences, clearExperiencesCache } from '../server/zhihu.js';

const policy = { id: 'iang', name: '非本地毕业生留港／回港就业安排', short: 'IANG 毕业留港' };

function withFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => { globalThis.fetch = original; };
}

test('buildQuery 只使用政策名与来港目的等粗粒度字段', () => {
  assert.equal(buildQuery(policy, { intent: 'stay' }), 'IANG 毕业留港 经验');
  assert.equal(buildQuery(policy, {}), 'IANG 毕业留港 经验');
  assert.equal(buildQuery(policy, { intent: 'study' }), 'IANG 毕业留港 读书申请 经验');
  assert.equal(buildQuery(policy, { intent: 'work' }), 'IANG 毕业留港 工作签证 经验');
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
    assert.deepEqual(results[0], { title: 'IANG 申请记录', excerpt: '我的完整经历', url: 'https://zhuanlan.zhihu.com/p/1?utm=x', author: '知乎用户', date: '2024-03-09' });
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
    return { ok: true, status: 200, json: async () => ({ Code: 0, Data: { Items: [{ Title: 't', Url: 'https://zhihu.com/q/1', ContentText: 'x', AuthorName: 'a', EditTime: 0 }] } }) };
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
