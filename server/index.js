/* 生产/独立启动入口：加载 .env、创建应用并监听。
   开发时不需要这个进程——Vite 会把 createApp() 以中间件形式挂进同一个 dev server。 */
import fs from 'node:fs';

try { if (fs.existsSync('.env')) process.loadEnvFile('.env'); } catch { /* 环境变量可选 */ }

const { createApp } = await import('./app.js');
const { startReminderWorker } = await import('./reminders.js');
const app = createApp({ serveStatic: true });
const port = Number(process.env.PORT) || 3000;
/* 云端需要 0.0.0.0 才能被网关访问；本地只想本机访问时设 HOST=127.0.0.1 */
const host = process.env.HOST || '0.0.0.0';
app.listen(port, host, () => {
  startReminderWorker();
  console.log(`港策通服务已启动：http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
});
