import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MOBILE_DIR = path.resolve(__dirname, '..');
export const ROOT_DIR = path.resolve(MOBILE_DIR, '..');
const WWW_DIR = path.join(MOBILE_DIR, 'www');
const ASSETS_DIR = path.join(WWW_DIR, 'assets');
const ANDROID_WWW_DIR = path.join(MOBILE_DIR, 'android', 'app', 'src', 'main', 'assets', 'www');

export function prepare() {
  const mapSource = path.join(ROOT_DIR, 'desktop', 'assets', 'harbin-map.jpg');
  const seedSource = path.join(ROOT_DIR, 'shared', 'markers.json');

  if (!fs.existsSync(mapSource)) {
    throw new Error('缺少离线地图图片 desktop/assets/harbin-map.jpg，请先在 desktop 目录执行 npm run build:map');
  }

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.copyFileSync(mapSource, path.join(ASSETS_DIR, 'harbin-map.jpg'));

  let seed = [];
  if (fs.existsSync(seedSource)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(seedSource, 'utf8'));
      if (Array.isArray(parsed)) seed = parsed;
    } catch {
      seed = [];
    }
  }
  fs.writeFileSync(path.join(ASSETS_DIR, 'seed-markers.json'), JSON.stringify(seed, null, 2) + '\n', 'utf8');

  fs.rmSync(ANDROID_WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(ANDROID_WWW_DIR), { recursive: true });
  fs.cpSync(WWW_DIR, ANDROID_WWW_DIR, { recursive: true });

  console.log(`手机端资源已准备：地图图片、初始标记 ${seed.length} 个，已同步到 Android assets`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepare();
}
