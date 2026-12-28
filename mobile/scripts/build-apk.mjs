import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepare, MOBILE_DIR, ROOT_DIR } from './prepare.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ANDROID_DIR = path.join(MOBILE_DIR, 'android');

function findToolchain() {
  const jdkCandidates = [
    process.env.JAVA_HOME,
    'C:\\Users\\luhaifeng\\AndroidTools\\jdk17',
  ].filter(Boolean);
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    'C:\\Users\\luhaifeng\\AndroidTools\\sdk',
  ].filter(Boolean);

  const jdkHome = jdkCandidates.find((dir) => fs.existsSync(path.join(dir, 'bin', 'java.exe')));
  const sdkHome = sdkCandidates.find((dir) => fs.existsSync(path.join(dir, 'platforms')));

  if (!jdkHome) {
    throw new Error('未找到 JDK 17，请安装后设置环境变量 JAVA_HOME（详见 README「Android 构建环境」）');
  }
  if (!sdkHome) {
    throw new Error('未找到 Android SDK，请安装后设置环境变量 ANDROID_HOME（详见 README「Android 构建环境」）');
  }
  return { jdkHome, sdkHome };
}

function main() {
  prepare();
  const { jdkHome, sdkHome } = findToolchain();

  fs.writeFileSync(
    path.join(ANDROID_DIR, 'local.properties'),
    `sdk.dir=${sdkHome.replace(/\\/g, '\\\\')}\n`,
    'utf8'
  );

  const env = {
    ...process.env,
    JAVA_HOME: jdkHome,
    ANDROID_HOME: sdkHome,
    ANDROID_SDK_ROOT: sdkHome,
    PATH: [
      path.join(jdkHome, 'bin'),
      path.join(sdkHome, 'platform-tools'),
      process.env.PATH || '',
    ].join(path.delimiter),
  };

  console.log('开始构建 Android APK（首次构建需要下载 Gradle 依赖，稍等）…');
  execFileSync('cmd.exe', ['/d', '/c', 'gradlew.bat', 'assembleDebug', '--console=plain'], {
    cwd: ANDROID_DIR,
    env,
    stdio: 'inherit',
  });

  const builtApk = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  if (!fs.existsSync(builtApk)) {
    throw new Error('构建完成但未找到 APK 文件');
  }

  const distDir = path.join(ROOT_DIR, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const outApk = path.join(distDir, '哈尔滨美食地图-安卓版.apk');
  fs.copyFileSync(builtApk, outApk);

  const sizeMB = (fs.statSync(outApk).size / 1024 / 1024).toFixed(1);
  console.log(`APK 构建完成：${outApk}（${sizeMB} MB）`);
}

try {
  main();
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
