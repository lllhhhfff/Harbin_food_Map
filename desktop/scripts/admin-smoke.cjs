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
const GITEE_DIR = path.join(TMP_ROOT, 'gitee.git');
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

function readGiteeShared() {
  return JSON.parse(git(GITEE_DIR, ['show', 'main:shared/markers.json']));
}

function giteeHasFile(file) {
  try {
    git(GITEE_DIR, ['cat-file', '-e', `main:${file}`]);
    return true;
  } catch {
    return false;
  }
}

function remoteHasFile(file) {
  try {
    git(REMOTE_DIR, ['cat-file', '-e', `main:${file}`]);
    return true;
  } catch {
    return false;
  }
}

function cleanup() {
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(INBOX_DIR, { recursive: true, force: true }); } catch {}
}

function finish(code, report) {
  if (finished) return;
  finished = true;
  if (process.env.HARBIN_REPORT_FILE) {
    try { fs.writeFileSync(process.env.HARBIN_REPORT_FILE, JSON.stringify(report, null, 2), 'utf8'); } catch {}
  }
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
  fs.mkdirSync(GITEE_DIR, { recursive: true });
  git(GITEE_DIR, ['init', '--bare', '--initial-branch=main']);
  fs.mkdirSync(WORK_DIR, { recursive: true });
  git(WORK_DIR, ['init', '--initial-branch=main']);
  git(WORK_DIR, ['config', 'user.name', 'smoke-admin']);
  git(WORK_DIR, ['config', 'user.email', 'smoke@example.com']);
  git(WORK_DIR, ['remote', 'add', 'origin', REMOTE_DIR]);
  git(WORK_DIR, ['remote', 'add', 'gitee', GITEE_DIR]);

  const m = (id, name, category, note, author, area, lng, lat) => ({
    id, name, note, category, author, city: '哈尔滨市', adcode: '230100', area, lng, lat, createdAt: '2026-12-01T00:00:00.000Z',
  });

  const shared = [
    m(1, '老张烧烤', 'food', '原备注', '张三', '道外区', 126.68, 45.79),
    m(2, '中央大街', 'fun', '', '张三', '道里区', 126.62, 45.77),
    m(3, '仅已发布的旧标记', 'food', '旧数据', '张三', '南岗区', 126.65, 45.75),
  ];

  fs.mkdirSync(path.join(WORK_DIR, 'shared'), { recursive: true });
  fs.mkdirSync(path.join(WORK_DIR, 'submissions'), { recursive: true });
  fs.mkdirSync(path.join(WORK_DIR, 'desktop'), { recursive: true });
  fs.writeFileSync(path.join(WORK_DIR, 'shared', 'markers.json'), JSON.stringify(shared, null, 2) + '\n', 'utf8');

  const v2 = {
    format: 'harbin-food-map-submission',
    version: 2,
    submissionId: 'sub-test-1',
    author: '张三',
    deviceId: 'dev-1',
    createdAt: '2026-12-28T10:00:00.000Z',
    baseVersion: 'abc12345',
    items: [
      { action: 'update', id: 1, marker: { id: 1, name: '老张烧烤(改)', note: '新备注', category: 'food', author: '张三', city: '哈尔滨市', adcode: '230100', area: '道外区', lng: 126.6801, lat: 45.7901 } },
      { action: 'add', marker: { name: '张三新店', note: '推荐', category: 'food', author: '张三', city: '哈尔滨市', adcode: '230100', area: '道里区', lng: 126.61, lat: 45.76, createdAt: '2026-12-28T10:01:00.000Z' } },
      { action: 'delete', id: 2, marker: shared[1] },
    ],
    markers: [],
  };
  fs.writeFileSync(path.join(WORK_DIR, 'submissions', '张三-dev-1.json'), JSON.stringify(v2, null, 2) + '\n', 'utf8');

  const v2ignore = {
    format: 'harbin-food-map-submission',
    version: 2,
    submissionId: 'sub-test-2',
    author: '李四',
    deviceId: 'dev-2',
    createdAt: '2026-12-28T11:00:00.000Z',
    baseVersion: 'abc12345',
    items: [
      { action: 'add', marker: { name: '待忽略标记', note: '', category: 'fun', author: '李四', area: '道里区', lng: 126.60, lat: 45.77, createdAt: '2026-12-28T11:01:00.000Z' } },
    ],
    markers: [],
  };
  fs.writeFileSync(path.join(WORK_DIR, 'submissions', '李四-dev-2.json'), JSON.stringify(v2ignore, null, 2) + '\n', 'utf8');

  git(WORK_DIR, ['add', 'shared/markers.json', 'submissions']);
  git(WORK_DIR, ['commit', '-m', 'init shared and submissions']);
  git(WORK_DIR, ['push', '-u', 'origin', 'main']);
  git(WORK_DIR, ['push', 'gitee', 'main']);

  fs.writeFileSync(DATA_FILE, JSON.stringify(shared, null, 2) + '\n', 'utf8');
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ repoPath: WORK_DIR }, null, 2) + '\n', 'utf8');

  const legacy = [
    { ...shared[0], note: '旧格式备注' },
    { id: 11, name: '旧格式新标记', note: '来自旧版', category: 'fun', author: '王小', x: 5000, y: 3000, createdAt: '2026-12-28T09:00:00.000Z' },
  ];
  fs.writeFileSync(path.join(INBOX_DIR, 'legacy-王小.json'), JSON.stringify(legacy, null, 2) + '\n', 'utf8');
}

