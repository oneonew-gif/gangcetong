import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const staging = fs.mkdtempSync(path.resolve('.gct-build-'));
const dist = path.resolve('dist');

// Publish assets first and switch HTML last. Open tabs can still import older hashed chunks.
function publish(source, target) {
  if (fs.statSync(source).isDirectory()) {
    fs.mkdirSync(target, { recursive: true });
    for (const name of fs.readdirSync(source)) publish(path.join(source, name), path.join(target, name));
    return;
  }
  fs.renameSync(source, target);
}

try {
  await build({ build: { outDir: staging } });
  execFileSync(process.execPath, ['scripts/compress.js', staging], { stdio: 'inherit' });
  fs.mkdirSync(dist, { recursive: true });
  for (const name of fs.readdirSync(staging)) {
    if (name !== 'index.html') publish(path.join(staging, name), path.join(dist, name));
  }
  publish(path.join(staging, 'index.html'), path.join(dist, 'index.html'));
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
