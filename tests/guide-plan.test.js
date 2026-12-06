import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { getGuideTopic, guideCategories, guideIdForPlanItem, guidePath, guideTopics, recommendedGuideIds } from '../shared/guideTopics.js';
import { appRequest } from './support/http.mjs';

const dataDir = await mkdtemp(join(tmpdir(), 'gct-guides-'));
process.env.GCT_DATA_DIR = dataDir;
const { createApp } = await import('../server/app.js');
const request = appRequest(createApp({ serveStatic: false }));
after(() => rm(dataDir, { recursive: true, force: true }));

async function api(sid, method, path, body) {
  const response = await request(method, path, { sid, body });
  return { status: response.status, body: JSON.parse(response.text) };
}

test('办事目录有 18 项，路线入口指向已收录事项', () => {
  assert.equal(Object.keys(guideTopics).length, 18);
  for (const topic of Object.values(guideTopics)) {
    assert.ok(guideCategories[topic.category]);
    assert.ok(topic.checks.length > 0);
    assert.ok(topic.sources.every(([, url]) => new URL(url).protocol === 'https:'));
  }
  assert.deepEqual(recommendedGuideIds('study'), ['arrival-permit', 'hong-kong-id', 'student-renewal']);
  assert.deepEqual(recommendedGuideIds('asmtp'), ['hong-kong-id', 'mpf', 'employment-changes']);
  assert.equal(guidePath({ topic: 'taiwan' }), '/guides?category=life&topic=taiwan');
});

test('公开指南下发就读申请入口、港澳证件平台及现行办事处地图', async () => {
  const response = await api(undefined, 'GET', '/api/guides');
  assert.equal(response.status, 200);
  const { guides, studentVisaKit } = response.body;
  const application = 'https://www.gov.hk/sc/nonresidents/visarequire/visasentrypermits/applystudy.htm';
  assert.deepEqual(studentVisaKit.templates.map(template => template.officialForm), [application, application]);

  const { goalMap } = (await api(undefined, 'GET', '/api/goals')).body;
  assert.equal(guides.permitInfo.entry[0].url, 'https://s.nia.gov.cn/zwfwpt/');
  assert.equal(goalMap.permit.sources[0].url, guides.permitInfo.entry[0].url);
  assert.equal(guides.idCard.offices.length, 6);
  assert.ok(guides.idCard.offices.every(office => !office.name.includes('观塘')));
  for (const office of guides.idCard.offices) {
    const map = new URL(office.mapUrl);
    assert.equal(map.hostname, 'www.openstreetmap.org');
    assert.equal(map.hash, `#map=18/${map.searchParams.get('mlat')}/${map.searchParams.get('mlon')}`);
    assert.ok(Number(map.searchParams.get('mlat')) > 22);
    assert.ok(Number(map.searchParams.get('mlon')) > 113);
  }

  const [rail, land, bridge, ferry] = guides.transport.routes.map(route => new URL(route.source.url));
  assert.equal(rail.hostname, 'www.td.gov.hk');
  assert.equal(land.pathname, '/hks/contactus/control_points.html');
  assert.equal(bridge.href, land.href);
  assert.equal(ferry.hostname, 'www.mardep.gov.hk');
});

test('无需先完成问卷即可加入指引，按主题去重且允许保留已修改的待办', async () => {
  const sid = randomUUID();
  assert.equal((await api(sid, 'POST', '/api/plan/items', { guideId: 'toString' })).status, 400);
  const first = await api(sid, 'POST', '/api/plan/items', { guideId: 'taiwan', title: '无效自定义标题' });
  assert.equal(first.status, 200);
  const { item } = first.body;
  assert.equal(item.title, '核对入台证及旅行证件');
  assert.equal(item.source.guideId, 'taiwan');
  assert.equal(item.due, '');
  await api(sid, 'PATCH', '/api/plan/items', { id: item.id, title: '准备赴台旅行文件', done: true });
  const duplicate = await api(sid, 'POST', '/api/plan/items', { guideId: 'taiwan' });
  assert.equal(duplicate.body.existed, true);
  assert.equal(duplicate.body.item.id, item.id);
  assert.equal(duplicate.body.item.title, '准备赴台旅行文件');
  assert.equal(duplicate.body.item.done, true);
  const state = (await api(sid, 'GET', '/api/plan/state')).body;
  assert.equal(state.profileReady, false);
  assert.equal(state.checklist.length, 1);
  assert.equal(state.timeline.filter(entry => entry.text.startsWith('从办事指南加入')).length, 1);
  assert.deepEqual((await api(randomUUID(), 'GET', '/api/plan/state')).body.checklist, []);
});