const HELPERS = `
window.__at = {
  btnIn(scope, label) {
    return [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === label) || null;
  },
  cardByTitle(title) {
    return [...document.querySelectorAll('#submission-list .card')].find((c) => c.querySelector('.card-title')?.textContent === title) || null;
  },
  cardInfo(title) {
    const card = this.cardByTitle(title);
    if (!card) return null;
    return {
      keys: [...card.querySelectorAll('input[data-key]')].map((i) => ({ key: i.dataset.key, checked: i.checked })),
      badges: [...card.querySelectorAll('.change-title')].map((t) => t.textContent),
      text: card.textContent.replace(/\\s+/g, ' ').trim().slice(0, 600),
      note: card.querySelector('.card-note')?.textContent || '',
    };
  },
  async clickCard(title, label, uncheckKeys) {
    const card = this.cardByTitle(title);
    if (!card) return { ok: false, err: 'card missing' };
    if (uncheckKeys) {
      for (const input of card.querySelectorAll('input[data-key]')) {
        if (uncheckKeys.includes(input.dataset.key)) input.checked = false;
      }
    }
    const btn = this.btnIn(card, label);
    if (!btn) return { ok: false, err: 'btn missing' };
    const prevMsg = document.getElementById('message')?.textContent || '';
    btn.click();
    for (let i = 0; i < 150; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const stillCard = this.cardByTitle(title);
      const nowBtn = stillCard ? this.btnIn(stillCard, label) : null;
      const msg = document.getElementById('message')?.textContent || '';
      if (msg !== prevMsg && (!stillCard || (nowBtn && !nowBtn.disabled))) break;
    }
    await new Promise((r) => setTimeout(r, 250));
    return {
      ok: true,
      message: document.getElementById('message')?.textContent || '',
      resultText: document.getElementById('result-text')?.textContent || '',
      log: document.getElementById('result-log')?.textContent || '',
    };
  },
};
true;
`;

