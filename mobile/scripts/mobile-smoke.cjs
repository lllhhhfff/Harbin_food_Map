const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const MOBILE_DIR = path.join(__dirname, '..');
const WWW_INDEX = path.join(MOBILE_DIR, 'www', 'index.html');
const SEED_FILE = path.join(MOBILE_DIR, 'www', 'assets', 'seed-markers.json');
process.env.HARBIN_SMOKE_SEED = SEED_FILE;

const logs = [];
let finished = false;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function finish(code, report) {
  if (finished) return;
  finished = true;
  console.log('MOBILE_SMOKE_REPORT ' + JSON.stringify(report));
  app.exit(code);
}

async function run(win, seedCount) {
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
  await js(`(() => { try { localStorage.removeItem('harbin-food-map-author'); } catch (e) {} return true; })()`);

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
    const hint = document.getElementById('export-hint');
    return {
      hasExport: !!exp,
      name: exp?.name ?? null,
      count: parsed ? parsed.length : -1,
      hint: hint && !hint.hidden ? hint.textContent : null,
    };
  })()`);

  report.logs = logs;

  const a = report.addFlow;
  const e = report.editFlow;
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
    logs.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

app.whenReady().then(async () => {
  try {
    const seedCount = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).length;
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
    await run(win, seedCount);
  } catch (err) {
    finish(1, { error: String((err && err.stack) || err), logs });
  }
});

setTimeout(() => finish(1, { error: 'global timeout', logs }), 45000);