test('原有学生身份证待办与指南共用一条，追加顺序及重新匹配不影响结果', async () => {
  for (const guideFirst of [false, true]) {
    const sid = randomUUID();
    if (guideFirst) await api(sid, 'POST', '/api/plan/items', { guideId: 'hong-kong-id' });
    await api(sid, 'PUT', '/api/memory', { profile: { goals: ['study'], residency: 'mainland', nationality: 'CN' } });
    const match = await api(sid, 'POST', '/api/todos/recompute', { syncPlan: 'policy', policyId: 'study', taskKey: 'study-idcard' });
    assert.equal(match.status, 200);
    const added = await api(sid, 'POST', '/api/plan/items', { guideId: 'hong-kong-id' });
    assert.equal(added.body.existed, true);
    await api(sid, 'POST', '/api/todos/recompute', { syncPlan: true, profilePatch: { goals: [] } });
    const { checklist } = (await api(sid, 'GET', '/api/plan/state')).body;
    assert.equal(checklist.filter(item => guideIdForPlanItem(item) === 'hong-kong-id').length, 1);
    assert.equal(checklist.find(item => item.id === added.body.item.id).source.key, 'study-idcard');
  }
});

test('加入指引后可撤销：DELETE /api/plan/items 按 guideId 移除并写入时间线', async () => {
  const sid = randomUUID();
  assert.equal((await api(sid, 'DELETE', '/api/plan/items', {})).status, 400);
  assert.equal((await api(sid, 'DELETE', '/api/plan/items', { guideId: 'unknown' })).status, 400);
  assert.equal((await api(sid, 'DELETE', '/api/plan/items', { guideId: 'taiwan' })).status, 404);

  const added = await api(sid, 'POST', '/api/plan/items', { guideId: 'taiwan' });
  assert.equal(added.status, 200);
  await api(sid, 'POST', '/api/plan/items', { guideId: 'hong-kong-id' });

  const removed = await api(sid, 'DELETE', '/api/plan/items', { guideId: 'taiwan' });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.item.id, added.body.item.id);

  const state = (await api(sid, 'GET', '/api/plan/state')).body;
  assert.equal(state.checklist.length, 1);
  assert.equal(guideIdForPlanItem(state.checklist[0]), 'hong-kong-id');
  assert.equal(state.timeline.filter(entry => entry.text.startsWith('撤销加入待办')).length, 1);

  assert.equal((await api(sid, 'DELETE', '/api/plan/items', { id: state.checklist[0].id })).status, 200);
  assert.deepEqual((await api(sid, 'GET', '/api/plan/state')).body.checklist, []);
});

test('长指南章节能加入、按主题去重和找回对应指引', async () => {
  const sid = randomUUID();
  for (const guideId of ['cross-border-transport', 'travel-preparation', 'student-visa-materials']) {
    const added = await api(sid, 'POST', '/api/plan/items', { guideId });
    assert.equal(added.status, 200);
    assert.equal(guideIdForPlanItem(added.body.item), guideId);
    const edited = await api(sid, 'PATCH', '/api/plan/items', { id: added.body.item.id, title: '我的准备事项', due: '2027-01-20' });
    assert.equal(edited.status, 200);
    const duplicate = await api(sid, 'POST', '/api/plan/items', { guideId });
    assert.equal(duplicate.body.existed, true);
    assert.equal(duplicate.body.item.id, added.body.item.id);
    assert.equal(duplicate.body.item.due, '2027-01-20');
    assert.equal(getGuideTopic(guideId).title, added.body.item.title);
    assert.ok(guidePath({ topic: guideId }).includes('topic=' + guideId));
  }
  assert.equal((await api(sid, 'GET', '/api/plan/state')).body.checklist.length, 3);
});

test('删除单项待办同时返回最新进度与下一步，并保留其他事项', async () => {
  const sid = randomUUID();
  const first = (await api(sid, 'POST', '/api/plan/items', { title: '先准备文件', due: '2027-01-10' })).body.item;
  const second = (await api(sid, 'POST', '/api/plan/items', { guideId: 'hong-kong-id' })).body.item;
  const removed = await api(sid, 'DELETE', '/api/plan/items', { id: first.id });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.item.id, first.id);
  assert.deepEqual(removed.body.state.checklist.map(item => item.id), [second.id]);
  assert.equal(removed.body.state.progress.total, 1);
  assert.equal(removed.body.state.nextTaskId, second.id);
  assert.equal(removed.body.state.email.tokens, undefined);
  assert.equal((await api(sid, 'DELETE', '/api/plan/items', { id: first.id })).status, 404);
  assert.deepEqual((await api(sid, 'GET', '/api/plan/state')).body.checklist.map(item => item.id), [second.id]);
});
