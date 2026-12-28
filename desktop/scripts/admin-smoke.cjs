const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const DESKTOP_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(DESKTOP_DIR, 'data');
const INBOX_DIR = path.join(DESKTOP_DIR, 'inbox');
const DATA_FILE = path.join(DATA_DIR, 'markers.json');
const CONFIG_FILE = path.join(DATA_DIR, 'admin-config.json');
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'harbin-admin-smoke-'));
const REMOTE_DIR = path.join(TMP_ROOT, 'remote.git');
const WORK_DIR = path.join(TMP_ROOT, 'repo');

const CONSOLE_LOGS = [];
let finished = false;

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
}

function readLocal() {
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function readWorkShared() {
  return JSON.parse(fs.readFileSync(path.join(WORK_DIR, 'shared', 'markers.json'), 'utf8'));
}

function readRemoteShared() {
  return JSON.parse(git(REMOTE_DIR, ['show', 'main:shared/markers.json']));
}

function cleanup() {
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(INBOX_DIR, { recursive: true, force: true }); } catch {}
}

function finish(code, report) {
  if (finished) return;
  finished = true;
  console.log('ADMIN_SMOKE_REPORT ' + JSON.stringify(report));
  cleanup();
  app.exit(code);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setupFixtures() {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.rmSync(INBOX_DIR, { recursive: true, force: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(INBOX_DIR, { recursive: true });

  fs.mkdirSync(REMOTE_DIR, { recursive: true });
  git(REMOTE_DIR, ['init', '--bare', '--initial-branch=main']);
  fs.mkdirSync(WORK_DIR, { recursive: true });
  git(WORK_DIR, ['init', '--initial-branch=main']);
  git(WORK_DIR, ['config', 'user.name', 'smoke-admin']);
  git(WORK_DIR, ['config', 'user.email', 'smoke@example.com']);
  git(WORK_DIR, ['remote', 'add', 'origin', REMOTE_DIR]);

  const m = (id, name, category, note, author, x, y) => ({
    id, name, note, category, author, x, y, createdAt: '2026-12-01T00:00:00.000Z',
  });

  const shared = [
    m(1, '老张烧烤', 'food', '原备注', '张三', 1000, 1000),
    m(2, '中央大街', 'fun', '', '张三', 2000, 2000),
    m(3, '仅已发布的旧标记', 'food', '旧数据', '张三', 3000, 3000),
  ];
  const local = [
    m(1, '老张烧烤', 'food', '本地新备注', '张三', 1000, 1000),
    m(2, '中央大街', 'fun', '', '张三', 2000, 2000),
    m(4, '本地新标记', 'fun', '本地添加', '管理员', 4000, 4000),
  ];

  fs.mkdirSync(path.join(WORK_DIR, 'shared'), { recursive: true });
  fs.mkdirSync(path.join(WORK_DIR, 'desktop'), { recursive: true });
  fs.writeFileSync(path.join(WORK_DIR, 'shared', 'markers.json'), JSON.stringify(shared, null, 2) + '\n', 'utf8');
  git(WORK_DIR, ['add', 'shared/markers.json']);
  git(WORK_DIR, ['commit', '-m', 'init shared data']);
  git(WORK_DIR, ['push', '-u', 'origin', 'main']);

  fs.writeFileSync(DATA_FILE, JSON.stringify(local, null, 2) + '\n', 'utf8');
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ repoPath: WORK_DIR }, null, 2) + '\n', 'utf8');

  const submission = [
    { ...local[0], name: '老张烧烤(小明改)', note: '原备注' },
    { ...local[1], author: '小明' },
    m(5, '小明推荐红肠', 'food', '好吃', '小明', 5000, 5000),
  ];
  fs.writeFileSync(path.join(INBOX_DIR, '小明.json'), JSON.stringify(submission, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(INBOX_DIR, '一致.json'), JSON.stringify(local, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(INBOX_DIR, '坏文件.json'), '{"not":"an array"}', 'utf8');
}

function waitForLoad(win) {
  return new Promise((resolve) => {
    if (!win.webContents.isLoading()) return resolve();
    win.webContents.once('did-finish-load', resolve);
  });
}

async function runMainTests(mainWin, adminWin, report) {
  const mainJs = (code) => mainWin.webContents.executeJavaScript(code, true);
  const adminJs = (code) => adminWin.webContents.executeJavaScript(code, true);

  report.initialPins = await mainJs(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const n = document.querySelectorAll('.leaflet-marker-icon.pin-icon').length;
      if (n > 0 || Date.now() - start > 3000) resolve(n);
      else setTimeout(tick, 100);
    };
    tick();
  })`);

  report.state1 = await mainJs(`window.adminAPI.getState()`);
  const sub1 = report.state1.submissions.find((s) => s.file === '小明.json');
  report.sub1Items = sub1 ? sub1.items.map((i) => i.key) : null;
  report.sub1Missing = sub1 ? sub1.missingLocal : null;
  report.sub1UpdateFields = sub1 ? sub1.items.find((i) => i.type === 'update')?.fields.map((f) => f.field) : null;
  report.state1OwnKeys = report.state1.ownChanges.map((c) => c.key);
  report.state1Processed = report.state1.processedSubmissions;
  report.state1Files = report.state1.submissions.map((s) => s.file);

  await adminJs(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if ((document.querySelector('#inbox-list .card') && document.querySelector('#own-list input[data-key]')) || Date.now() - start > 4000) resolve(true);
      else setTimeout(tick, 100);
    };
    tick();
  })`);

  report.adminCards = await adminJs(`document.querySelectorAll('#inbox-list .card').length`);
  report.adminOwnItems = await adminJs(`document.querySelectorAll('#own-list input[data-key]').length`);

  // selective approve in XiaoMing card: uncheck update id 2 (author change)
  report.approve1 = await adminJs(`(async () => {
    const card = [...document.querySelectorAll('#inbox-list .card')].find((c) => c.querySelector('.card-title')?.textContent === '小明.json');
    if (!card) return { ok: false, err: 'no card' };
    for (const input of card.querySelectorAll('input[data-key]')) {
      if (input.dataset.key.startsWith('update:2:')) input.checked = false;
    }
    card.querySelector('.card-actions .btn-primary').click();
    await new Promise((r) => setTimeout(r, 900));
    return { ok: true, message: document.getElementById('message')?.textContent || '' };
  })()`);
  report.localAfterApprove1 = readLocal();
  report.pinsAfterApprove1 = await mainJs(`document.querySelectorAll('.leaflet-marker-icon.pin-icon').length`);
  report.state2 = await mainJs(`window.adminAPI.getState()`);
  const sub2 = report.state2.submissions.find((s) => s.file === '小明.json');
  report.sub2ItemKeys = sub2 ? sub2.items.map((i) => i.key) : [];

  // approve the remaining item (author change on id 2)
  report.approve2 = await adminJs(`(async () => {
    const card = [...document.querySelectorAll('#inbox-list .card')].find((c) => c.querySelector('.card-title')?.textContent === '小明.json');
    if (!card) return { ok: false, err: 'no card' };
    card.querySelector('.card-actions .btn-primary').click();
    await new Promise((r) => setTimeout(r, 900));
    return { ok: true, message: document.getElementById('message')?.textContent || '' };
  })()`);
  report.localAfterApprove2 = readLocal();
  report.state3Files = (await mainJs(`window.adminAPI.getState()`)).submissions.map((s) => s.file);

  // upload: uncheck delete:3 first, keep update:1 and add:4
  report.upload1 = await adminJs(`(async () => {
    const del = document.querySelector('#own-list input[data-key="delete:3"]');
    if (!del) return { ok: false, err: 'no delete checkbox' };
    del.checked = false;
    document.getElementById('btn-upload').click();
    const start = Date.now();
    while (document.getElementById('btn-upload').disabled && Date.now() - start < 8000) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return {
      ok: true,
      message: document.getElementById('message')?.textContent || '',
      resultText: document.getElementById('upload-result-text')?.textContent || '',
      log: document.getElementById('upload-log')?.textContent || '',
    };
  })()`);
  report.workSharedAfter1 = readWorkShared();
  report.remoteSharedAfter1 = readRemoteShared();
  report.state4OwnKeys = (await mainJs(`window.adminAPI.getState()`)).ownChanges.map((c) => c.key);

  // upload remaining delete:3
  report.upload2 = await adminJs(`(async () => {
    const del = document.querySelector('#own-list input[data-key="delete:3"]');
    if (!del) return { ok: false, err: 'no delete checkbox after first upload' };
    del.checked = true;
    document.getElementById('btn-upload').click();
    const start = Date.now();
    while (document.getElementById('btn-upload').disabled && Date.now() - start < 8000) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return { ok: true, message: document.getElementById('message')?.textContent || '', log: document.getElementById('upload-log')?.textContent || '' };
  })()`);
  report.remoteSharedAfter2 = readRemoteShared();
  report.state5OwnKeys = (await mainJs(`window.adminAPI.getState()`)).ownChanges.map((c) => c.key);
  report.gitLog = git(WORK_DIR, ['log', '--oneline', '-3']);
  report.remoteGitLog = git(REMOTE_DIR, ['log', '--oneline', 'main', '-3']);
  report.consoleLogs = CONSOLE_LOGS;
}

