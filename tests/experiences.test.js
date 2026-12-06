import test from 'node:test';
import assert from 'node:assert/strict';
import { experiences, getExperienceOverview } from '../server/experiences.js';
import { resolvePathExperienceDisplay } from '../shared/pathExperiences.js';

const POLICY_IDS = ['study', 'iang', 'gep', 'asmtp', 'ttps'];

test('每条已匹配路线都有可追溯、非示例的结构化经验来源', () => {
  for (const policyId of POLICY_IDS) {
    const records = experiences.filter((item) => item.policyId === policyId);
    assert.ok(records.length > 0, `${policyId} 应至少有一条经验来源`);
    for (const item of records) {
      assert.equal(item.isSample, false, `${item.id} 不应保留为示例数据`);
      assert.match(item.sourceUrl, /^https:\/\//, `${item.id} 必须有可跳转来源`);
      assert.match(item.verifiedOn, /^\d{4}-\d{2}-\d{2}$/, `${item.id} 必须记录来源核验日期`);
      assert.ok(item.sourceKind && item.author?.background, `${item.id} 必须说明来源性质与作者背景`);
      assert.ok(item.situation && item.outcome && item.actions?.length, `${item.id} 必须保留情境、行动与结果层`);
      assert.ok(item.dimensions && item.differences?.length && item.official?.sourceUrl, `${item.id} 必须保留相关性、不同点与官方核对入口`);
    }
  }
});

test('抽屉概览只提供关键词和可跳转来源，不下发长经验正文', () => {
  for (const policyId of POLICY_IDS) {
    const overview = getExperienceOverview(policyId);
    assert.equal(overview.structuredAvailable, false, `${policyId} 应明确标示未收录结构化经验`);
    assert.ok(overview.keywords.length >= 3, `${policyId} 应有至少三项匹配关键词`);
    assert.ok(overview.fallbackSources.length > 0, `${policyId} 应有至少一个公开来源兜底`);

    for (const source of overview.fallbackSources) {
      assert.match(source.url, /^https:\/\//, `${source.id} 必须有可跳转链接`);
      assert.ok(source.title, `${source.id} 必须有标题`);
      assert.ok(source.keywords.length > 0 && source.keywords.length <= 3, `${source.id} 只展示 1–3 个关键词`);
      assert.equal('situation' in source, false, '轻量接口不应传递长篇经历正文');
      assert.equal('actions' in source, false, '轻量接口不应传递行动步骤');
      assert.equal('outcome' in source, false, '轻量接口不应传递结果说明');
    }
  }
});

test('所有路线都能展示旧版接口的原帖和各自的关键词', () => {
  for (const policyId of POLICY_IDS) {
    const { fallbackSources: [reference], keywords } = getExperienceOverview(policyId);
    const results = Array.from({ length: 5 }, (_, index) => ({
      id: `${policyId}:${index}`,
      title: reference.title,
      url: `https://zhuanlan.zhihu.com/p/${index + 1}`,
      excerpt: `正文包含 ${keywords[0]}`,
      tags: ['原帖标签']
    }));
    const legacy = { available: true, totalCount: 0, experiences: [], zhihu: { available: true, results } };
    const display = resolvePathExperienceDisplay(policyId, legacy);
    assert.deepEqual(display.keywords, keywords);
    assert.deepEqual(display.sources.map(source => source.url), results.slice(0, 3).map(result => result.url));
    assert.deepEqual(display.sources[0].keywords, ['原帖标签', keywords[0], ...keywords.filter((keyword, index) => index > 0 && reference.title.includes(keyword))].slice(0, 3));
    assert.equal('excerpt' in display.sources[0], false);
  }
});

test('接口未返回有效数据时，所有路线仍显示各自的备用来源', () => {
  for (const policyId of POLICY_IDS) {
    const { fallbackSources: [reference], keywords } = getExperienceOverview(policyId);
    for (const response of [null, { keywords: [], sources: [] }, { zhihu: { available: false, results: [] } }]) {
      const display = resolvePathExperienceDisplay(policyId, response);
      assert.deepEqual(display.keywords, keywords);
      assert.deepEqual(display.sources.map(source => source.url), [reference.url]);
    }
  }
});

test('学生签证和一般就业政策的备用链接标记为官方指引', () => {
  for (const policyId of ['study', 'gep']) {
    const { fallbackSources } = getExperienceOverview(policyId);
    const offline = resolvePathExperienceDisplay(policyId, null).sources[0];
    const online = resolvePathExperienceDisplay(policyId, { sources: fallbackSources }).sources[0];
    assert.equal(offline.url, online.url);
    assert.equal(new URL(online.url).hostname, 'www.immd.gov.hk');
    assert.equal(offline.sourceKind, '官方办理指引');
    assert.equal(online.sourceKind, '官方办理指引');
  }
});
