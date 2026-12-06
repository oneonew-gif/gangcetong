import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMatchedTodosToPlan } from '../src/lib/api.js';
import { isPolicyInPlan, policyChecksForTask, taskBelongsToPolicy } from '../shared/policyPlan.js';

test('旧服务端只返回 todos 时写入清单，重试不重复添加', async t => {
  const todos = [{ id: 'study-course', title: '核对课程' }, { id: 'study-submit', title: '递交学生签证' }];
  const checklist = [{ id: 'existing', title: '自己改过的名称', source: { key: 'study-course' } }];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    if (url === '/api/todos/recompute') return Response.json({ todos });
    if (url === '/api/plan/state') return Response.json({ checklist });
    assert.equal(url, '/api/plan/items');
    const input = JSON.parse(body);
    assert.equal(input.title, '递交学生签证');
    const existing = checklist.find(item => item.title === input.title);
    if (existing) return Response.json({ existed: true, item: existing });
    const item = { id: 'created', title: input.title };
    checklist.push(item);
    return Response.json({ existed: false, item });
  });
  assert.deepEqual(await addMatchedTodosToPlan(), { added: 1, total: 2 });
  assert.deepEqual(await addMatchedTodosToPlan(), { added: 0, total: 2 });
  assert.equal(checklist.length, 2);
});

test('返回同步统计时只进行一次请求，空待办不报已加入', async t => {
  let todos = [{ id: 'study-course', title: '核对课程' }];
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, '/api/todos/recompute');
    return Response.json({ todos, sync: { added: todos.length } });
  });
  assert.deepEqual(await addMatchedTodosToPlan(), { added: 1, total: 1 });
  todos = [];
  assert.deepEqual(await addMatchedTodosToPlan(), { added: 0, total: 0 });
});

test('从某项政策条件加入计划时只写入对应待办，旧接口也不会批量写入', async t => {
  const todos = [
    { id: 'study-financial', title: '准备经济证明' },
    { id: 'study-course', title: '核对课程' },
    { id: 'work-job', title: '求职' }
  ];
  const written = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    if (url === '/api/todos/recompute') {
      assert.deepEqual(JSON.parse(body), { profilePatch: {}, syncPlan: 'policy', policyId: 'study', taskKey: 'study-financial' });
      return Response.json({ todos });
    }
    if (url === '/api/plan/state') return Response.json({ checklist: written, policyMatches: [] });
    assert.equal(url, '/api/plan/items');
    const item = { id: 'new', ...JSON.parse(body) };
    written.push(item);
    return Response.json({ item, existed: false });
  });
  assert.deepEqual(await addMatchedTodosToPlan('study', 'study-financial'), { added: 1, total: 1 });
  assert.deepEqual(await addMatchedTodosToPlan('study', 'study-financial'), { added: 0, total: 1 });
  assert.deepEqual(written.map(item => item.source.key), ['study-financial']);
});

test('政策条件使用匹配结果中的原始状态，工作及高才通待办分属各自路线', () => {
  const check = { label: '可提供经济能力证明', status: 'unknown' };
  assert.deepEqual(policyChecksForTask({ id: 'study', checks: [check] }, 'study-financial'), [{ check, index: 0 }]);
  assert.deepEqual(policyChecksForTask({ id: 'iang', checks: [check] }, 'study-financial'), []);
  assert.equal(taskBelongsToPolicy('asmtp', 'work-contract'), true);
  assert.equal(taskBelongsToPolicy('gep', 'work-talent'), false);
  assert.equal(taskBelongsToPolicy('ttps', 'work-talent'), true);
  assert.equal(taskBelongsToPolicy('study', 'permit-apply'), false);
});

test('只有当前路线的准备事项全部已保存时才显示已加入', () => {
  const plan = {
    policyTaskKeys: ['work-job', 'work-contract', 'work-talent'],
    checklist: [
      { source: { key: 'work-job', policyId: 'gep' } },
      { source: { key: 'work-contract' }, done: true },
      { source: { key: 'work-talent', policyId: 'ttps' } }
    ]
  };
  assert.equal(isPolicyInPlan('gep', plan), true);
  assert.equal(isPolicyInPlan('asmtp', plan), false);
  assert.equal(isPolicyInPlan('ttps', plan), true);
  assert.equal(isPolicyInPlan('study', plan), false);
  assert.equal(isPolicyInPlan('gep', { ...plan, checklist: [plan.checklist[0]] }), false);
});

test('回退路径把 policyId 一起回传，避免同名待办跨政策误判重复', async t => {
  const todos = [{ id: 'study-financial', title: '准备经济证明' }];
  t.mock.method(globalThis, 'fetch', async (url, { body } = {}) => {
    if (url === '/api/todos/recompute') return Response.json({ todos });
    if (url === '/api/plan/state') return Response.json({ checklist: [], policyMatches: [] });
    assert.equal(url, '/api/plan/items');
    assert.deepEqual(JSON.parse(body).source, {
      manual: false, label: '来自匹配结果', key: 'study-financial', policyId: 'study'
    });
    return Response.json({ item: { id: 'new' }, existed: false });
  });
  await addMatchedTodosToPlan('study', 'study-financial');
});