async function main() {
  setupFixtures();
  const windows = [];
  app.on('browser-window-created', (_event, win) => {
    windows.push(win);
    win.webContents.on('console-message', (...args) => {
      const first = args[0];
      if (first && typeof first === 'object' && 'message' in first) {
        CONSOLE_LOGS.push({ level: first.level, message: first.message });
      } else {
        CONSOLE_LOGS.push({ level: args[1], message: args[2] });
      }
    });
  });

  await app.whenReady();
  const mainStart = Date.now();
  while (!windows[0] && Date.now() - mainStart < 5000) await sleep(100);
  const mainWin = windows[0];
  if (!mainWin) throw new Error('main window did not open');
  await waitForLoad(mainWin);

  await mainWin.webContents.executeJavaScript(`window.harbinAPI.openAdmin()`, true);
  const adminStart = Date.now();
  while (!windows[1] && Date.now() - adminStart < 5000) await sleep(100);
  if (!windows[1]) throw new Error('admin window did not open');
  const adminWin = windows[1];
  await waitForLoad(adminWin);
  await sleep(500);

  const report = {};
  await runMainTests(mainWin, adminWin, report);

  const local = readLocal();
  const byId = (arr, id) => arr.find((x) => Number(x.id) === id);
  const ownFirst = report.state1OwnKeys;
  const remoteAfter1 = report.remoteSharedAfter1;
  const remoteAfter2 = report.remoteSharedAfter2;

  const ok =
    report.initialPins === 3 &&
    report.state1.repoRoot === WORK_DIR &&
    report.state1Processed === 1 &&
    report.state1Files.includes('小明.json') && report.state1Files.includes('坏文件.json') &&
    JSON.stringify(report.sub1Items.slice().sort()) === JSON.stringify(['add:2', 'update:1:0', 'update:2:1']) &&
    report.sub1Missing === 1 &&
    Array.isArray(report.sub1UpdateFields) && report.sub1UpdateFields.includes('name') &&
    JSON.stringify(ownFirst) === JSON.stringify(['update:1', 'add:4', 'delete:3']) &&
    report.adminCards === 2 && report.adminOwnItems === 3 &&
    report.approve1.ok === true &&
    byId(report.localAfterApprove1, 1)?.name === '老张烧烤(小明改)' &&
    byId(report.localAfterApprove1, 1)?.note === '原备注' &&
    byId(report.localAfterApprove1, 2)?.author === '张三' &&
    report.localAfterApprove1.length === 4 &&
    byId(report.localAfterApprove1, 5)?.name === '小明推荐红肠' &&
    byId(report.localAfterApprove1, 5)?.author === '小明' &&
    report.pinsAfterApprove1 === 4 &&
    JSON.stringify(report.sub2ItemKeys) === JSON.stringify(['update:2:1']) &&
    report.approve2.ok === true &&
    byId(report.localAfterApprove2, 2)?.author === '小明' &&
    report.localAfterApprove2.length === 4 &&
    report.state3Files.includes('小明.json') === false &&
    report.upload1.ok === true &&
    report.upload1.log.includes('[git push] ok') &&
    report.workSharedAfter1.length === 5 &&
    byId(report.workSharedAfter1, 1)?.name === '老张烧烤(小明改)' &&
    byId(report.workSharedAfter1, 1)?.note === '原备注' &&
    byId(report.workSharedAfter1, 2)?.author === '小明' &&
    byId(report.workSharedAfter1, 3)?.name === '仅已发布的旧标记' &&
    byId(report.workSharedAfter1, 4)?.name === '本地新标记' &&
    byId(report.workSharedAfter1, 5)?.name === '小明推荐红肠' &&
    byId(remoteAfter1, 1)?.name === '老张烧烤(小明改)' &&
    byId(remoteAfter1, 4)?.name === '本地新标记' &&
    byId(remoteAfter1, 5)?.name === '小明推荐红肠' &&
    byId(remoteAfter1, 3)?.name === '仅已发布的旧标记' &&
    JSON.stringify(report.state4OwnKeys) === JSON.stringify(['delete:3']) &&
    report.upload2.ok === true &&
    remoteAfter2.length === 4 &&
    !byId(remoteAfter2, 3) &&
    byId(remoteAfter2, 4)?.name === '本地新标记' &&
    byId(remoteAfter2, 5)?.name === '小明推荐红肠' &&
    report.state5OwnKeys.length === 0 &&
    /data: 更新共享标记数据/.test(report.gitLog) &&
    /data: 更新共享标记数据/.test(report.remoteGitLog) &&
    CONSOLE_LOGS.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

setTimeout(() => finish(1, { error: 'global timeout', consoleLogs: CONSOLE_LOGS }), 60000);

main().catch((err) => finish(1, { error: String((err && err.stack) || err), consoleLogs: CONSOLE_LOGS }));

require('../main.js');
