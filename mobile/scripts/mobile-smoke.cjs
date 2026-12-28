const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const MOBILE_DIR = path.join(__dirname, '..');
const WWW_INDEX = path.join(MOBILE_DIR, 'www', 'index.html');
const SEED_FILE = path.join(MOBILE_DIR, 'www', 'assets', 'seed-markers.json');
const REMOTE_FILE = path.join(os.tmpdir(), `harbin-mobile-remote-${process.pid}.json`);
process.env.HARBIN_SMOKE_SEED = SEED_FILE;
process.env.HARBIN_SMOKE_REMOTE_FILE = REMOTE_FILE;

const logs = [];
let finished = false;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finish(code, report) {
  if (finished) return;
  finished = true;
  try { fs.rmSync(REMOTE_FILE, { force: true }); } catch {}
  if (process.env.HARBIN_REPORT_FILE) {
    try { fs.writeFileSync(process.env.HARBIN_REPORT_FILE, JSON.stringify(report, null, 2), 'utf8'); } catch {}
  }
  console.log('MOBILE_SMOKE_REPORT ' + JSON.stringify(report));
  app.exit(code);
}

const HELPERS_JS = `
window.__t = {
  btnIn(scope, label) {
    return [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === label) || null;
  },
  sheetBtn(label) {
    return this.btnIn(document.getElementById('sheet'), label);
  },
  sheetVisible() {
    return !document.getElementById('sheet-overlay').hidden;
  },
  sheetTitle() {
    return document.querySelector('#sheet .sheet-title')?.textContent ?? null;
  },
  sheetText() {
    return document.getElementById('sheet').textContent.replace(/\\s+/g, ' ').trim();
  },
  pins() {
    return document.querySelectorAll('.leaflet-marker-icon.pin-icon').length;
  },
  clickMap(clientX, clientY) {
    const mapEl = document.getElementById('map');
    const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0 };
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
  },
  clickPin(index) {
    const pins = [...document.querySelectorAll('.leaflet-marker-icon.pin-icon')];
    const el = index < 0 ? pins[pins.length + index] : pins[index];
    if (!el) return false;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    return true;
  },
  stored() {
    return JSON.parse(window.HarbinBridge.listMarkers());
  },
  pendingMap() {
    return JSON.parse(localStorage.getItem('harbin-food-map-pending-changes') || '{}');
  },
  hint() {
    const el = document.getElementById('status-hint');
    return el && !el.hidden ? { text: el.textContent, error: el.className.includes('error') } : null;
  },
  pendingBadge() {
    return document.getElementById('pending-btn').textContent.trim();
  },
  decodeB64(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  },
  githubSnapshot() {
    const files = [];
    for (const [p, f] of window.__smokeGitee.files.entries()) {
      let payload = null;
      try { payload = JSON.parse(this.decodeB64(f.content)); } catch (e) { payload = null; }
      files.push({ path: p, sha: f.sha, hadSha: f.hadSha, message: f.message, payload });
    }
    return { files, calls: window.__smokeGitee.calls.slice(), failNext: window.__smokeGitee.failNext };
  },
  async fillAndSubmit(values) {
    const form = document.querySelector('#sheet form');
    if (!form) return { ok: false, err: 'no form' };
    const prefilled = {
      name: form.querySelector('[name="name"]').value,
      category: form.querySelector('input[name="category"]:checked')?.value ?? null,
      area: form.querySelector('[name="area"]').value,
      author: form.querySelector('[name="author"]').value,
      note: form.querySelector('[name="note"]').value,
    };
    if (values.name !== undefined) form.querySelector('[name="name"]').value = values.name;
    if (values.author !== undefined) form.querySelector('[name="author"]').value = values.author;
    if (values.note !== undefined) form.querySelector('[name="note"]').value = values.note;
    if (values.area !== undefined) {
      const sel = form.querySelector('[name="area"]');
      sel.value = values.area;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (values.category !== undefined) {
      const radio = form.querySelector('input[name="category"][value="' + values.category + '"]');
      if (radio) radio.click();
    }
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 350));
    return { ok: true, prefilled };
  },
  async waitSubmitDone() {
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const btn = document.getElementById('submit-github-btn');
      if (!btn || !btn.disabled) return true;
    }
    return false;
  },
  async syncClick() {
    const btn = document.getElementById('sync-btn');
    if (!btn) return { ok: false, err: 'no sync button' };
    btn.click();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 80));
      if (!btn.disabled) break;
    }
    const stored = this.stored();
    return {
      ok: true,
      hint: this.hint(),
      buttonText: btn.textContent,
      buttonDisabled: btn.disabled,
      pins: this.pins(),
      storedCount: stored.length,
      rows: stored.map((m) => ({ id: m.id, name: m.name, category: m.category, city: m.city, adcode: m.adcode, area: m.area, author: m.author, note: m.note, localOnly: m.localOnly === true, lng: m.lng, lat: m.lat })),
      baseCount: JSON.parse(localStorage.getItem('harbin-food-map-sync-base') || '[]').length,
      pendingKeys: Object.keys(this.pendingMap()),
      pendingBadge: this.pendingBadge(),
    };
  },
};
true;
`;

