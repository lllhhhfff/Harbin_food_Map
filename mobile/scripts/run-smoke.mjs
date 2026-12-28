import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_DIR = path.resolve(__dirname, '..');
const electronPath = path.resolve(
  MOBILE_DIR,
  '..',
  'desktop',
  'node_modules',
  'electron',
  'dist',
  'electron.exe'
);

if (!fs.existsSync(electronPath)) {
  console.error('未找到 Electron，请先在 desktop 目录执行 npm install');
  process.exit(1);
}

const result = spawnSync(electronPath, [path.join(__dirname, 'mobile-smoke.cjs')], {
  stdio: 'inherit',
  cwd: MOBILE_DIR,
});

process.exit(result.status ?? 1);
