/* 开发预览入口：不经过 shell，也不含任何 shell 语法（引号 / && / 管道）。
   预览侧只按 argv 直接执行脚本，因此由 Node 自己编排两个子进程：
   - api：Express（server/index.js），只监听 127.0.0.1
   - web：Vite dev server，只监听 127.0.0.1，/api 反代到 3000
   任一子进程退出即整体收尾，避免留下孤儿进程。 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(import.meta.dirname, '..');
const HOST = '127.0.0.1';
const API_PORT = process.env.PORT || '3000';
const WEB_PORT = process.env.VITE_PORT || '5173';

const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
if (!fs.existsSync(viteBin)) {
  console.error('[dev] 找不到 vite，请先执行 npm install');
  process.exit(1);
}

const env = { ...process.env, HOST, PORT: API_PORT };
const children = [];
let stopping = false;
let exitCode = 0;

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  exitCode = code;
  for (const { child } of children) {
    try { child.kill('SIGTERM'); } catch { /* 已退出 */ }
  }
  setTimeout(() => process.exit(exitCode), 150);
}

function start(name, args) {
  const child = spawn(process.execPath, args, { cwd: ROOT, env, shell: false, stdio: 'inherit' });
  child.on('error', (error) => {
    console.error(`[dev] ${name} 启动失败：${error.message}`);
    shutdown(1);
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.log(`[dev] ${name} 已退出（code=${code ?? '-'} signal=${signal ?? '-'}），正在收尾`);
    shutdown(code ?? 1);
  });
  children.push({ name, child });
  return child;
}

start('api', [path.join(ROOT, 'server', 'index.js')]);
start('web', [viteBin, '--host', HOST, '--port', WEB_PORT, '--strictPort']);

console.log(`[dev] 后端 http://${HOST}:${API_PORT}｜前端 http://${HOST}:${WEB_PORT}`);

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
