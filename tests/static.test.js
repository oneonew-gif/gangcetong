import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { appRequest } from './support/http.mjs';

test('静态资源和未知 API 缺失时不返回 SPA 入口', async () => {
  const request = appRequest(createApp());
  for (const method of ['GET', 'HEAD']) {
    const asset = await request(method, '/assets/does-not-exist.js', { accept: 'text/html' });
    assert.equal(asset.status, 404);
    assert.match(asset.headers['content-type'], /^text\/plain/);
  }
  const api = await request('GET', '/api/does-not-exist');
  assert.equal(api.status, 404);
  assert.match(api.headers['content-type'], /^application\/json/);
  const health = await request('GET', '/api/health');
  const version = JSON.parse(health.text);
  assert.match(version.serverBuild, /^[a-f0-9]{12}$/);
  assert.ok(Number.isFinite(Date.parse(version.startedAt)));
});
