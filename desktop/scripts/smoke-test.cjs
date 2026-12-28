const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'markers.json');
fs.rmSync(DATA_DIR, { recursive: true, force: true });

const consoleLogs = [];
let finished = false;

function readFileMarkers() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function finish(code, report) {
  if (finished) return;
  finished = true;
  console.log('SMOKE_REPORT ' + JSON.stringify(report));
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  app.exit(code);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(win) {
  const wc = win.webContents;
  const js = (code) => wc.executeJavaScript(code, true);
  const report = {};

  report.image = await js(`new Promise((resolve) => {
    const img = document.querySelector('.leaflet-image-layer');
    if (!img) return resolve({ ok: false, err: 'no image layer' });
    const done = () => resolve({ ok: true, w: img.naturalWidth, h: img.naturalHeight });
    if (img.complete && img.naturalWidth) return done();
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', () => resolve({ ok: false, err: 'image load error' }), { once: true });
    setTimeout(() => resolve({ ok: false, err: 'image load timeout' }), 8000);
  })`);

  report.initial = await js(`window.harbinAPI.listMarkers()`);

  report.initialView = await js(`new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const mapEl = document.getElementById('map');
      const r = document.querySelector('.leaflet-image-layer').getBoundingClientRect();
      const mapRect = mapEl.getBoundingClientRect();
      if ((r.width > 0 && r.width < 3000) || Date.now() - start > 4000) {
        return resolve({ w: Math.round(r.width), h: Math.round(r.height), mapW: Math.round(mapRect.width), mapH: Math.round(mapRect.height) });
      }
      setTimeout(tick, 80);
    };
    tick();
  })`);

  report.addFlow = await js(`(async () => {
    const mapEl = document.getElementById('map');
    const rect = mapEl.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 };
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
    await new Promise((r) => setTimeout(r, 300));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'form not opened' };
    form.querySelector('input[name="name"]').value = '老厨家锅包肉';
    form.querySelector('input[value="fun"]').click();
    form.querySelector('input[name="author"]').value = '小明';
    form.querySelector('textarea[name="note"]').value = '外酥里嫩，人均 60';
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 800));
    return {
      ok: true,
      popupTitle: document.querySelector('.marker-info .marker-title')?.textContent ?? null,
      popupBadge: document.querySelector('.marker-info .badge')?.textContent ?? null,
      popupAuthor: document.querySelector('.marker-info .marker-author')?.textContent ?? null,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
    };
  })()`);

  report.validation = await js(`window.harbinAPI.addMarker({ name: '', category: 'food', note: '', x: 1, y: 1 })`);

  await sleep(200);
  report.fileAfterAdd = readFileMarkers();

  const reloaded = new Promise((resolve) => wc.once('did-finish-load', resolve));
  wc.reload();
  await reloaded;
  await sleep(800);
  report.afterReload = await js(`({ pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length })`);

  report.editFlow = await js(`(async () => {
    const pin = document.querySelector('.leaflet-marker-icon.pin-icon');
    if (!pin) return { ok: false, err: 'no pin after reload' };
    const r = pin.getBoundingClientRect();
    pin.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    await new Promise((res) => setTimeout(res, 350));
    const editBtn = document.querySelector('.marker-info .link-edit');
    if (!editBtn) return { ok: false, err: 'no edit button' };
    editBtn.click();
    await new Promise((res) => setTimeout(res, 350));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'edit form not opened' };
    const prefilled = {
      name: form.querySelector('input[name="name"]').value,
      category: form.querySelector('input[name="category"]:checked').value,
      author: form.querySelector('input[name="author"]').value,
      note: form.querySelector('textarea[name="note"]').value,
      submitText: form.querySelector('.btn-save').textContent,
    };
    form.querySelector('input[name="name"]').value = '老厨家锅包肉(改)';
    form.querySelector('input[value="food"]').click();
    form.querySelector('input[name="author"]').value = '小红';
    form.querySelector('textarea[name="note"]').value = '已改备注';
    form.requestSubmit();
    await new Promise((res) => setTimeout(res, 800));
    return {
      ok: true,
      prefilled,
      title: document.querySelector('.marker-info .marker-title')?.textContent ?? null,
      badge: document.querySelector('.marker-info .badge')?.textContent ?? null,
      author: document.querySelector('.marker-info .marker-author')?.textContent ?? null,
      note: document.querySelector('.marker-info .marker-note')?.textContent ?? null,
      pinFood: !!document.querySelector('.leaflet-marker-icon .pin-food'),
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
    };
  })()`);

  await sleep(200);
  report.fileAfterEdit = readFileMarkers();

  report.deleteFlow = await js(`(async () => {
    const delBtn = document.querySelector('.marker-info .link-delete');
    if (!delBtn) return { ok: false, err: 'no delete button' };
    delBtn.click();
    await new Promise((res) => setTimeout(res, 300));
    const confirmBox = document.querySelector('.confirm-box');
    if (!confirmBox) return { ok: false, err: 'no confirm box' };
    confirmBox.querySelector('.btn-cancel').click();
    await new Promise((res) => setTimeout(res, 300));
    const backToInfo = !!document.querySelector('.marker-info .link-delete');
    document.querySelector('.marker-info .link-delete').click();
    await new Promise((res) => setTimeout(res, 300));
    document.querySelector('.confirm-box .btn-danger').click();
    await new Promise((res) => setTimeout(res, 600));
    return {
      ok: true,
      backToInfo,
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
      infoGone: !document.querySelector('.marker-info'),
    };
  })()`);

  report.notFound = await js(`Promise.all([
    window.harbinAPI.updateMarker({ id: 999, name: 'x', category: 'food', note: '' }),
    window.harbinAPI.deleteMarker(999),
  ])`);

  report.authorPrefill = await js(`(async () => {
    const mapEl = document.getElementById('map');
    const rect = mapEl.getBoundingClientRect();
    const opts = { bubbles: true, cancelable: true, view: window, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, button: 0 };
    mapEl.dispatchEvent(new MouseEvent('mousedown', opts));
    mapEl.dispatchEvent(new MouseEvent('mouseup', opts));
    mapEl.dispatchEvent(new MouseEvent('click', opts));
    await new Promise((r) => setTimeout(r, 300));
    const form = document.querySelector('.marker-form');
    if (!form) return { ok: false, err: 'add form not opened' };
    const author = form.querySelector('input[name="author"]').value;
    form.querySelector('.btn-cancel').click();
    await new Promise((r) => setTimeout(r, 350));
    return {
      ok: true,
      author,
      formGone: !document.querySelector('.marker-form'),
      pins: document.querySelectorAll('.leaflet-marker-icon.pin-icon').length,
    };
  })()`);

  await sleep(200);
  report.fileAfterDelete = readFileMarkers();
  report.finalList = await js(`window.harbinAPI.listMarkers()`);

  report.consoleLogs = consoleLogs;

  const f1 = report.fileAfterAdd?.[0];
  const f2 = report.fileAfterEdit?.[0];
  const ok =
    report.image.ok && report.image.w === 6912 && report.image.h === 6912 &&
    report.initialView?.w > 900 && report.initialView?.w < 2000 &&
    report.initial?.ok === true && report.initial.data.length === 0 &&
    report.addFlow?.ok === true && report.addFlow.popupTitle === '老厨家锅包肉' &&
    report.addFlow.popupBadge === '好玩' && report.addFlow.popupAuthor === '添加人：小明' &&
    report.addFlow.pins === 1 &&
    report.validation?.ok === false &&
    Array.isArray(report.fileAfterAdd) && report.fileAfterAdd.length === 1 &&
    f1?.name === '老厨家锅包肉' && f1?.category === 'fun' && f1?.author === '小明' &&
    f1?.x > 0 && f1?.y > 0 &&
    report.afterReload?.pins === 1 &&
    report.editFlow?.ok === true &&
    report.editFlow.prefilled?.name === '老厨家锅包肉' &&
    report.editFlow.prefilled?.category === 'fun' &&
    report.editFlow.prefilled?.author === '小明' &&
    report.editFlow.prefilled?.note === '外酥里嫩，人均 60' &&
    report.editFlow.prefilled?.submitText === '保存修改' &&
    report.editFlow.title === '老厨家锅包肉(改)' && report.editFlow.badge === '美食' &&
    report.editFlow.author === '添加人：小红' &&
    report.editFlow.note === '已改备注' && report.editFlow.pinFood === true &&
    report.editFlow.pins === 1 &&
    Array.isArray(report.fileAfterEdit) && report.fileAfterEdit.length === 1 &&
    f2?.name === '老厨家锅包肉(改)' && f2?.category === 'food' && f2?.author === '小红' &&
    f2?.note === '已改备注' &&
    f2?.x === f1?.x && f2?.y === f1?.y && f2?.id === f1?.id &&
    report.deleteFlow?.ok === true && report.deleteFlow.backToInfo === true &&
    report.deleteFlow.pins === 0 && report.deleteFlow.infoGone === true &&
    report.notFound?.[0]?.ok === false && report.notFound?.[1]?.ok === false &&
    report.authorPrefill?.ok === true && report.authorPrefill.author === '小红' &&
    report.authorPrefill.formGone === true && report.authorPrefill.pins === 0 &&
    Array.isArray(report.fileAfterDelete) && report.fileAfterDelete.length === 0 &&
    report.finalList?.ok === true && report.finalList.data.length === 0 &&
    consoleLogs.filter((l) => l.level === 'error').length === 0;

  finish(ok ? 0 : 1, report);
}

app.on('browser-window-created', (_event, win) => {
  win.webContents.on('console-message', (...args) => {
    const first = args[0];
    if (first && typeof first === 'object' && 'message' in first) {
      consoleLogs.push({ level: first.level, message: first.message });
    } else {
      consoleLogs.push({ level: args[1], message: args[2] });
    }
  });
  win.webContents.once('did-finish-load', () => {
    run(win).catch((err) => finish(1, { error: String((err && err.stack) || err), consoleLogs }));
  });
});

setTimeout(() => finish(1, { error: 'global timeout', consoleLogs }), 40000);

require('../main.js');
