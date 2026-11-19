/* Express 应用工厂。
   生产（server/index.js）用 serveStatic: true 提供 dist 静态资源；
   开发（vite.config.js 的 devApi 插件）用 serveStatic: false 把 /api 挂进 Vite dev server，
   由 Vite 负责页面与 HMR，避免再起第二个进程、也不会出现端口占用。 */
import express from 'express';
import zlib from 'node:zlib';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchPolicies } from './rules.js';
import { policies, verifiedOn, version as policyVersion } from './policies.js';
import { searchExperiences } from './zhihu.js';

const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const IMMUTABLE = 'public, max-age=31536000, immutable';
const NO_CACHE = 'no-store, must-revalidate';
const TYPE = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const COMPRESSIBLE = new Set(Object.keys(TYPE));

/* HTML 是版本指针，必须实时读取；压缩结果按文件 mtime 缓存在进程内，避免每次请求重复压缩。
   绝不复用构建时生成的 .br —— 那会在重新部署后指向已下线的 hash 资源，页面就会"看着正常但按不动"。 */
const htmlCache = new Map();
function sendHtml(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return res.status(404).end(); }
  let entry = htmlCache.get(file);
  if (!entry || entry.mtimeMs !== stat.mtimeMs) {
    const raw = fs.readFileSync(file);
    entry = {
      mtimeMs: stat.mtimeMs,
      raw,
      br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
      gz: zlib.gzipSync(raw, { level: 9 })
    };
    htmlCache.set(file, entry);
  }
  const accept = String(req.headers['accept-encoding'] || '');
  const enc = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gz' : '';
  const body = enc === 'br' ? entry.br : enc === 'gz' ? entry.gz : entry.raw;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', NO_CACHE);
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vary', 'Accept-Encoding');
  if (enc) res.setHeader('Content-Encoding', enc === 'br' ? 'br' : 'gzip');
  res.setHeader('Content-Length', body.length);
  if (req.method === 'HEAD') return res.end();
  res.end(body);
}

/* 预压缩静态资源：构建时已生成 .br / .gz，命中即直接返回，运行时不花 CPU */
function precompressedStatic(root) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const urlPath = decodeURIComponent(req.path);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    /* HTML 一律走实时文件 + 进程内压缩缓存 */
    if (rel === 'index.html') return sendHtml(req, res, path.join(root, rel));
    const ext = path.extname(rel);
    if (!COMPRESSIBLE.has(ext)) return next();
    const accept = String(req.headers['accept-encoding'] || '');
    const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gz' : '';
    if (!encoding) return next();
    const file = path.join(root, rel) + '.' + encoding;
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) return next();
      res.setHeader('Content-Encoding', encoding === 'br' ? 'br' : 'gzip');
      res.setHeader('Content-Type', TYPE[ext]);
      res.setHeader('Content-Length', stat.size);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', rel.startsWith('assets/') ? IMMUTABLE : NO_CACHE);
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(file);
      stream.on('error', () => { if (!res.headersSent) next(); else res.end(); });
      stream.pipe(res);
    });
  };
}

export function createApp({ serveStatic = true } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  /* 开发模式下页面由 Vite 提供，静态分支必须让位，否则会抢走 / 与 HMR 资源 */
  if (serveStatic) app.use(precompressedStatic(distDir));
  app.use(express.json({ limit: '12kb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, policiesVersion: policyVersion, policiesVerifiedOn: verifiedOn });
  });

  /* 公共政策数据：版本号 + ETag，可被浏览器与 CDN 缓存；政策更新则内容变、缓存自动失效 */
  app.get('/api/policies', (req, res) => {
    const etag = `"${policyVersion}"`;
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
    res.setHeader('ETag', etag);
    res.setHeader('Vary', 'Accept-Encoding');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.json({ version: policyVersion, verifiedOn, policies });
  });

  /* 匹配结果依赖个人填写内容：不进入任何公共缓存 */
  app.post('/api/match', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const results = matchPolicies(req.body?.profile).map((r) => ({
      id: r.id, name: r.name, short: r.short, category: r.category, status: r.status,
      reason: r.reason, route: r.route, checks: r.checks, verifiedOn: r.verifiedOn, rank: r.rank
    }));
    res.json({ version: policyVersion, results });
  });

  /* 知乎「相关经验」：展开详情时按需检索，不阻塞任何主流程。
     只把政策 ID 与来港目的两个粗粒度字段用于生成检索词，个人画像不下发到知乎。
     未配置 ZHIHU_ACCESS_SECRET 或知乎不可用时返回 available:false，政策匹配不受影响。 */
  app.post('/api/zhihu/experiences', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const policy = policies.find((p) => p.id === String(req.body?.policyId || ''));
    if (!policy) return res.status(400).json({ error: '未知的政策' });
    const profile = req.body?.profile || {};
    const coarse = { intent: ['study', 'stay', 'work'].includes(profile.intent) ? profile.intent : '' };
    try {
      const { query, results, cached } = await searchExperiences(policy, coarse);
      res.json({ available: true, cached, query, results: results.slice(0, 10) });
    } catch (error) {
      const reason = ['not_configured', 'zhihu_auth', 'zhihu_rate_limited', 'zhihu_error', 'timeout', 'network'].includes(error?.code) ? error.code : 'zhihu_error';
      res.json({ available: false, reason });
    }
  });

  if (serveStatic) {
    /* 未压缩版本的兜底：缓存策略与预压缩分支保持一致 */
    app.use(express.static(distDir, {
      index: 'index.html',
      setHeaders(res, filePath) {
        const rel = path.relative(distDir, filePath).split(path.sep).join('/');
        res.setHeader('Cache-Control', rel.startsWith('assets/') ? IMMUTABLE : NO_CACHE);
        res.setHeader('Vary', 'Accept-Encoding');
        if (rel === 'index.html') res.setHeader('CDN-Cache-Control', 'no-store');
      }
    }));
    app.get('/{*path}', (req, res) => {
      sendHtml(req, res, path.join(distDir, 'index.html'));
    });
  }

  return app;
}
