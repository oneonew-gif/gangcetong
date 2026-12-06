/* 构建后预压缩：生成 .br / .gz，服务端按 Accept-Encoding 直接吐出，运行时不压缩 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const DIST = path.resolve(process.argv[2] || 'dist');
/* HTML 不做预压缩：它是版本指针，必须实时读取，否则会指向已下线的 hash 资源 */
const EXT = new Set(['.js', '.css', '.svg', '.json']);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXT.has(path.extname(entry.name)) && !/\.(br|gz)$/.test(entry.name)) out.push(full);
  }
  return out;
}

if (!fs.existsSync(DIST)) {
  console.error('dist 不存在，先运行 vite build');
  process.exit(1);
}

for (const stale of ['index.html.br', 'index.html.gz']) {
  const f = path.join(DIST, stale);
  if (fs.existsSync(f)) { fs.rmSync(f); console.log(`已移除过期的 HTML 预压缩文件：${stale}`); }
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const rows = [];
let rawSum = 0; let brSum = 0; let gzSum = 0;

for (const file of walk(DIST)) {
  const raw = fs.readFileSync(file);
  const br = zlib.brotliCompressSync(raw, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length }
  });
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(`${file}.br`, br);
  fs.writeFileSync(`${file}.gz`, gz);
  rawSum += raw.length; brSum += br.length; gzSum += gz.length;
  rows.push([path.relative(DIST, file), kb(raw.length), kb(br.length), kb(gz.length)]);
}

const width = Math.max(...rows.map((r) => r[0].length), 8);
console.log(`\n${'文件'.padEnd(width)}  ${'原始'.padStart(9)}  ${'brotli'.padStart(9)}  ${'gzip'.padStart(9)}`);
for (const [name, raw, br, gz] of rows) {
  console.log(`${name.padEnd(width)}  ${raw.padStart(9)}  ${br.padStart(9)}  ${gz.padStart(9)}`);
}
console.log(`${'合计'.padEnd(width)}  ${kb(rawSum).padStart(9)}  ${kb(brSum).padStart(9)}  ${kb(gzSum).padStart(9)}`);
