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
  console.log('MOBILE_SMOKE_REPORT ' + JSON.stringify(report));
  app.exit(code);
}

const HELPERS_JS = `
window.__t = {
  btnIn(scope, label) {
    return [...scope.querySelectorAll('button')].find((b) => b.textContent.trim() === label) || null;
  },
  sheetBtn(label) {
    const sheet = document.getElementById('sheet');
    return this.btnIn(sheet, label);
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
  hint() {
    const el = document.getElementById('status-hint');
    return el && !el.hidden ? { text: el.textContent, error: el.className.includes('error') } : null;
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
      rows: stored.map((m) => ({ id: m.id, name: m.name, category: m.category, area: m.area, author: m.author, note: m.note, localOnly: m.localOnly === true, lng: m.lng, lat: m.lat })),
      baseCount: JSON.parse(localStorage.getItem('harbin-food-map-sync-base') || '[]').length,
      pendingEdits: JSON.parse(localStorage.getItem('harbin-food-map-pending-edits') || '{}'),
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

  // 1. 等待离线底图初始化（测试模式禁用了高德配置）
  for (let i = 0; i < 50; i++) {
    const ready = await js(`!!document.querySelector('#map .leaflet-container') && !!document.querySelector('.leaflet-image-layer') && !!window.__t.hint()`);
    if (ready === true) break;
    await sleep(100);
  }
  report.init = await js(`({
    offline: document.getElementById('map').classList.contains('leaflet-container') && !document.querySelector('.amap-container'),
    hint: window.__t.hint(),
    pins: window.__t.pins(),
    modeBadge: document.getElementById('mode-badge')?.textContent ?? null,
    exportHidden: document.getElementById('export-btn')?.hidden ?? null,
    panelCollapsed: document.getElementById('panel')?.classList.contains('collapsed') ?? null,
  })`);

  // 面板折叠/展开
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

  // 使用者模式：点地图不能添加
  report.viewerMapClick = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 250));
    return { sheetVisible: window.__t.sheetVisible(), pins: window.__t.pins(), hint: window.__t.hint() };
  })()`);

  // 切换到添加者模式（确认弹层）
  report.switchContributor = await js(`(async () => {
    document.getElementById('mode-contributor').click();
    await new Promise((r) => setTimeout(r, 200));
    const confirmTitle = window.__t.sheetTitle();
    const confirmBtn = window.__t.sheetBtn('切换为添加者');
    if (!confirmBtn) return { ok: false, err: 'no confirm btn', sheet: window.__t.sheetText() };
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 250));
    return { ok: true, confirmTitle, badge: document.getElementById('mode-badge').textContent, hint: window.__t.hint(), exportHidden: document.getElementById('export-btn').hidden };
  })()`);

  // 添加框关闭方式：收起按钮 / 点击遮罩 / 返回键处理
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

  // 添加草稿
  report.addDraft = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const title = window.__t.sheetTitle();
    const form = document.querySelector('#sheet form');
    if (!form) return { ok: false, err: 'add form not opened' };
    const guessedArea = form.querySelector('[name="area"]').value;
    const res = await window.__t.fillAndSubmit({ name: '手机测试标记', category: 'fun', area: '道外区', author: '手机用户', note: '来自安卓页面' });
    const stored = window.__t.stored();
    const last = stored[stored.length - 1];
    return {
      ok: true, title, guessedArea, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: stored.length, last,
      hint: window.__t.hint(),
    };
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
    return { info, editTitle, prefilled: res.prefilled, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: stored.length, last };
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
    const stored = window.__t.stored();
    return { confirmTitle, confirmText, sheetVisibleAfter: window.__t.sheetVisible(), pins: window.__t.pins(), storedCount: stored.length, hint: window.__t.hint() };
  })()`);

  // 已发布标记：只读 + 提交修改建议
  report.suggestion = await js(`(async () => {
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const info = {
      name: document.querySelector('#sheet .info-title')?.textContent ?? null,
      text: window.__t.sheetText(),
      hasEdit: !!window.__t.sheetBtn('编辑'),
      hasDelete: !!window.__t.sheetBtn('删除'),
      hasSuggest: !!window.__t.sheetBtn('提交修改建议'),
      pinnedTitle: window.__t.sheetTitle(),
    };
    window.__t.sheetBtn('提交修改建议').click();
    await new Promise((r) => setTimeout(r, 250));
    const form = document.querySelector('#sheet form');
    const preName = form.querySelector('[name="name"]').value;
    const preArea = form.querySelector('[name="area"]').value;
    const seedFirst = window.__t.stored()[0];
    const newName = seedFirst.name + '(建议)';
    const area = preArea || '道里区';
    const res = await window.__t.fillAndSubmit({ name: newName, area, author: '手机用户2' });
    const stored = window.__t.stored();
    const pending = JSON.parse(localStorage.getItem('harbin-food-map-pending-edits') || '{}');
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const infoAfter = { text: window.__t.sheetText(), btnText: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) };
    window.__t.sheetBtn('编辑修改建议').click();
    await new Promise((r) => setTimeout(r, 150));
    const suggestionEditPrefill = document.querySelector('#sheet [name="name"]')?.value ?? null;
    window.__t.sheetBtn('取消').click();
    await new Promise((r) => setTimeout(r, 150));
    return { info, preName, newName, area, pendingKeys: Object.keys(pending), pendingOne: pending['1'] || null, localId1Name: stored[0].name, infoAfter, suggestionEditPrefill, sheetVisibleAfter: window.__t.sheetVisible() };
  })()`);

  // 导出提交（合并修改建议）
  report.exportFlow = await js(`(async () => {
    document.getElementById('export-btn').click();
    await new Promise((r) => setTimeout(r, 250));
    const exp = window.__smokeExport || null;
    let parsed = null;
    if (exp) { try { parsed = JSON.parse(exp.json); } catch (e) { parsed = null; } }
    const anyLocalOnly = parsed ? parsed.some((m) => Object.prototype.hasOwnProperty.call(m, 'localOnly')) : null;
    return {
      hasExport: !!exp,
      name: exp?.name ?? null,
      count: parsed ? parsed.length : -1,
      first: parsed ? parsed[0] : null,
      anyLocalOnly,
      hint: window.__t.hint(),
    };
  })()`);

  // 同步 0：建立同步基线
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(seedMarkers), 'utf8');
  report.sync0 = await js(`window.__t.syncClick()`);

  // 再次添加草稿（用于测试草稿通过审核）
  report.addDraft2 = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const res = await window.__t.fillAndSubmit({ name: '本地草稿待审', category: 'fun', author: '手机用户2', note: '等待审核', area: '南岗区' });
    const stored = window.__t.stored();
    return { ok: true, storedCount: stored.length, last: stored[stored.length - 1] };
  })()`);

  const draft2 = report.addDraft2.last;
  const cleanedDraft2 = { ...draft2 };
  delete cleanedDraft2.localOnly;

  // 同步 1：远程包含建议后的 id1 + 已批准的草稿（同编号同内容）
  const remote2 = seedMarkers.map((m) => {
    if (Number(m.id) !== 1) return { ...m };
    const edit = report.suggestion.pendingOne || {};
    return { ...m, name: edit.name || m.name, category: edit.category || m.category, area: edit.area || m.area, author: edit.author !== undefined ? edit.author : m.author, note: edit.note !== undefined ? edit.note : m.note };
  }).concat([cleanedDraft2]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote2), 'utf8');
  report.sync1 = await js(`window.__t.syncClick()`);

  // 本地再新增草稿（用于编号冲突测试）
  report.addDraft3 = await js(`(async () => {
    window.__t.clickMap(350, 700);
    await new Promise((r) => setTimeout(r, 300));
    const res = await window.__t.fillAndSubmit({ name: '本地待提交', category: 'fun', author: '手机用户2', note: '本地新增', area: '道里区' });
    const stored = window.__t.stored();
    return { ok: true, storedCount: stored.length, last: stored[stored.length - 1] };
  })()`);

  // 同步 2：远程更新 id1、删除 id3、新增与本地草稿同编号的远程标记
  const remote3 = remote2
    .filter((m) => Number(m.id) !== 3)
    .map((m) => (Number(m.id) === 1 ? { ...m, name: seedMarkers[0].name + '(终版)' } : { ...m }))
    .concat([{ id: maxSeedId + 2, name: '远程新标记', note: '远程新增', category: 'food', author: '管理员', area: '南岗区', lng: 126.7, lat: 45.74, createdAt: '2026-12-28T10:00:00.000Z' }]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote3), 'utf8');
  report.sync2 = await js(`window.__t.syncClick()`);

  // 同步 3：网络错误
  fs.writeFileSync(REMOTE_FILE, '!ERROR 同步失败：网络断开', 'utf8');
  report.sync3 = await js(`window.__t.syncClick()`);

  // 切回使用者模式
  report.backToViewer = await js(`(async () => {
    document.getElementById('mode-viewer').click();
    await new Promise((r) => setTimeout(r, 250));
    const badge = document.getElementById('mode-badge').textContent;
    const exportHidden = document.getElementById('export-btn').hidden;
    window.__t.clickPin(0);
    await new Promise((r) => setTimeout(r, 250));
    const viewerInfo = { text: window.__t.sheetText(), buttons: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) };
    window.__t.sheetBtn('关闭').click();
    await new Promise((r) => setTimeout(r, 150));
    const before = window.__t.pins();
    window.__t.clickMap(330, 680);
    await new Promise((r) => setTimeout(r, 250));
    return { viewerInfo, badge, exportHidden, sheetVisible: window.__t.sheetVisible(), pinsSame: window.__t.pins() === before, hint: window.__t.hint() };
  })()`);

  report.logs = logs;

  const s1 = rowById(report.sync1, 1);
  const s10 = rowById(report.sync2, maxSeedId + 2);
  const s11 = rowById(report.sync2, maxSeedId + 3);
  const ok =
    report.init.offline === true &&
    report.init.hint && report.init.hint.text.includes('离线底图') &&
    report.init.pins === seedCount &&
    report.init.modeBadge === '使用者' && report.init.exportHidden === true &&
    report.panel.collapsedAfterClick === true && report.panel.textCollapsed === '展开' &&
    report.panel.expandedAfterClick === true && report.panel.textExpanded === '收起' &&
    report.viewerMapClick.sheetVisible === false && report.viewerMapClick.pins === seedCount &&
    report.viewerMapClick.hint && report.viewerMapClick.hint.text.includes('使用者模式') &&
    report.switchContributor.ok === true &&
    report.switchContributor.confirmTitle === '切换到添加者模式' &&
    report.switchContributor.badge === '添加者' && report.switchContributor.exportHidden === false &&
    report.switchContributor.hint && report.switchContributor.hint.text.includes('已切换到添加者模式') &&
    report.sheetClose.title === '添加标记' && report.sheetClose.closeExists === true &&
    report.sheetClose.closedByBtn === true &&
    report.sheetClose.openBeforeOverlay === true && report.sheetClose.closedByOverlay === true &&
    report.sheetClose.openBeforeBack === true && report.sheetClose.backHandled === true &&
    report.sheetClose.closedByBack === true &&
    report.sheetClose.backHandledWhenClosed === true &&
    report.sheetClose.sheetVisibleAfter === false &&
    report.addDraft.ok === true && report.addDraft.title === '添加标记' &&
    report.addDraft.guessedArea && report.addDraft.guessedArea.length > 0 &&
    report.addDraft.sheetVisibleAfter === false &&
    report.addDraft.pins === seedCount + 1 && report.addDraft.storedCount === seedCount + 1 &&
    report.addDraft.last.id === maxSeedId + 1 && report.addDraft.last.name === '手机测试标记' &&
    report.addDraft.last.category === 'fun' && report.addDraft.last.area === '道外区' &&
    report.addDraft.last.author === '手机用户' && report.addDraft.last.note === '来自安卓页面' &&
    report.addDraft.last.localOnly === true &&
    typeof report.addDraft.last.lng === 'number' && typeof report.addDraft.last.lat === 'number' &&
    !('x' in report.addDraft.last) && !('y' in report.addDraft.last) &&
    report.addDraft.hint && report.addDraft.hint.text.includes('草稿') &&
    report.editDraft.info.title === '标记详情' &&
    report.editDraft.info.name === '手机测试标记' &&
    report.editDraft.info.hasEdit === true && report.editDraft.info.hasDelete === true &&
    report.editDraft.editTitle === '编辑草稿标记' &&
    report.editDraft.prefilled.name === '手机测试标记' &&
    report.editDraft.prefilled.category === 'fun' &&
    report.editDraft.prefilled.area === '道外区' &&
    report.editDraft.prefilled.author === '手机用户' &&
    report.editDraft.prefilled.note === '来自安卓页面' &&
    report.editDraft.sheetVisibleAfter === false &&
    report.editDraft.pins === seedCount + 1 && report.editDraft.storedCount === seedCount + 1 &&
    report.editDraft.last.name === '手机测试标记(改)' &&
    report.editDraft.last.category === 'food' &&
    report.editDraft.last.area === '香坊区' &&
    report.editDraft.last.author === '手机用户2' &&
    report.editDraft.last.note === '已改备注' &&
    report.editDraft.last.localOnly === true &&
    report.deleteDraft.confirmTitle === '删除草稿' &&
    report.deleteDraft.confirmText.includes('手机测试标记(改)') &&
    report.deleteDraft.sheetVisibleAfter === false &&
    report.deleteDraft.pins === seedCount && report.deleteDraft.storedCount === seedCount &&
    report.suggestion.info.pinnedTitle === '标记详情' &&
    report.suggestion.info.name === seedMarkers[0].name &&
    report.suggestion.info.hasEdit === false && report.suggestion.info.hasDelete === false &&
    report.suggestion.info.hasSuggest === true &&
    report.suggestion.info.text.includes('已发布') &&
    report.suggestion.preName === seedMarkers[0].name &&
    report.suggestion.pendingKeys.length === 1 && report.suggestion.pendingKeys[0] === '1' &&
    report.suggestion.pendingOne && report.suggestion.pendingOne.name === report.suggestion.newName &&
    report.suggestion.localId1Name === seedMarkers[0].name &&
    report.suggestion.infoAfter.text.includes('待审核修改建议') &&
    report.suggestion.infoAfter.btnText.includes('编辑修改建议') &&
    report.suggestion.suggestionEditPrefill === report.suggestion.newName &&
    report.suggestion.sheetVisibleAfter === false &&
    report.exportFlow.hasExport === true &&
    /^提交-手机用户2-\d{8}-\d{4}\.json$/.test(report.exportFlow.name || '') &&
    report.exportFlow.count === seedCount &&
    report.exportFlow.first.name === report.suggestion.newName &&
    report.exportFlow.anyLocalOnly === false &&
    typeof report.exportFlow.first.lng === 'number' && typeof report.exportFlow.first.lat === 'number' &&
    typeof report.exportFlow.first.area === 'string' &&
    report.exportFlow.hint && report.exportFlow.hint.text === 'TEST_EXPORTED' &&
    report.sync0.ok === true && report.sync0.baseCount === seedCount &&
    report.sync0.storedCount === seedCount &&
    report.sync0.hint && report.sync0.hint.text.includes('已是最新内容') &&
    report.addDraft2.ok === true && report.addDraft2.storedCount === seedCount + 1 &&
    report.addDraft2.last.id === maxSeedId + 1 &&
    report.sync1.ok === true && report.sync1.hint && report.sync1.hint.error === false &&
    report.sync1.hint.text.includes('更新 1') &&
    report.sync1.hint.text.includes('本地草稿通过审核 1') &&
    report.sync1.hint.text.includes('修改建议已通过 1') &&
    report.sync1.storedCount === seedCount + 1 &&
    report.sync1.baseCount === seedCount + 1 &&
    s1 && s1.name === report.suggestion.newName && s1.localOnly === false &&
    rowById(report.sync1, maxSeedId + 1)?.localOnly === false &&
    report.sync1.pendingEdits && Object.keys(report.sync1.pendingEdits).length === 0 &&
    report.sync1.pins === seedCount + 1 &&
    report.addDraft3.ok === true && report.addDraft3.storedCount === seedCount + 2 &&
    report.addDraft3.last.id === maxSeedId + 2 && report.addDraft3.last.localOnly === true &&
    report.sync2.ok === true && report.sync2.hint && report.sync2.hint.error === false &&
    report.sync2.hint.text.includes('新增 1') && report.sync2.hint.text.includes('更新 1') &&
    report.sync2.hint.text.includes('删除 1') &&
    report.sync2.hint.text.includes('保留本地未提交标记 1 个') &&
    report.sync2.storedCount === seedCount + 2 &&
    report.sync2.pins === seedCount + 2 &&
    rowById(report.sync2, 1)?.name === seedMarkers[0].name + '(终版)' &&
    !rowById(report.sync2, 3) &&
    s10 && s10.name === '本地待提交' && s10.localOnly === true &&
    s11 && s11.name === '远程新标记' && s11.localOnly === false &&
    report.sync3.ok === true && report.sync3.hint && report.sync3.hint.error === true &&
    report.sync3.hint.text === '同步失败：网络断开' &&
    report.sync3.storedCount === seedCount + 2 &&
    report.sync3.buttonDisabled === false && report.sync3.buttonText === '同步最新内容' &&
    report.backToViewer.viewerInfo.buttons.includes('关闭') &&
    !report.backToViewer.viewerInfo.buttons.includes('编辑') &&
    !report.backToViewer.viewerInfo.buttons.includes('删除') &&
    !report.backToViewer.viewerInfo.buttons.includes('提交修改建议') &&
    report.backToViewer.badge === '使用者' &&
    report.backToViewer.exportHidden === true &&
    report.backToViewer.sheetVisible === false &&
    report.backToViewer.pinsSame === true &&
    report.backToViewer.hint && report.backToViewer.hint.text.includes('使用者模式') &&
    logs.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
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

setTimeout(() => finish(1, { error: 'global timeout', logs }), 60000);