let seedMarkers = [];
let seedCount = 0;
let maxSeedId = 0;

const rowById = (sync, id) => (sync?.rows || []).find((row) => Number(row.id) === id);

async function run(win) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const report = {};
  await js(HELPERS_JS);

  for (let i = 0; i < 50; i++) {
    const ready = await js(`document.getElementById('map').classList.contains('leaflet-container') && !!document.querySelector('.leaflet-image-layer') && !!window.__t.hint()`);
    if (ready === true) break;
    await sleep(100);
  }
  report.init = await js(`({
    offline: document.getElementById('map').classList.contains('leaflet-container') && !document.querySelector('.amap-container'),
    hint: window.__t.hint(),
    pins: window.__t.pins(),
    modeBadge: document.getElementById('mode-badge')?.textContent ?? null,
    pendingHidden: document.getElementById('pending-btn')?.hidden ?? null,
  })`);

  report.panel = await js(`(async () => {
    const toggle = document.getElementById('panel-toggle');
    toggle.click();
    await new Promise((r) => setTimeout(r, 100));
    const collapsedAfterClick = document.getElementById('panel').classList.contains('collapsed');
    const textCollapsed = document.getElementById('panel-toggle-text').textContent;
    toggle.click();
    await new Promise((r) => setTimeout(r, 100));
    const expandedAfterClick = !document.getElementById('panel').classList.contains('collapsed');
    return { collapsedAfterClick, textCollapsed, expandedAfterClick, textExpanded: document.getElementById('panel-toggle-text').textContent };
  })()`);

  report.cityUi = await js(`(async () => {
    const cityName = document.getElementById('city-name')?.textContent ?? null;
    document.getElementById('city-btn').click();
    await new Promise((r) => setTimeout(r, 220));
    const title = window.__t.sheetTitle();
    const text = window.__t.sheetText();
    const chips = [...document.querySelectorAll('#sheet .city-chip')];
    const hasHarbinChip = chips.some((b) => b.textContent === '哈尔滨市');
    const hasBeijingChip = chips.some((b) => b.textContent === '北京市');
    const locateBtn = [...document.querySelectorAll('#sheet button')].find((b) => b.textContent.includes('自动定位')) || null;
    const searchBtn = window.__t.sheetBtn('搜索');
    const beijing = chips.find((b) => b.textContent === '北京市');
    if (beijing) beijing.click();
    await new Promise((r) => setTimeout(r, 150));
    const offlineError = document.querySelector('#sheet .form-error')?.textContent || null;
    const cityNameAfter = document.getElementById('city-name')?.textContent ?? null;
    window.__t.sheetBtn('收起').click();
    await new Promise((r) => setTimeout(r, 150));
    return {
      cityName, title, text, hasHarbinChip, hasBeijingChip,
      locateDisabled: locateBtn ? locateBtn.disabled : null,
      searchDisabled: searchBtn ? searchBtn.disabled : null,
      offlineError, cityNameAfter, sheetVisibleAfter: window.__t.sheetVisible(),
    };
  })()`);

  report.viewerMapClick = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 250));
    return { sheetVisible: window.__t.sheetVisible(), pins: window.__t.pins(), hint: window.__t.hint() };
  })()`);

  report.switchContributor = await js(`(async () => {
    document.getElementById('mode-contributor').click();
    await new Promise((r) => setTimeout(r, 200));
    const confirmTitle = window.__t.sheetTitle();
    const confirmBtn = window.__t.sheetBtn('切换为添加者');
    if (!confirmBtn) return { ok: false, err: 'no confirm btn', sheet: window.__t.sheetText() };
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    return { ok: true, confirmTitle, badge: document.getElementById('mode-badge').textContent, hint: window.__t.hint(), pendingHidden: document.getElementById('pending-btn').hidden };
  })()`);

  report.sheetClose = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const title = window.__t.sheetTitle();
    const closeBtn = window.__t.sheetBtn('收起');
    const closeExists = !!closeBtn;
    if (closeBtn) closeBtn.click();
    await new Promise((r) => setTimeout(r, 150));
    const closedByBtn = !window.__t.sheetVisible();
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const openBeforeOverlay = window.__t.sheetVisible();
    const ov = document.getElementById('sheet-overlay');
    ov.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 150));
    const closedByOverlay = !window.__t.sheetVisible();
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const openBeforeBack = window.__t.sheetVisible();
    const backHandled = window.__handleBack();
    await new Promise((r) => setTimeout(r, 150));
    const closedByBack = !window.__t.sheetVisible();
    const backHandledWhenClosed = window.__handleBack();
    return { title, closeExists, closedByBtn, openBeforeOverlay, closedByOverlay, openBeforeBack, backHandled, closedByBack, backHandledWhenClosed, sheetVisibleAfter: window.__t.sheetVisible() };
  })()`);

  // 新增草稿
  report.addDraft = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const title = window.__t.sheetTitle();
    const form = document.querySelector('#sheet form');
    if (!form) return { ok: false, err: 'add form not opened' };
    const guessedArea = form.querySelector('[name="area"]').value;
    await window.__t.fillAndSubmit({ name: '手机测试标记', category: 'fun', area: '道外区', author: '手机用户', note: '来自安卓页面' });
    const stored = window.__t.stored();
    const last = stored[stored.length - 1];
    return { ok: true, title, guessedArea, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: stored.length, last, hint: window.__t.hint(), pendingBadge: window.__t.pendingBadge() };
  })()`);

  // 草稿详情 + 编辑
  report.editDraft = await js(`(async () => {
    window.__t.clickPin(-1);
    await new Promise((r) => setTimeout(r, 250));
    const info = {
      title: window.__t.sheetTitle(),
      name: document.querySelector('#sheet .info-title')?.textContent ?? null,
      text: window.__t.sheetText(),
      hasEdit: !!window.__t.sheetBtn('编辑'),
      hasDelete: !!window.__t.sheetBtn('删除'),
    };
    window.__t.sheetBtn('编辑').click();
    await new Promise((r) => setTimeout(r, 250));
    const editTitle = window.__t.sheetTitle();
    const res = await window.__t.fillAndSubmit({ name: '手机测试标记(改)', category: 'food', area: '香坊区', author: '手机用户2', note: '已改备注' });
    const stored = window.__t.stored();
    const last = stored[stored.length - 1];
    return { info, editTitle, prefilled: res.prefilled, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: stored.length, last, hint: window.__t.hint(), pendingBadge: window.__t.pendingBadge() };
  })()`);

  // 删除草稿
  report.deleteDraft = await js(`(async () => {
    window.__t.clickPin(-1);
    await new Promise((r) => setTimeout(r, 250));
    window.__t.sheetBtn('删除').click();
    await new Promise((r) => setTimeout(r, 250));
    const confirmTitle = window.__t.sheetTitle();
    const confirmText = window.__t.sheetText();
    window.__t.sheetBtn('删除').click();
    await new Promise((r) => setTimeout(r, 300));
    return { confirmTitle, confirmText, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: window.__t.stored().length, hint: window.__t.hint(), pendingBadge: window.__t.pendingBadge() };
  })()`);

  // 删除建议（提交 + 撤回）
  report.deleteSuggestion = await js(`(async () => {
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const info = {
      name: document.querySelector('#sheet .info-title')?.textContent ?? null,
      buttons: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()),
    };
    window.__t.sheetBtn('建议删除').click();
    await new Promise((r) => setTimeout(r, 200));
    const confirmTitle = window.__t.sheetTitle();
    window.__t.sheetBtn('提交删除建议').click();
    await new Promise((r) => setTimeout(r, 250));
    const pendingAfterAdd = window.__t.pendingMap();
    const pendingBadgeAfterAdd = window.__t.pendingBadge();
    const hintAfterAdd = window.__t.hint();
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const infoAfterAdd = { text: window.__t.sheetText(), buttons: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) };
    window.__t.sheetBtn('撤回删除建议').click();
    await new Promise((r) => setTimeout(r, 250));
    return {
      info, confirmTitle, pendingAfterAdd, pendingBadgeAfterAdd, hintAfterAdd, infoAfterAdd,
      pendingAfterWithdraw: window.__t.pendingMap(),
      pendingBadgeAfterWithdraw: window.__t.pendingBadge(),
      sheetVisibleAfter: window.__t.sheetVisible(),
      hintAfterWithdraw: window.__t.hint(),
    };
  })()`);

  // 修改建议
  report.suggestion = await js(`(async () => {
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const info = {
      name: document.querySelector('#sheet .info-title')?.textContent ?? null,
      text: window.__t.sheetText(),
      hasEdit: !!window.__t.sheetBtn('编辑'),
      hasDelete: !!window.__t.sheetBtn('删除'),
      hasSuggest: !!window.__t.sheetBtn('提交修改建议'),
      hasDeleteSuggest: !!window.__t.sheetBtn('建议删除'),
    };
    window.__t.sheetBtn('提交修改建议').click();
    await new Promise((r) => setTimeout(r, 250));
    const form = document.querySelector('#sheet form');
    const preName = form.querySelector('[name="name"]').value;
    const preArea = form.querySelector('[name="area"]').value;
    const seedFirst = window.__t.stored()[0];
    const newName = seedFirst.name + '(建议)';
    const area = preArea || '道里区';
    await window.__t.fillAndSubmit({ name: newName, area, author: '手机用户2' });
    const stored = window.__t.stored();
    const pending = window.__t.pendingMap();
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const infoAfter = { text: window.__t.sheetText(), buttons: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) };
    window.__t.sheetBtn('收起').click();
    await new Promise((r) => setTimeout(r, 150));
    return { info, preName, newName, area, pendingKey1: pending['1'] || null, localId1Name: stored[0].name, infoAfter, hint: window.__t.hint(), pendingBadge: window.__t.pendingBadge(), sheetVisibleAfter: window.__t.sheetVisible() };
  })()`);

  // 待提交列表 + 提交到 Gitee（首次）
  report.pendingSheet = await js(`(async () => {
    window.__smokeGitee.files.clear();
    window.__smokeGitee.calls.length = 0;
    window.__smokeGitee.failNext = false;
    localStorage.removeItem('harbin-food-map-last-submission');
    document.getElementById('pending-btn').click();
    await new Promise((r) => setTimeout(r, 250));
    const title = window.__t.sheetTitle();
    const text = window.__t.sheetText();
    const hasGithubBtn = !!window.__t.sheetBtn('提交到 Gitee');
    const hasExportBtn = !!window.__t.sheetBtn('导出文件（备用）');
    window.__t.sheetBtn('提交到 Gitee').click();
    await window.__t.waitSubmitDone();
    await new Promise((r) => setTimeout(r, 250));
    return {
      title, itemHasUpdate: text.includes('修改'), hasGithubBtn, hasExportBtn,
      sheetVisibleAfter: window.__t.sheetVisible(),
      hint: window.__t.hint(),
      github: window.__t.githubSnapshot(),
      lastSubmission: JSON.parse(localStorage.getItem('harbin-food-map-last-submission') || 'null'),
      pendingBadge: window.__t.pendingBadge(),
    };
  })()`);

  // 修改建议并重新提交（覆盖同一文件）
  report.resubmit = await js(`(async () => {
    const newName = window.__t.pendingMap()['1'].name;
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    window.__t.sheetBtn('编辑建议').click();
    await new Promise((r) => setTimeout(r, 250));
    await window.__t.fillAndSubmit({ name: newName + '2' });
    document.getElementById('pending-btn').click();
    await new Promise((r) => setTimeout(r, 250));
    window.__t.sheetBtn('提交到 Gitee').click();
    await window.__t.waitSubmitDone();
    await new Promise((r) => setTimeout(r, 250));
    return { name2: newName + '2', sheetVisibleAfter: window.__t.sheetVisible(), hint: window.__t.hint(), github: window.__t.githubSnapshot(), pendingMap: window.__t.pendingMap() };
  })()`);

  // 再次修改不提交，检查待提交状态提示；再提交覆盖
  report.modifiedStatus = await js(`(async () => {
    const name3 = window.__t.pendingMap()['1'].name + '3';
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    window.__t.sheetBtn('编辑建议').click();
    await new Promise((r) => setTimeout(r, 250));
    await window.__t.fillAndSubmit({ name: name3 });
    document.getElementById('pending-btn').click();
    await new Promise((r) => setTimeout(r, 250));
    const statusText = document.querySelector('#sheet .pending-status')?.textContent || '';
    window.__t.sheetBtn('提交到 Gitee').click();
    await window.__t.waitSubmitDone();
    await new Promise((r) => setTimeout(r, 250));
    return { name3, statusText, hint: window.__t.hint(), github: window.__t.githubSnapshot() };
  })()`);

  // 提交失败 + 导出文件兜底
  report.failureFallback = await js(`(async () => {
    window.__smokeGitee.failNext = true;
    document.getElementById('pending-btn').click();
    await new Promise((r) => setTimeout(r, 250));
    window.__t.sheetBtn('提交到 Gitee').click();
    await window.__t.waitSubmitDone();
    await new Promise((r) => setTimeout(r, 250));
    const failHint = window.__t.hint();
    const sheetStillOpen = window.__t.sheetVisible();
    const exportBtn = document.getElementById('export-fallback-btn');
    const exportEnabled = exportBtn && !exportBtn.disabled;
    if (exportBtn) exportBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    const exp = window.__smokeExport || null;
    let parsed = null;
    if (exp) { try { parsed = JSON.parse(exp.json); } catch (e) { parsed = null; } }
    return {
      failHint, sheetStillOpen, exportEnabled,
      exportInfo: {
        hasExport: !!exp,
        name: exp?.name ?? null,
        format: parsed?.format ?? null,
        version: parsed?.version ?? null,
        itemCount: parsed?.items?.length ?? -1,
        item0: parsed?.items?.[0] ?? null,
        markersHaveId1Name: parsed?.markers?.[0]?.name ?? null,
        hasLocalOnlyField: parsed ? parsed.markers.some((m) => Object.prototype.hasOwnProperty.call(m, 'localOnly')) : null,
        hint: window.__t.hint(),
        sheetVisibleAfter: window.__t.sheetVisible(),
      },
    };
  })()`);

  // 同步 0：建立基线（远程还是初始 seed，pending 建议不匹配远程则保留）
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(seedMarkers), 'utf8');
  report.sync0 = await js(`window.__t.syncClick()`);

  // 添加草稿用于同步测试
  report.addDraft2 = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    await window.__t.fillAndSubmit({ name: '本地草稿待审', category: 'fun', author: '手机用户2', note: '等待审核', area: '南岗区' });
    const stored = window.__t.stored();
    return { ok: true, storedCount: stored.length, last: stored[stored.length - 1], pendingBadge: window.__t.pendingBadge() };
  })()`);

  const edit1 = report.resubmit.pendingMap['1'];
  const finalName3 = report.modifiedStatus.name3;
  const draft2 = report.addDraft2.last;
  const cleanedDraft2 = { ...draft2 };
  delete cleanedDraft2.localOnly;
  const remote2 = seedMarkers.map((m) => {
    if (Number(m.id) !== 1) return { ...m };
    return {
      ...m,
      name: finalName3,
      category: edit1.category || m.category,
      area: edit1.area || m.area,
      author: edit1.author !== undefined ? edit1.author : m.author,
      note: edit1.note !== undefined ? edit1.note : m.note,
    };
  }).concat([cleanedDraft2]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote2), 'utf8');
  report.sync1 = await js(`window.__t.syncClick()`);

  // 再新增草稿用于编号冲突测试
  report.addDraft3 = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    await window.__t.fillAndSubmit({ name: '本地待提交', category: 'fun', author: '手机用户2', note: '本地新增', area: '道里区' });
    const stored = window.__t.stored();
    return { ok: true, storedCount: stored.length, last: stored[stored.length - 1], pendingBadge: window.__t.pendingBadge() };
  })()`);

  const remote3 = remote2
    .filter((m) => Number(m.id) !== 3)
    .map((m) => (Number(m.id) === 1 ? { ...m, name: seedMarkers[0].name + '(终版)' } : { ...m }))
    .concat([{ id: maxSeedId + 2, name: '远程新标记', note: '远程新增', category: 'food', author: '管理员', area: '南岗区', lng: 126.7, lat: 45.74, createdAt: '2026-12-28T10:00:00.000Z' }]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote3), 'utf8');
  report.sync2 = await js(`window.__t.syncClick()`);

  // 删除建议：对 id=2 提交删除建议
  report.deleteSuggestion2 = await js(`(async () => {
    window.__t.clickPin(1);
    await new Promise((r) => setTimeout(r, 250));
    const name = document.querySelector('#sheet .info-title')?.textContent ?? null;
    const delBtn = window.__t.sheetBtn('建议删除');
    if (!delBtn) return { ok: false, err: 'no delete suggest btn', name, text: window.__t.sheetText() };
    delBtn.click();
    await new Promise((r) => setTimeout(r, 200));
    window.__t.sheetBtn('提交删除建议').click();
    await new Promise((r) => setTimeout(r, 250));
    return { ok: true, name, pendingMap: window.__t.pendingMap(), pendingBadge: window.__t.pendingBadge(), hint: window.__t.hint() };
  })()`);

  const remote4 = remote3.filter((m) => Number(m.id) !== 2);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote4), 'utf8');
  report.sync3 = await js(`window.__t.syncClick()`);

  fs.writeFileSync(REMOTE_FILE, '!ERROR 同步失败：网络断开', 'utf8');
  report.sync4 = await js(`window.__t.syncClick()`);

  // 同步跨城市数据：北京标记应被同步保存但不在哈尔滨地图显示
  const remote5 = remote4.concat([
    { id: maxSeedId + 9, name: '北京测试标记', note: '跨城市', category: 'food', author: '测试', city: '北京市', adcode: '110000', area: '东城区', lng: 116.416, lat: 39.928, createdAt: '2026-12-28T12:00:00.000Z' },
  ]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote5), 'utf8');
  report.sync5 = await js(`window.__t.syncClick()`);

  report.backToViewer = await js(`(async () => {
    document.getElementById('mode-viewer').click();
    await new Promise((r) => setTimeout(r, 250));
    const badge = document.getElementById('mode-badge').textContent;
    const pendingHidden = document.getElementById('pending-btn').hidden;
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const viewerInfo = { text: window.__t.sheetText(), buttons: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) };
    window.__t.sheetBtn('关闭').click();
    await new Promise((r) => setTimeout(r, 150));
    const before = window.__t.pins();
    window.__t.clickMap(330, 680);
    await new Promise((r) => setTimeout(r, 250));
    return { badge, pendingHidden, viewerInfo, sheetVisible: window.__t.sheetVisible(), pinsSame: window.__t.pins() === before, hint: window.__t.hint() };
  })()`);

  report.logs = logs;

  const seedFirst = seedMarkers[0];
  const ps = report.pendingSheet;
  const submitFile1 = ps?.github?.files?.[0];
  const submitPayload1 = submitFile1?.payload;
  const rs = report.resubmit;
  const submitFile2 = rs?.github?.files?.[0];
  const ms = report.modifiedStatus;
  const submitFile3 = ms?.github?.files?.[0];
  const dSug = report.deleteSuggestion;
  const sug = report.suggestion;
  const ff = report.failureFallback;
  const s1row1 = rowById(report.sync1, 1);
  const s2row10 = rowById(report.sync2, maxSeedId + 2);
  const s2row11 = rowById(report.sync2, maxSeedId + 3);

  const ok =
    report.init.offline === true &&
    report.init.hint && report.init.hint.text.includes('离线底图') &&
    report.init.pins === seedCount &&
    report.init.modeBadge === '使用者' && report.init.pendingHidden === true &&
    report.panel.collapsedAfterClick === true && report.panel.textCollapsed === '展开' &&
    report.panel.expandedAfterClick === true && report.panel.textExpanded === '收起' &&
    report.cityUi.cityName === '哈尔滨市' && report.cityUi.title === '切换城市' &&
    report.cityUi.hasHarbinChip === true && report.cityUi.hasBeijingChip === true &&
    report.cityUi.locateDisabled === true && report.cityUi.searchDisabled === true &&
    report.cityUi.offlineError && report.cityUi.offlineError.includes('离线底图仅支持哈尔滨市') &&
    report.cityUi.cityNameAfter === '哈尔滨市' && report.cityUi.sheetVisibleAfter === false &&
    report.viewerMapClick.sheetVisible === false && report.viewerMapClick.pins === seedCount &&
    report.viewerMapClick.hint && report.viewerMapClick.hint.text.includes('使用者模式') &&
    report.switchContributor.ok === true &&
    report.switchContributor.confirmTitle === '切换到添加者模式' &&
    report.switchContributor.badge === '添加者' && report.switchContributor.pendingHidden === false &&
    report.switchContributor.hint && report.switchContributor.hint.text.includes('已切换到添加者模式') &&
    report.sheetClose.title === '添加标记' && report.sheetClose.closeExists === true &&
    report.sheetClose.closedByBtn === true && report.sheetClose.closedByOverlay === true &&
    report.sheetClose.closedByBack === true && report.sheetClose.backHandledWhenClosed === true &&
    report.sheetClose.sheetVisibleAfter === false &&
    report.addDraft.ok === true && report.addDraft.title === '添加标记' &&
    report.addDraft.guessedArea && report.addDraft.guessedArea.length > 0 &&
    report.addDraft.sheetVisibleAfter === false &&
    report.addDraft.pins === seedCount + 1 && report.addDraft.storedCount === seedCount + 1 &&
    report.addDraft.last.name === '手机测试标记' && report.addDraft.last.category === 'fun' &&
    report.addDraft.last.area === '道外区' && report.addDraft.last.author === '手机用户' &&
    report.addDraft.last.city === '哈尔滨市' && report.addDraft.last.adcode === '230100' &&
    report.addDraft.last.note === '来自安卓页面' && report.addDraft.last.localOnly === true &&
    typeof report.addDraft.last.lng === 'number' && typeof report.addDraft.last.lat === 'number' &&
    report.addDraft.hint && report.addDraft.hint.text.includes('待提交') &&
    report.addDraft.pendingBadge === '待提交 (1)' &&
    report.editDraft.info.title === '标记详情' && report.editDraft.info.name === '手机测试标记' &&
    report.editDraft.info.hasEdit === true && report.editDraft.info.hasDelete === true &&
    report.editDraft.editTitle === '编辑草稿标记' &&
    report.editDraft.prefilled.name === '手机测试标记' && report.editDraft.prefilled.category === 'fun' &&
    report.editDraft.prefilled.area === '道外区' && report.editDraft.prefilled.author === '手机用户' &&
    report.editDraft.prefilled.note === '来自安卓页面' &&
    report.editDraft.last.name === '手机测试标记(改)' && report.editDraft.last.category === 'food' &&
    report.editDraft.last.area === '香坊区' && report.editDraft.last.author === '手机用户2' &&
    report.editDraft.last.note === '已改备注' && report.editDraft.last.localOnly === true &&
    report.editDraft.pins === seedCount + 1 &&
    report.deleteDraft.confirmTitle === '删除草稿' &&
    report.deleteDraft.confirmText.includes('手机测试标记(改)') &&
    report.deleteDraft.sheetVisibleAfter === false &&
    report.deleteDraft.pins === seedCount && report.deleteDraft.storedCount === seedCount &&
    report.deleteDraft.pendingBadge === '待提交 (0)' &&
    dSug.info.name === seedFirst.name &&
    !dSug.info.buttons.includes('编辑') && !dSug.info.buttons.includes('删除') &&
    dSug.info.buttons.includes('提交修改建议') && dSug.info.buttons.includes('建议删除') &&
    dSug.confirmTitle === '建议删除标记' &&
    dSug.pendingAfterAdd['1'] && dSug.pendingAfterAdd['1'].action === 'delete' &&
    dSug.pendingBadgeAfterAdd === '待提交 (1)' &&
    dSug.hintAfterAdd && dSug.hintAfterAdd.text.includes('删除建议') &&
    dSug.infoAfterAdd.text.includes('待同意删除') &&
    dSug.infoAfterAdd.buttons.includes('撤回删除建议') &&
    Object.keys(dSug.pendingAfterWithdraw).length === 0 &&
    dSug.pendingBadgeAfterWithdraw === '待提交 (0)' &&
    dSug.sheetVisibleAfter === false &&
    sug.info.name === seedFirst.name && sug.info.text.includes('已发布') &&
    sug.info.hasEdit === false && sug.info.hasDelete === false &&
    sug.info.hasSuggest === true && sug.info.hasDeleteSuggest === true &&
    sug.preName === seedFirst.name &&
    sug.pendingKey1 && sug.pendingKey1.action === 'update' && sug.pendingKey1.name === sug.newName &&
    sug.pendingKey1.author === '手机用户2' &&
    sug.localId1Name === seedFirst.name &&
    sug.infoAfter.text.includes('待同意修改') &&
    sug.infoAfter.buttons.includes('编辑建议') && sug.infoAfter.buttons.includes('撤回建议') &&
    sug.infoAfter.buttons.includes('建议删除') &&
    sug.hint && sug.hint.text.includes('修改建议已加入待提交') &&
    sug.pendingBadge === '待提交 (1)' && sug.sheetVisibleAfter === false &&
    ps.title === '待提交改动' && ps.itemHasUpdate === true &&
    ps.hasGithubBtn === true && ps.hasExportBtn === true && ps.sheetVisibleAfter === false &&
    ps.hint && ps.hint.text.includes('已提交到 Gitee') &&
    ps.github.calls.length === 1 && ps.github.calls[0].hadSha === false &&
    ps.github.files.length === 1 &&
    /^submissions\/手机用户2-dev-[0-9a-f]+\.json$/.test(submitFile1.path) &&
    submitPayload1 && submitPayload1.format === 'harbin-food-map-submission' &&
    submitPayload1.version === 2 && submitPayload1.author === '手机用户2' &&
    submitPayload1.items.length === 1 && submitPayload1.items[0].action === 'update' &&
    submitPayload1.items[0].id === 1 && submitPayload1.items[0].marker.name === sug.newName &&
    Array.isArray(submitPayload1.markers) &&
    submitPayload1.markers[0].name === sug.newName &&
    !Object.prototype.hasOwnProperty.call(submitPayload1.markers[0], 'localOnly') &&
    ps.lastSubmission && ps.lastSubmission.itemCount === 1 && ps.lastSubmission.provider === 'gitee' &&
    ps.pendingBadge === '待提交 (1)' &&
    rs.sheetVisibleAfter === false && rs.hint && rs.hint.text.includes('已提交到 Gitee') &&
    rs.github.calls.length === 2 && rs.github.calls[1].hadSha === true &&
    rs.github.files.length === 1 && submitFile2.path === submitFile1.path &&
    submitPayload2Name(submitFile2) === rs.name2 &&
    rs.pendingMap['1'].name === rs.name2 &&
    ms.statusText.includes('有新修改') &&
    ms.hint && ms.hint.text.includes('已提交到 Gitee') &&
    ms.github.calls.length === 3 && ms.github.calls[2].hadSha === true &&
    ms.github.files.length === 1 && submitPayload2Name(ms.github.files[0]) === ms.name3 &&
    ff.failHint && ff.failHint.error === true &&
    ff.failHint.text.includes('导出文件（备用）') &&
    ff.sheetStillOpen === true && ff.exportEnabled === true &&
    ff.exportInfo.hasExport === true &&
    /^提交-手机用户2-\d{8}-\d{4}\.json$/.test(ff.exportInfo.name || '') &&
    ff.exportInfo.format === 'harbin-food-map-submission' && ff.exportInfo.version === 2 &&
    ff.exportInfo.itemCount === 1 && ff.exportInfo.item0.action === 'update' &&
    ff.exportInfo.item0.marker.name === ms.name3 &&
    ff.exportInfo.markersHaveId1Name === ms.name3 &&
    ff.exportInfo.hasLocalOnlyField === false &&
    ff.exportInfo.hint && ff.exportInfo.hint.text === 'TEST_EXPORTED' &&
    ff.exportInfo.sheetVisibleAfter === false &&
    report.sync0.ok === true && report.sync0.baseCount === seedCount &&
    report.sync0.storedCount === seedCount &&
    report.sync0.hint && report.sync0.hint.text.includes('已是最新内容') &&
    report.sync0.pendingKeys.length === 1 &&
    report.addDraft2.ok === true && report.addDraft2.storedCount === seedCount + 1 &&
    report.addDraft2.last.id === maxSeedId + 1 && report.addDraft2.last.localOnly === true &&
    report.addDraft2.pendingBadge === '待提交 (2)' &&
    report.sync1.hint && report.sync1.hint.error === false &&
    report.sync1.hint.text.includes('更新 1') &&
    report.sync1.hint.text.includes('本地草稿通过审核 1') &&
    report.sync1.hint.text.includes('修改建议已通过 1') &&
    report.sync1.storedCount === seedCount + 1 && report.sync1.baseCount === seedCount + 1 &&
    s1row1 && s1row1.name === ms.name3 && s1row1.localOnly === false &&
    rowById(report.sync1, maxSeedId + 1)?.localOnly === false &&
    report.sync1.pendingKeys.length === 0 && report.sync1.pendingBadge === '待提交 (0)' &&
    report.sync1.pins === seedCount + 1 &&
    report.addDraft3.ok === true && report.addDraft3.last.id === maxSeedId + 2 &&
    report.addDraft3.last.localOnly === true && report.addDraft3.pendingBadge === '待提交 (1)' &&
    report.sync2.hint && report.sync2.hint.error === false &&
    report.sync2.hint.text.includes('新增 1') && report.sync2.hint.text.includes('更新 1') &&
    report.sync2.hint.text.includes('删除 1') &&
    report.sync2.hint.text.includes('保留本地未提交标记 1 个') &&
    report.sync2.storedCount === seedCount + 2 &&
    rowById(report.sync2, 1)?.name === seedFirst.name + '(终版)' &&
    !rowById(report.sync2, 3) &&
    s2row10 && s2row10.name === '本地待提交' && s2row10.localOnly === true &&
    s2row11 && s2row11.name === '远程新标记' && s2row11.localOnly === false &&
    report.sync2.pendingBadge === '待提交 (1)' &&
    report.deleteSuggestion2.ok === true &&
    report.deleteSuggestion2.name === seedMarkers[1].name &&
    report.deleteSuggestion2.pendingMap['2'] && report.deleteSuggestion2.pendingMap['2'].action === 'delete' &&
    report.deleteSuggestion2.pendingBadge === '待提交 (2)' &&
    report.sync3.hint && report.sync3.hint.error === false &&
    report.sync3.hint.text.includes('删除 1') &&
    report.sync3.hint.text.includes('删除建议已通过 1') &&
    report.sync3.hint.text.includes('保留本地未提交标记 1 个') &&
    !rowById(report.sync3, 2) &&
    report.sync3.pendingKeys.length === 0 && report.sync3.pendingBadge === '待提交 (1)' &&
    report.sync4.ok === true && report.sync4.hint && report.sync4.hint.error === true &&
    report.sync4.hint.text === '同步失败：网络断开' &&
    report.sync4.buttonDisabled === false && report.sync4.buttonText === '同步最新内容' &&
    report.sync5.ok === true && report.sync5.hint && report.sync5.hint.error === false &&
    report.sync5.hint.text.includes('新增 1') &&
    report.sync5.storedCount === report.sync4.storedCount + 1 &&
    report.sync5.pins === report.sync4.pins &&
    report.sync5.pendingBadge === '待提交 (1)' && report.sync5.pendingKeys.length === 0 &&
    (() => {
      const bj = rowById(report.sync5, maxSeedId + 9);
      return bj && bj.name === '北京测试标记' && bj.city === '北京市' && bj.adcode === '110000' && bj.area === '东城区';
    })() &&
    report.backToViewer.badge === '使用者' && report.backToViewer.pendingHidden === true &&
    report.backToViewer.viewerInfo.buttons.includes('关闭') &&
    !report.backToViewer.viewerInfo.buttons.includes('编辑') &&
    !report.backToViewer.viewerInfo.buttons.includes('删除') &&
    !report.backToViewer.viewerInfo.buttons.includes('提交修改建议') &&
    report.backToViewer.sheetVisible === false && report.backToViewer.pinsSame === true &&
    report.backToViewer.hint && report.backToViewer.hint.text.includes('使用者模式') &&
    logs.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

function submitPayload2Name(file) {
  try {
    return file?.payload?.items?.[0]?.marker?.name ?? null;
  } catch {
    return null;
  }
}

app.whenReady().then(async () => {
  try {
    seedMarkers = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    seedCount = seedMarkers.length;
    maxSeedId = seedMarkers.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
    const win = new BrowserWindow({
      width: 420,
      height: 860,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'smoke-preload.js'),
        contextIsolation: false,
        sandbox: false,
        nodeIntegration: false,
      },
    });
    win.webContents.on('console-message', (...args) => {
      const first = args[0];
      if (first && typeof first === 'object' && 'message' in first) {
        logs.push({ level: first.level, message: first.message });
      } else {
        logs.push({ level: args[1], message: args[2] });
      }
    });
    await win.loadFile(WWW_INDEX);
    await sleep(300);
    await win.webContents.executeJavaScript(`(() => { try { localStorage.clear(); } catch (e) {} return true; })()`, true);
    const reloaded = new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    win.webContents.reload();
    await reloaded;
    await sleep(500);
    await run(win);
  } catch (err) {
    finish(1, { error: String((err && err.stack) || err), logs });
  }
});

setTimeout(() => finish(1, { error: 'global timeout', logs }), 90000);
