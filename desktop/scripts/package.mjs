import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(DESKTOP_DIR, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

async function main() {
  if (!fs.existsSync(path.join(DESKTOP_DIR, 'assets', 'harbin-map.jpg'))) {
    throw new Error('缺少地图图片，请先运行 npm run build:map');
  }

  const appPaths = await packager({
    dir: DESKTOP_DIR,
    out: DIST_DIR,
    name: 'HarbinMap',
    executableName: '哈尔滨美食地图',
    appVersion: '1.0.0',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    icon: path.join(DESKTOP_DIR, 'assets', 'icon.ico'),
    win32metadata: {
      CompanyName: 'HarbinMap',
      FileDescription: '哈尔滨美食地图',
      ProductName: '哈尔滨美食地图',
      InternalName: 'HarbinMap',
      OriginalFilename: '哈尔滨美食地图.exe',
    },
    ignore: [
      /^\/scripts($|\/)/,
      /^\/data($|\/)/,
      /^\/package-lock\.json$/,
      /^\/\.gitignore$/,
    ],
  });

  console.log('打包完成:');
  for (const p of appPaths) console.log('  ' + p);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
