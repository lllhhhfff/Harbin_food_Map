import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MOBILE_DIR = path.resolve(__dirname, '..');
export const ROOT_DIR = path.resolve(MOBILE_DIR, '..');
const WWW_DIR = path.join(MOBILE_DIR, 'www');
const ASSETS_DIR = path.join(WWW_DIR, 'assets');
const ANDROID_WWW_DIR = path.join(MOBILE_DIR, 'android', 'app', 'src', 'main', 'assets', 'www');

function loadAmapConfig() {
  const configFile = path.join(MOBILE_DIR, 'amap.config.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    if (parsed && typeof parsed.key === 'string' && parsed.key && typeof parsed.securityJsCode === 'string' && parsed.securityJsCode) {
      return { key: parsed.key, securityJsCode: parsed.securityJsCode };
    }
  } catch {
    return null;
  }
  return null;
}

function loadGithubConfig() {
  const configFile = path.join(MOBILE_DIR, 'github.config.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    if (
      parsed &&
      typeof parsed.owner === 'string' && parsed.owner &&
      typeof parsed.repo === 'string' && parsed.repo &&
      typeof parsed.branch === 'string' && parsed.branch &&
      typeof parsed.token === 'string' && parsed.token
    ) {
      return { owner: parsed.owner, repo: parsed.repo, branch: parsed.branch, token: parsed.token };
    }
  } catch {
    return null;
  }
  return null;
}

function loadGiteeConfig() {
  const configFile = path.join(MOBILE_DIR, 'gitee.config.json');
  try {
    const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    if (
      parsed &&
      typeof parsed.owner === 'string' && parsed.owner &&
      typeof parsed.repo === 'string' && parsed.repo &&
      typeof parsed.branch === 'string' && parsed.branch &&
      typeof parsed.token === 'string' && parsed.token
    ) {
      return { owner: parsed.owner, repo: parsed.repo, branch: parsed.branch, token: parsed.token };
    }
  } catch {
    return null;
  }
  return null;
}

export function prepare() {
  const mapSource = path.join(ROOT_DIR, 'desktop', 'assets', 'harbin-map.jpg');
  const metaSource = path.join(ROOT_DIR, 'desktop', 'assets', 'map-meta.json');
  const seedSource = path.join(ROOT_DIR, 'shared', 'markers.json');

  if (!fs.existsSync(mapSource)) {
    throw new Error('缺少离线地图图片 desktop/assets/harbin-map.jpg，请先在 desktop 目录执行 npm run build:map');
  }

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  fs.copyFileSync(mapSource, path.join(ASSETS_DIR, 'harbin-map.jpg'));
  if (fs.existsSync(metaSource)) {
    fs.copyFileSync(metaSource, path.join(ASSETS_DIR, 'map-meta.json'));
  }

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

  const amapConfig = loadAmapConfig();
  const configJs = amapConfig
    ? `window.__AMAP_CONFIG__ = ${JSON.stringify(amapConfig)};\n`
    : 'window.__AMAP_CONFIG__ = null;\n';
  fs.writeFileSync(path.join(ASSETS_DIR, 'amap-config.js'), configJs, 'utf8');

  const githubConfig = loadGithubConfig();
  const githubConfigJs = githubConfig
    ? `window.__GITHUB_CONFIG__ = ${JSON.stringify(githubConfig)};\n`
    : 'window.__GITHUB_CONFIG__ = null;\n';
  fs.writeFileSync(path.join(ASSETS_DIR, 'github-config.js'), githubConfigJs, 'utf8');

  const giteeConfig = loadGiteeConfig();
  const giteeConfigJs = giteeConfig
    ? `window.__GITEE_CONFIG__ = ${JSON.stringify(giteeConfig)};\n`
    : 'window.__GITEE_CONFIG__ = null;\n';
  fs.writeFileSync(path.join(ASSETS_DIR, 'gitee-config.js'), giteeConfigJs, 'utf8');

  fs.rmSync(ANDROID_WWW_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(ANDROID_WWW_DIR), { recursive: true });
  fs.cpSync(WWW_DIR, ANDROID_WWW_DIR, { recursive: true });

  const submitDesc = giteeConfig ? 'Gitee（优先）' : githubConfig ? 'GitHub' : '未配置（仅可导出文件）';
  console.log(
    `手机端资源已准备：地图图片、初始标记 ${seed.length} 个、高德配置${amapConfig ? '已注入' : '未配置（将使用离线底图）'}、建议提交目标：${submitDesc}，已同步到 Android assets`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepare();
}
