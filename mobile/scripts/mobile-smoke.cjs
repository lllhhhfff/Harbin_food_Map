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

async function run(win, seedCount, seedMarkers) {
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const report = {};

  report.initialView = await js(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const img = document.querySelector('.leaflet-image-layer');
      if (!img) {
        if (Date.now() - start > 4000) return resolve(null);
        return setTimeout(tick, 80);
      }
      const r = img.getBoundingClientRect();
      if ((r.width > 0 && r.width < 3000) || Date.now() - start > 4000) {
        return resolve({ natW: img.naturalWidth, natH: img.naturalHeight, w: Math.round(r.width), h: Math.round(r.height) });
      }
      setTimeout(tick, 80);
    };
    tick();
  })`);

  report.seedPins = await js(`document.querySelectorAll('.leaflet-marker-icon.pin-icon').length`);
  report.bridgeOk = await js(`!!window.HarbinBridge && !!document.getElementById('export-btn')`);
  await js(`(() => { try { localStorage.removeItem('harbin-food-map-author'); localStorage.removeItem('harbin-food-map-sync-base'); } catch (e) {} return true; })()`);

  report.addFlow = await js(`(async () => {
    const r = document.querySelector('.leaflet-image-layer').getBoundingClientRect();
    const s = r.width / 6912;
    const cx = r.left + 1200 * s;
    const cy = r.top + 5600 * s;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    const mapEl = document.getElementById('map');
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
    await new Promise((res) => setTimeout(res, 300));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'form not opened' };
    form.querySelector('input[name="name"]').value = '手机测试标记';
    form.querySelector('input[value="fun"]').click();
    form.querySelector('input[name="author"]').value = '手机用户';
    form.querySelector('textarea[name="note"]').value = '来自安卓页面';
    form.requestSubmit();
    await new Promise((res) => setTimeout(res, 300));
    const stored = JSON.parse(window.HarbinBridge.listMarkers());
    const last = stored.at(-1);
    return {
      ok: true,
      title: document.querySelector('.marker-info .marker-title')?.textContent ?? null,
      badge: document.querySelector('.marker-info .badge')?.textContent ?? null,
      author: document.querySelector('.marker-info .marker-author')?.textContent ?? null,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
      storedCount: stored.length,
      last: { id: last?.id, name: last?.name, category: last?.category, author: last?.author, note: last?.note, x: last?.x, y: last?.y },
    };
  })()`);

  report.editFlow = await js(`(async () => {
    document.querySelector('.marker-info .link-edit').click();
    await new Promise((res) => setTimeout(res, 250));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'edit form not opened' };
    const prefilled = {
      name: form.querySelector('input[name="name"]').value,
      category: form.querySelector('input[name="category"]:checked').value,
      author: form.querySelector('input[name="author"]').value,
      note: form.querySelector('textarea[name="note"]').value,
    };
    form.querySelector('input[name="name"]').value = '手机测试标记(改)';
    form.querySelector('input[value="food"]').click();
    form.querySelector('input[name="author"]').value = '手机用户2';
    form.requestSubmit();
    await new Promise((res) => setTimeout(res, 300));
    const stored = JSON.parse(window.HarbinBridge.listMarkers());
    const last = stored.at(-1);
    return {
      ok: true,
      prefilled,
      title: document.querySelector('.marker-info .marker-title')?.textContent ?? null,
      badge: document.querySelector('.marker-info .badge')?.textContent ?? null,
      author: document.querySelector('.marker-info .marker-author')?.textContent ?? null,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
      storedCount: stored.length,
      last: { id: last?.id, name: last?.name, category: last?.category, author: last?.author, note: last?.note },
    };
  })()`);

  report.deleteFlow = await js(`(async () => {
    document.querySelector('.marker-info .link-delete').click();
    await new Promise((res) => setTimeout(res, 250));
    const hasConfirm = !!document.querySelector('.confirm-box');
    document.querySelector('.confirm-box .btn-cancel').click();
    await new Promise((res) => setTimeout(res, 200));
    const backToInfo = !!document.querySelector('.marker-info .link-delete');
    document.querySelector('.marker-info .link-delete').click();
    await new Promise((res) => setTimeout(res, 200));
    document.querySelector('.confirm-box .btn-danger').click();
    await new Promise((res) => setTimeout(res, 300));
    const stored = JSON.parse(window.HarbinBridge.listMarkers());
    return {
      hasConfirm,
      backToInfo,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
      storedCount: stored.length,
      infoGone: !document.querySelector('.marker-info'),
    };
  })()`);

  report.authorPrefill = await js(`(async () => {
    const r = document.querySelector('.leaflet-image-layer').getBoundingClientRect();
    const s = r.width / 6912;
    const cx = r.left + 1200 * s;
    const cy = r.top + 5600 * s;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    const mapEl = document.getElementById('map');
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
    await new Promise((res) => setTimeout(res, 300));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'add form not opened' };
    const author = form.querySelector('input[name="author"]').value;
    form.querySelector('.btn-cancel').click();
    await new Promise((res) => setTimeout(res, 300));
    return {
      ok: true,
      author,
      formGone: !document.querySelector('.marker-form'),
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
    };
  })()`);

  report.exportFlow = await js(`(async () => {
    document.getElementById('export-btn').click();
    await new Promise((res) => setTimeout(res, 250));
    const exp = window.__smokeExport || null;
    let parsed = null;
    if (exp) {
      try { parsed = JSON.parse(exp.json); } catch (e) { parsed = null; }
    }
    const hint = document.getElementById('status-hint');
    return {
      hasExport: !!exp,
      name: exp?.name ?? null,
      count: parsed ? parsed.length : -1,
      hint: hint && !hint.hidden ? hint.textContent : null,
    };
  })()`);

  const maxSeedId = seedMarkers.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
  const remote1 = seedMarkers.map((m) => ({ ...m })).concat([
    { id: maxSeedId + 1, name: '富富湘菜馆', note: '湖南菜', category: 'food', author: '鲁海峰', x: 3794, y: 5556, createdAt: '2026-12-28T08:31:58.128Z' },
  ]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote1), 'utf8');

  const triggerSync = `(async () => {
    const btn = document.getElementById('sync-btn');
    if (!btn) return { ok: false, err: 'no sync button' };
    btn.click();
    for (let i = 0; i < 100; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!btn.disabled) break;
    }
    const hint = document.getElementById('status-hint');
    const stored = JSON.parse(window.HarbinBridge.listMarkers());
    return {
      ok: true,
      hint: hint && !hint.hidden ? hint.textContent : null,
      hintError: hint ? hint.className.includes('error') : null,
      buttonText: btn.textContent,
      buttonDisabled: btn.disabled,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
      storedCount: stored.length,
      rows: stored.map((m) => ({ id: m.id, name: m.name, category: m.category, note: m.note, author: m.author, x: m.x, y: m.y })),
      baseCount: JSON.parse(localStorage.getItem('harbin-food-map-sync-base') || '[]').length,
    };
  })()`;

  report.sync1 = await js(triggerSync);

  report.localAdd = await js(`(async () => {
    const r = document.querySelector('.leaflet-image-layer').getBoundingClientRect();
    const s = r.width / 6912;
    const cx = r.left + 1200 * s;
    const cy = r.top + 5600 * s;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy, button: 0 };
    const mapEl = document.getElementById('map');
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
    await new Promise((res) => setTimeout(res, 300));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'form not opened' };
    form.querySelector('input[name="name"]').value = '本地待提交';
    form.querySelector('input[value="fun"]').click();
    form.querySelector('input[name="author"]').value = '手机用户2';
    form.querySelector('textarea[name="note"]').value = '本地新增';
    form.requestSubmit();
    await new Promise((res) => setTimeout(res, 300));
    const stored = JSON.parse(window.HarbinBridge.listMarkers());
    const last = stored.at(-1);
    return { ok: true, storedCount: stored.length, last: { id: last?.id, name: last?.name, category: last?.category } };
  })()`);

  const remote2 = remote1
    .filter((m) => Number(m.id) !== 3)
    .map((m) => (Number(m.id) === 1 ? { ...m, name: `${m.name}(改)` } : { ...m }))
    .concat([
      { id: maxSeedId + 2, name: '远程新标记', note: '远程新增', category: 'food', author: '管理员', x: 4000, y: 4500, createdAt: '2026-12-28T09:00:00.000Z' },
    ]);
  fs.writeFileSync(REMOTE_FILE, JSON.stringify(remote2), 'utf8');
  report.sync2 = await js(triggerSync);

  fs.writeFileSync(REMOTE_FILE, '!ERROR 同步失败：网络断开', 'utf8');
  report.sync3 = await js(triggerSync);

  report.logs = logs;

  const a = report.addFlow;
  const e = report.editFlow;
  const seedName1 = seedMarkers.find((m) => Number(m.id) === 1)?.name || '';
  const rowById = (sync, id) => (sync?.rows || []).find((row) => Number(row.id) === id);
  const sync1 = report.sync1;
  const sync2 = report.sync2;
  const sync3 = report.sync3;
  const ok =
    report.initialView && report.initialView.natW === 6912 && report.initialView.natH === 6912 &&
    report.initialView.w > 480 && report.initialView.w < 800 &&
    report.seedPins === seedCount && seedCount > 0 &&
    report.bridgeOk === true &&
    a?.ok === true && a.title === '手机测试标记' && a.badge === '好玩' && a.author === '添加人：手机用户' &&
    a.pins === seedCount + 1 && a.storedCount === seedCount + 1 &&
    a.last?.name === '手机测试标记' && a.last?.category === 'fun' && a.last?.author === '手机用户' &&
    a.last?.note === '来自安卓页面' && a.last?.id === seedCount + 1 &&
    a.last?.x > 0 && a.last?.y > 0 &&
    e?.ok === true && e.prefilled?.name === '手机测试标记' && e.prefilled?.author === '手机用户' &&
    e.prefilled?.category === 'fun' && e.prefilled?.note === '来自安卓页面' &&
    e.title === '手机测试标记(改)' && e.badge === '美食' && e.author === '添加人：手机用户2' &&
    e.pins === seedCount + 1 && e.storedCount === seedCount + 1 &&
    e.last?.name === '手机测试标记(改)' && e.last?.category === 'food' && e.last?.author === '手机用户2' &&
    report.deleteFlow?.hasConfirm === true && report.deleteFlow.backToInfo === true &&
    report.deleteFlow.pins === seedCount && report.deleteFlow.storedCount === seedCount &&
    report.deleteFlow.infoGone === true &&
    report.authorPrefill?.ok === true && report.authorPrefill.author === '手机用户2' &&
    report.authorPrefill.formGone === true && report.authorPrefill.pins === seedCount &&
    report.exportFlow?.hasExport === true &&
    /^提交-手机用户2-\d{8}-\d{4}\.json$/.test(report.exportFlow.name || '') &&
    report.exportFlow.count === seedCount &&
    report.exportFlow.hint === 'TEST_EXPORTED' &&
    sync1?.ok === true && sync1.hintError === false &&
    sync1.hint?.includes('同步完成') && sync1.hint?.includes('新增 1') &&
    sync1.pins === seedCount + 1 && sync1.storedCount === seedCount + 1 &&
    sync1.baseCount === seedCount + 1 &&
    rowById(sync1, maxSeedId + 1)?.name === '富富湘菜馆' &&
    report.localAdd?.ok === true && report.localAdd.storedCount === seedCount + 2 &&
    sync2?.ok === true && sync2.hintError === false &&
    sync2.hint?.includes('新增 1') && sync2.hint?.includes('更新 1') && sync2.hint?.includes('删除 1') &&
    sync2.hint?.includes('保留本地未提交标记 1 个') &&
    sync2.storedCount === seedCount + 2 && sync2.pins === seedCount + 2 &&
    sync2.baseCount === seedCount + 1 &&
    rowById(sync2, 1)?.name === `${seedName1}(改)` &&
    !rowById(sync2, 3) &&
    rowById(sync2, maxSeedId + 2)?.name === '本地待提交' &&
    rowById(sync2, maxSeedId + 2)?.category === 'fun' &&
    rowById(sync2, maxSeedId + 3)?.name === '远程新标记' &&
    sync3?.ok === true && sync3.hintError === true &&
    sync3.hint === '同步失败：网络断开' &&
    sync3.storedCount === seedCount + 2 && sync3.pins === seedCount + 2 &&
    sync3.buttonDisabled === false && sync3.buttonText === '同步最新内容' &&
    logs.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

app.whenReady().then(async () => {
  try {
    const seedMarkers = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    const seedCount = seedMarkers.length;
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
    await run(win, seedCount, seedMarkers);
  } catch (err) {
    finish(1, { error: String((err && err.stack) || err), logs });
  }
});

setTimeout(() => finish(1, { error: 'global timeout', logs }), 45000);
