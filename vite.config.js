import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/* 生产构建：把入口 CSS 内联进 HTML。
   首屏渲染只需一次 HTML 往返，不再串行等待 CSS；HTML 保持 no-cache，静态资源才长缓存。 */
function inlineEntryCss() {
  return {
    name: 'inline-entry-css',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const htmlPath = path.join('dist', 'index.html');
      if (!fs.existsSync(htmlPath)) return;
      let html = fs.readFileSync(htmlPath, 'utf8');
      const used = [];
      html = html.replace(/<link[^>]+rel="stylesheet"[^>]*>/g, (tag) => {
        const match = tag.match(/href="([^"]+\.css)"/);
        if (!match) return tag;
        const file = path.join('dist', match[1].replace(/^\//, ''));
        if (!fs.existsSync(file)) return tag;
        used.push(file);
        return `<style>${fs.readFileSync(file, 'utf8')}</style>`;
      });
      fs.writeFileSync(htmlPath, html);
      for (const file of used) fs.rmSync(file, { force: true });
      if (used.length) console.log(`[inline-entry-css] 内联 ${used.length} 个样式文件，已移除外链 CSS`);
    }
  };
}

/* 开发时把 Express 应用挂进 Vite dev server：
   页面、HMR、/api 全在同一个端口、同一个进程里。
   这样 `npm run dev` 只需要一条纯 vite 命令（不经过 shell、不需要并发的第二个进程）。 */
function devApi() {
  return {
    name: 'dev-api',
    apply: 'serve',
    async configureServer(server) {
      try { if (fs.existsSync('.env')) process.loadEnvFile('.env'); } catch { /* 环境变量可选 */ }
      const { createApp } = await import('./server/app.js');
      const api = createApp({ serveStatic: false });
      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/')) return next();
        api(req, res, next);
      });
    }
  };
}

export default defineConfig({
  plugins: [devApi(), inlineEntryCss()],
  build: {
    outDir: 'dist',
    target: ['es2019', 'safari13'],
    cssCodeSplit: false,
    reportCompressedSize: true,
    rollupOptions: {
      output: {
        /* React 运行时单独成块：版本不变则长期命中缓存 */
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/scheduler')) return 'react';
        }
      }
    }
  }
});