async function run(win, report) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  await js(HELPERS);

  report.state1 = await js(`window.adminAPI.getState()`);
  await js(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (document.querySelectorAll('#submission-list .card').length >= 3 || Date.now() - start > 4000) resolve(true);
      else setTimeout(tick, 100);
    };
    tick();
  })`);

  report.title = await js(`document.querySelector('h1')?.textContent ?? null`);
  report.cards1 = await js(`[...document.querySelectorAll('#submission-list .card .card-title')].map((t) => t.textContent)`);
  report.cardZhang1 = await js(`window.__at.cardInfo('张三-dev-1.json')`);
  report.cardLi = await js(`window.__at.cardInfo('李四-dev-2.json')`);
  report.cardLegacy = await js(`window.__at.cardInfo('legacy-王小.json')`);

  // 点击“刷新 GitHub 提交”按钮
  report.refreshGithub = await js(`(async () => {
    const btn = document.getElementById('btn-refresh-github');
    btn.click();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const msg = document.getElementById('message')?.textContent || '';
      if (!btn.disabled && msg.includes('已从 Gitee 刷新提交列表')) break;
    }
    await new Promise((r) => setTimeout(r, 700));
    return { message: document.getElementById('message')?.textContent || '', log: document.getElementById('result-log')?.textContent || '' };
  })()`);

  // 张三提交：取消勾选 update:1:0，只同意 add 和 delete
  report.approvePartial = await js(`window.__at.clickCard('张三-dev-1.json', '同意选中项', ['update:1:0'])`);
  report.afterPartial = {
    local: readLocal(),
    shared: readWorkShared(),
    remoteShared: readRemoteShared(),
    remoteSharedGitee: readGiteeShared(),
    remoteSubmission: JSON.parse(git(REMOTE_DIR, ['show', 'main:submissions/张三-dev-1.json'])),
    log: git(WORK_DIR, ['log', '--oneline', '-2']),
  };
  report.cardZhang2 = await js(`window.__at.cardInfo('张三-dev-1.json')`);

  // 同意剩余 update:1:0
  report.approveRest = await js(`window.__at.clickCard('张三-dev-1.json', '同意选中项')`);
  report.afterRest = {
    local: readLocal(),
    shared: readWorkShared(),
    remoteShared: readRemoteShared(),
    remoteSharedGitee: readGiteeShared(),
    submissionGoneRemote: !remoteHasFile('submissions/张三-dev-1.json'),
    submissionGoneRemoteGitee: !giteeHasFile('submissions/张三-dev-1.json'),
    submissionGoneLocal: !fs.existsSync(path.join(WORK_DIR, 'submissions', '张三-dev-1.json')),
    log: git(WORK_DIR, ['log', '--oneline', '-3']),
  };
  report.cards2 = await js(`[...document.querySelectorAll('#submission-list .card .card-title')].map((t) => t.textContent)`);

  // 旧格式收件箱文件：同意全部
  report.approveLegacy = await js(`window.__at.clickCard('legacy-王小.json', '同意选中项')`);
  report.afterLegacy = {
    local: readLocal(),
    shared: readWorkShared(),
    remoteShared: readRemoteShared(),
    remoteSharedGitee: readGiteeShared(),
    legacyGone: !fs.existsSync(path.join(INBOX_DIR, 'legacy-王小.json')),
    log: git(WORK_DIR, ['log', '--oneline', '-2']),
  };
  report.cards3 = await js(`[...document.querySelectorAll('#submission-list .card .card-title')].map((t) => t.textContent)`);

  // 李四提交：忽略
  report.ignoreLi = await js(`window.__at.clickCard('李四-dev-2.json', '忽略选中项')`);
  report.afterIgnore = {
    local: readLocal(),
    shared: readWorkShared(),
    remoteShared: readRemoteShared(),
    remoteSharedGitee: readGiteeShared(),
    submissionGoneRemote: !remoteHasFile('submissions/李四-dev-2.json'),
    submissionGoneRemoteGitee: !giteeHasFile('submissions/李四-dev-2.json'),
    log: git(WORK_DIR, ['log', '--oneline', '-2']),
  };
  report.cards4 = await js(`[...document.querySelectorAll('#submission-list .card .card-title')].map((t) => t.textContent)`);
  report.emptyText = await js(`document.querySelector('#submission-list .empty')?.textContent ?? null`);
  report.consoleLogs = CONSOLE_LOGS;
}

async function main() {
  setupFixtures();
  const windows = [];
  app.on('browser-window-created', (_event, win) => {
    windows.push(win);
    win.webContents.on('console-message', (...args) => {
      const first = args[0];
      if (first && typeof first === 'object' && 'message' in first) CONSOLE_LOGS.push({ level: first.level, message: first.message });
      else CONSOLE_LOGS.push({ level: args[1], message: args[2] });
    });
  });

  await app.whenReady();
  const start = Date.now();
  while (!windows[0] && Date.now() - start < 5000) await sleep(100);
  const win = windows[0];
  if (!win) throw new Error('admin window did not open');
  if (win.webContents.isLoading()) await new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
  await sleep(600);

  const report = {};
  await run(win, report);
  await sleep(200);

  const byId = (arr, id) => arr.find((x) => Number(x.id) === id);
  const partialSub = report.afterPartial?.remoteSubmission;
  const loc = report.afterLegacy?.local || [];
  const legacyNew = loc.find((m) => m.name === '旧格式新标记');
  const ok =
    report.title === '哈尔滨美食地图 · 管理端' &&
    report.state1.repoRoot === WORK_DIR &&
    report.state1.localCount === 3 && report.state1.sharedCount === 3 &&
    report.state1.submissions.length === 3 &&
    report.cards1.length === 3 &&
    report.cardZhang1 && JSON.stringify(report.cardZhang1.keys.map((k) => k.key).sort()) === JSON.stringify(['add:1', 'delete:2:2', 'update:1:0'].sort()) &&
    report.cardZhang1.badges.includes('老张烧烤(改)') &&
    report.cardZhang1.note.includes('提交人：张三') &&
    report.cardLi && report.cardLi.badges.includes('待忽略标记') &&
    report.cardLegacy && report.cardLegacy.note.includes('旧格式提交') &&
    report.refreshGithub && report.refreshGithub.message.includes('已从 Gitee 刷新提交列表') &&
    report.approvePartial.ok === true &&
    report.approvePartial.message.includes('已同意 2 项') &&
    report.approvePartial.message.includes('还剩 1 项待处理') &&
    report.approvePartial.log.includes('[git push Gitee] ok') &&
    report.approvePartial.log.includes('[git push GitHub] ok') &&
    JSON.stringify(report.afterPartial.remoteSharedGitee) === JSON.stringify(report.afterPartial.shared) &&
    report.afterPartial.shared.length === 3 &&
    byId(report.afterPartial.shared, 1)?.name === '老张烧烤' &&
    byId(report.afterPartial.shared, 1)?.note === '原备注' &&
    !byId(report.afterPartial.shared, 2) &&
    byId(report.afterPartial.shared, 4)?.name === '张三新店' &&
    byId(report.afterPartial.shared, 4)?.city === '哈尔滨市' &&
    byId(report.afterPartial.shared, 4)?.adcode === '230100' &&
    byId(report.afterPartial.local, 4)?.name === '张三新店' &&
    JSON.stringify(report.afterPartial.local) === JSON.stringify(report.afterPartial.shared) &&
    report.afterPartial.remoteShared.length === 3 &&
    byId(report.afterPartial.remoteShared, 4)?.name === '张三新店' &&
    partialSub && partialSub.items.length === 1 && partialSub.items[0].action === 'update' && partialSub.items[0].id === 1 &&
    /review: 同意 张三 的提交/.test(report.afterPartial.log) &&
    report.cardZhang2 && JSON.stringify(report.cardZhang2.keys.map((k) => k.key)) === JSON.stringify(['update:1:0']) &&
    report.approveRest.ok === true && report.approveRest.message.includes('已同意 1 项') &&
    report.approveRest.message.includes('已全部处理') &&
    report.approveRest.log.includes('[git push Gitee] ok') &&
    report.approveRest.log.includes('[git push GitHub] ok') &&
    report.afterRest.shared.length === 3 &&
    byId(report.afterRest.shared, 1)?.name === '老张烧烤(改)' &&
    byId(report.afterRest.shared, 1)?.note === '新备注' &&
    byId(report.afterRest.shared, 1)?.lng === 126.6801 &&
    JSON.stringify(report.afterRest.local) === JSON.stringify(report.afterRest.shared) &&
    report.afterRest.submissionGoneRemote === true && report.afterRest.submissionGoneLocal === true &&
    report.afterRest.submissionGoneRemoteGitee === true &&
    JSON.stringify(report.afterRest.remoteShared) === JSON.stringify(report.afterRest.shared) &&
    JSON.stringify(report.afterRest.remoteSharedGitee) === JSON.stringify(report.afterRest.shared) &&
    report.cards2.includes('legacy-王小.json') && report.cards2.includes('李四-dev-2.json') && !report.cards2.includes('张三-dev-1.json') &&
    report.approveLegacy.ok === true && report.approveLegacy.message.includes('已同意 2 项') &&
    report.afterLegacy.legacyGone === true &&
    report.afterLegacy.shared.length === 4 &&
    byId(report.afterLegacy.shared, 1)?.note === '旧格式备注' &&
    legacyNew && legacyNew.id === 5 && legacyNew.author === '王小' &&
    legacyNew.city === '哈尔滨市' && legacyNew.adcode === '230100' &&
    typeof legacyNew.lng === 'number' && typeof legacyNew.lat === 'number' &&
    typeof legacyNew.area === 'string' && legacyNew.area.length > 0 && !('x' in legacyNew) &&
    JSON.stringify(report.afterLegacy.local) === JSON.stringify(report.afterLegacy.shared) &&
    JSON.stringify(report.afterLegacy.remoteShared) === JSON.stringify(report.afterLegacy.shared) &&
    JSON.stringify(report.afterLegacy.remoteSharedGitee) === JSON.stringify(report.afterLegacy.shared) &&
    report.afterLegacy.log.includes('review: 同意 legacy-王小') &&
    report.cards3.includes('李四-dev-2.json') === true && report.cards3.includes('legacy-王小.json') === false &&
    report.ignoreLi.ok === true && report.ignoreLi.message.includes('已忽略 1 项') &&
    report.ignoreLi.log.includes('[git push Gitee] ok') &&
    report.ignoreLi.log.includes('[git push GitHub] ok') &&
    report.afterIgnore.submissionGoneRemote === true &&
    report.afterIgnore.submissionGoneRemoteGitee === true &&
    report.afterIgnore.shared.length === 4 &&
    JSON.stringify(report.afterIgnore.remoteShared) === JSON.stringify(report.afterLegacy.shared) &&
    JSON.stringify(report.afterIgnore.remoteSharedGitee) === JSON.stringify(report.afterLegacy.shared) &&
    report.afterIgnore.log.includes('review: 忽略 李四') &&
    report.cards4.length === 0 && report.emptyText && report.emptyText.includes('暂无待审建议') &&
    CONSOLE_LOGS.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

setTimeout(() => finish(1, { error: 'global timeout', consoleLogs: CONSOLE_LOGS }), 60000);

main().catch((err) => finish(1, { error: String((err && err.stack) || err), consoleLogs: CONSOLE_LOGS }));

require('../main.js');
