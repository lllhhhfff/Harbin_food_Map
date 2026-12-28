const MAP_WIDTH = 6912;
const MAP_HEIGHT = 6912;
const CATEGORY_LABEL = { food: '美食', fun: '好玩' };
const AUTHOR_STORAGE_KEY = 'harbin-food-map-author';
const STORAGE_KEY = 'harbin-food-map-markers';
const SYNC_BASE_KEY = 'harbin-food-map-sync-base';
const REMOTE_URLS = [
  'https://raw.githubusercontent.com/lllhhhfff/Harbin_food_Map/main/shared/markers.json',
  'https://cdn.jsdelivr.net/gh/lllhhhfff/Harbin_food_Map@main/shared/markers.json',
];
const bridge = window.HarbinBridge || null;

let markers = [];
let syncing = false;
let syncResolver = null;

window.__onRemoteMarkers = (json, error) => {
  if (syncResolver) syncResolver(json, error);
};

function loadMarkers() {
  let raw = null;
  if (bridge) {
    try {
      raw = bridge.listMarkers();
    } catch {
      raw = null;
    }
  } else {
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      raw = null;
    }
  }
  try {
    const parsed = JSON.parse(raw ?? '[]');
    markers = Array.isArray(parsed)
      ? parsed.filter((item) => item && Number.isFinite(Number(item.id)))
      : [];
  } catch {
    markers = [];
  }
}

function commit(nextList) {
  const json = JSON.stringify(nextList, null, 2) + '\n';
  if (bridge) {
    try {
      if (!bridge.saveMarkers(json)) return false;
    } catch {
      return false;
    }
  } else {
    try {
      localStorage.setItem(STORAGE_KEY, json);
    } catch {
      return false;
    }
  }
  markers = nextList;
  return true;
}

function nextId() {
  return markers.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
}

function loadAuthor() {
  try {
    return localStorage.getItem(AUTHOR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function saveAuthor(author) {
  try {
    if (author) localStorage.setItem(AUTHOR_STORAGE_KEY, author);
  } catch {
    return;
  }
}

const map = L.map('map', {
  crs: L.CRS.Simple,
  center: [MAP_HEIGHT / 2, MAP_WIDTH / 2],
  zoom: 0,
  minZoom: -4,
  maxZoom: 2,
  zoomSnap: 0.25,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 120,
  maxBoundsViscosity: 1.0,
});

const bounds = L.latLngBounds([0, 0], [MAP_HEIGHT, MAP_WIDTH]);

L.imageOverlay('assets/harbin-map.jpg', bounds, { alt: '哈尔滨市区地图' }).addTo(map);
map.setMaxBounds(bounds);
map.attributionControl.setPrefix(false);
map.attributionControl.addAttribution('地图数据 © 高德地图');

const INITIAL_ZOOM_BONUS = 0.5;
let viewInitialized = false;

function syncViewToContainer() {
  map.invalidateSize();
  const size = map.getSize();
  if (!size.x || !size.y) return;

  const fitZoom = map.getBoundsZoom(bounds);
  if (!Number.isFinite(fitZoom)) return;
  map.setMinZoom(fitZoom);

  if (!viewInitialized) {
    const initialZoom = Math.min(map.getMaxZoom(), fitZoom + INITIAL_ZOOM_BONUS);
    map.setView(bounds.getCenter(), initialZoom, { animate: false });
    viewInitialized = true;
  } else if (map.getZoom() < fitZoom) {
    map.setView(bounds.getCenter(), fitZoom, { animate: false });
  }
}

syncViewToContainer();
new ResizeObserver(syncViewToContainer).observe(document.getElementById('map'));

function xyToLatLng(x, y) {
  return L.latLng(MAP_HEIGHT - y, x);
}

function latLngToXY(latlng) {
  return { x: latlng.lng, y: MAP_HEIGHT - latlng.lat };
}

function pinIcon(category, isDraft = false) {
  const cls = ['pin', category ? `pin-${category}` : '', isDraft ? 'pin-draft' : '']
    .filter(Boolean)
    .join(' ');
  return L.divIcon({
    className: 'pin-icon',
    html: `<div class="${cls}"></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 31],
    popupAnchor: [0, -36],
  });
}

const markerLayers = new Map();

function createInfoContent(marker, layer) {
  const wrap = document.createElement('div');
  wrap.className = 'marker-info';

  const title = document.createElement('p');
  title.className = 'marker-title';
  title.textContent = marker.name;
  wrap.appendChild(title);

  const badge = document.createElement('span');
  badge.className = `badge badge-${marker.category}`;
  badge.textContent = CATEGORY_LABEL[marker.category] ?? marker.category;
  wrap.appendChild(badge);

  if (marker.author) {
    const author = document.createElement('p');
    author.className = 'marker-author';
    author.textContent = `添加人：${marker.author}`;
    wrap.appendChild(author);
  }

  if (marker.note) {
    const note = document.createElement('p');
    note.className = 'marker-note';
    note.textContent = marker.note;
    wrap.appendChild(note);
  }

  const actions = document.createElement('div');
  actions.className = 'marker-actions';

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'link-btn link-edit';
  editBtn.textContent = '编辑';
  editBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    openEditForm(marker, layer);
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'link-btn link-delete';
  deleteBtn.textContent = '删除';
  deleteBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    confirmDelete(marker, layer);
  });

  actions.append(editBtn, deleteBtn);
  wrap.appendChild(actions);

  return wrap;
}

function addMarkerLayer(marker) {
  const layer = L.marker(xyToLatLng(marker.x, marker.y), { icon: pinIcon(marker.category) }).addTo(map);
  layer.bindPopup(createInfoContent(marker, layer));
  markerLayers.set(Number(marker.id), layer);
  return layer;
}

function removeMarkerLayer(id) {
  const layer = markerLayers.get(Number(id));
  if (layer) {
    map.removeLayer(layer);
    markerLayers.delete(Number(id));
  }
}

function renderMarkers() {
  map.closePopup();
  for (const layer of markerLayers.values()) map.removeLayer(layer);
  markerLayers.clear();
  for (const marker of markers) addMarkerLayer(marker);
}

function showStatus(text, isError = false) {
  const hint = document.getElementById('status-hint');
  if (!hint) return;
  hint.hidden = false;
  hint.textContent = text;
  hint.className = isError ? 'status-hint status-hint-error' : 'status-hint';
}

function loadSyncBase() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC_BASE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSyncBase(remoteMarkers) {
  try {
    localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(remoteMarkers));
  } catch {
    return;
  }
}

function sameFields(a, b) {
  return (
    (a.name || '') === (b.name || '') &&
    (a.note || '') === (b.note || '') &&
    a.category === b.category &&
    (a.author || '') === (b.author || '') &&
    Math.round(Number(a.x)) === Math.round(Number(b.x)) &&
    Math.round(Number(a.y)) === Math.round(Number(b.y))
  );
}

function sanitizeRemoteMarkers(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const id = Number(raw.id);
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const category = raw.category === 'food' || raw.category === 'fun' ? raw.category : null;
    const x = Number(raw.x);
    const y = Number(raw.y);
    if (
      !Number.isFinite(id) || !name || !category ||
      !Number.isFinite(x) || !Number.isFinite(y) ||
      x < 0 || y < 0 || x > MAP_WIDTH || y > MAP_HEIGHT
    ) {
      continue;
    }
    const entry = {
      id: Math.round(id),
      name,
      note: typeof raw.note === 'string' ? raw.note : '',
      category,
      author: typeof raw.author === 'string' ? raw.author : '',
      x: Math.round(x),
      y: Math.round(y),
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
    };
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

function mergeRemote(localList, remoteList, baseList) {
  const baseById = new Map(baseList.map((m) => [Number(m.id), m]));
  const remoteById = new Map(remoteList.map((m) => [Number(m.id), m]));
  const result = localList.map((m) => ({ ...m }));
  let added = 0;
  let updated = 0;
  let removed = 0;
  let keptLocal = 0;
  let localOnly = 0;

  for (const localMarker of localList) {
    const id = Number(localMarker.id);
    if (baseById.has(id)) continue;
    const remoteSame = remoteById.get(id);
    if (!remoteSame || !sameFields(localMarker, remoteSame)) localOnly++;
  }

  for (const remoteMarker of remoteList) {
    const id = Number(remoteMarker.id);
    const index = result.findIndex((m) => Number(m.id) === id);
    if (index === -1) {
      result.push({ ...remoteMarker });
      added++;
      continue;
    }
    const localMarker = result[index];
    if (sameFields(localMarker, remoteMarker)) continue;

    const baseMarker = baseById.get(id);
    if (!baseMarker) {
      const maxId = result.reduce((max, m) => Math.max(max, Number(m.id) || 0), 0);
      result.push({ ...remoteMarker, id: maxId + 1 });
      added++;
      continue;
    }
    if (sameFields(localMarker, baseMarker) || !sameFields(remoteMarker, baseMarker)) {
      Object.assign(localMarker, {
        name: remoteMarker.name,
        note: remoteMarker.note,
        category: remoteMarker.category,
        author: remoteMarker.author,
        x: remoteMarker.x,
        y: remoteMarker.y,
      });
      updated++;
    }
  }

  for (const [id, baseMarker] of baseById.entries()) {
    if (remoteById.has(id)) continue;
    const index = result.findIndex((m) => Number(m.id) === id);
    if (index === -1) continue;
    if (sameFields(result[index], baseMarker)) {
      result.splice(index, 1);
      removed++;
    } else {
      keptLocal++;
    }
  }

  return { markers: result, added, updated, removed, keptLocal, localOnly };
}

function requestRemoteMarkers() {
  if (bridge && typeof bridge.requestLatestMarkers === 'function') {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (json, error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (syncResolver === finish) syncResolver = null;
        if (error || json == null) reject(new Error(error || '同步失败，请检查网络后重试'));
        else resolve(json);
      };
      const timer = setTimeout(() => finish(null, '同步超时，请检查网络后重试'), 30000);
      syncResolver = finish;
      try {
        bridge.requestLatestMarkers();
      } catch {
        finish(null, '无法发起同步');
      }
    });
  }
  return fetchRemoteDirect();
}

async function fetchRemoteDirect() {
  let lastError = null;
  for (const url of REMOTE_URLS) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error('同步失败：' + (lastError && lastError.message ? lastError.message : '无法连接网络'));
}

async function syncFromRemote() {
  if (syncing) return;
  syncing = true;
  const btn = document.getElementById('sync-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '正在同步…';
  }
  showStatus('正在从 GitHub 获取最新地图内容…');
  try {
    const raw = await requestRemoteMarkers();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('远程数据无法解析');
    }
    const remoteMarkers = sanitizeRemoteMarkers(parsed);
    if (!remoteMarkers) throw new Error('远程数据格式不正确');

    const base = loadSyncBase();
    const merge = mergeRemote(markers, remoteMarkers, base);
    const summary = [];
    if (merge.added) summary.push(`新增 ${merge.added}`);
    if (merge.updated) summary.push(`更新 ${merge.updated}`);
    if (merge.removed) summary.push(`删除 ${merge.removed}`);

    if (!summary.length) {
      saveSyncBase(remoteMarkers);
      showStatus('已是最新内容，没有需要更新的地方');
      return;
    }

    if (!commit(merge.markers)) throw new Error('保存同步结果失败');
    saveSyncBase(remoteMarkers);
    renderMarkers();
    const notes = [];
    if (merge.localOnly) notes.push(`保留本地未提交标记 ${merge.localOnly} 个`);
    if (merge.keptLocal) notes.push(`保留本地修改 ${merge.keptLocal} 个`);
    showStatus(`同步完成：${summary.join('，')}${notes.length ? '；' + notes.join('，') : ''}`);
  } catch (err) {
    showStatus(err && err.message ? err.message : '同步失败，请检查网络后重试', true);
  } finally {
    syncing = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = '同步最新内容';
    }
  }
}

function formatStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function exportSubmission() {
  const author = loadAuthor() || '匿名';
  const safeAuthor = author.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 20) || '匿名';
  const fileName = `提交-${safeAuthor}-${formatStamp(new Date())}.json`;
  const json = JSON.stringify(markers, null, 2) + '\n';

  if (bridge) {
    let message = '';
    try {
      message = bridge.exportSubmission(json, fileName) || '';
    } catch {
      message = '';
    }
    if (message) {
      showStatus(message);
    } else {
      showStatus(`已生成提交文件：${fileName}，请在微信/QQ 中通过「文件」发送给管理员`);
    }
    return;
  }

  const blob = new Blob([json], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  showStatus(`已导出提交文件：${fileName}`);
}

function buildForm({ initial = {}, submitText = '保存标记', onSubmit, onCancel }) {
  const template = document.getElementById('form-template');
  const form = template.content.firstElementChild.cloneNode(true);
  const errorEl = form.querySelector('.form-error');
  const saveBtn = form.querySelector('.btn-save');
  const nameInput = form.querySelector('input[name="name"]');
  const authorInput = form.querySelector('input[name="author"]');
  const noteInput = form.querySelector('textarea[name="note"]');

  if (initial.name) nameInput.value = initial.name;
  if (initial.category) {
    const radio = form.querySelector(`input[name="category"][value="${initial.category}"]`);
    if (radio) radio.checked = true;
  }
  if (initial.author) authorInput.value = initial.author;
  if (initial.note) noteInput.value = initial.note;

  saveBtn.textContent = submitText;

  form.querySelector('.btn-cancel').addEventListener('click', () => onCancel());

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorEl.hidden = true;

    const name = nameInput.value.trim();
    if (!name) {
      errorEl.textContent = '请填写地点名称';
      errorEl.hidden = false;
      nameInput.focus();
      return;
    }

    const category = form.querySelector('input[name="category"]:checked').value;
    const author = authorInput.value.trim();
    const note = noteInput.value.trim();

    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      await onSubmit({ name, category, author, note });
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = submitText;
    }
  });

  return { form, nameInput };
}

let draftMarker = null;

function openAddForm(latlng) {
  const draft = L.marker(latlng, { icon: pinIcon(null, true), interactive: false }).addTo(map);
  draftMarker = draft;
  let saved = false;

  const popup = L.popup({
    closeOnClick: true,
    autoClose: true,
    minWidth: 230,
    maxWidth: 280,
  }).setLatLng(latlng);

  popup.on('remove', () => {
    if (!saved) map.removeLayer(draft);
    if (draftMarker === draft) draftMarker = null;
  });

  const { form, nameInput } = buildForm({
    initial: { author: loadAuthor() },
    onSubmit: async (payload) => {
      const { x, y } = latLngToXY(latlng);
      const created = {
        id: nextId(),
        name: payload.name,
        note: payload.note,
        category: payload.category,
        author: payload.author,
        x: Math.round(x),
        y: Math.round(y),
        createdAt: new Date().toISOString(),
      };
      if (!commit(markers.concat([created]))) throw new Error('保存失败，请重试');
      saveAuthor(payload.author);
      saved = true;
      map.removeLayer(draft);
      draftMarker = null;
      map.closePopup(popup);
      addMarkerLayer(created).openPopup();
    },
    onCancel: () => map.closePopup(popup),
  });

  popup.setContent(form).openOn(map);
  setTimeout(() => nameInput.focus(), 60);
}

function openEditForm(marker, layer) {
  map.closePopup();

  const popup = L.popup({
    closeOnClick: true,
    autoClose: true,
    minWidth: 230,
    maxWidth: 280,
  }).setLatLng(layer.getLatLng());

  const { form, nameInput } = buildForm({
    initial: marker,
    submitText: '保存修改',
    onSubmit: async (payload) => {
      const updated = {
        name: payload.name,
        note: payload.note,
        category: payload.category,
        author: payload.author,
      };
      const nextList = markers.map((item) =>
        Number(item.id) === Number(marker.id) ? { ...item, ...updated } : item
      );
      if (!commit(nextList)) throw new Error('保存失败，请重试');
      saveAuthor(payload.author);
      Object.assign(marker, updated);
      layer.setIcon(pinIcon(marker.category));
      layer.setPopupContent(createInfoContent(marker, layer));
      map.closePopup(popup);
      layer.openPopup();
    },
    onCancel: () => {
      map.closePopup(popup);
      layer.openPopup();
    },
  });

  popup.setContent(form).openOn(map);
  setTimeout(() => {
    nameInput.focus();
    nameInput.select();
  }, 60);
}

function confirmDelete(marker, layer) {
  const popup = layer.getPopup();
  if (!popup) return;

  const wrap = document.createElement('div');
  wrap.className = 'confirm-box';

  const text = document.createElement('p');
  text.className = 'confirm-text';
  text.textContent = `确定删除「${marker.name}」吗？`;

  const errorEl = document.createElement('p');
  errorEl.className = 'form-error';
  errorEl.hidden = true;

  const actions = document.createElement('div');
  actions.className = 'actions';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-cancel';
  cancelBtn.textContent = '取消';
  cancelBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    popup.setContent(createInfoContent(marker, layer));
    popup.update();
  });

  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'btn btn-danger';
  deleteBtn.textContent = '删除';
  deleteBtn.addEventListener('click', async (event) => {
    event.stopPropagation();
    errorEl.hidden = true;
    deleteBtn.disabled = true;
    deleteBtn.textContent = '删除中…';
    const nextList = markers.filter((item) => Number(item.id) !== Number(marker.id));
    if (!commit(nextList)) {
      errorEl.textContent = '删除失败，请重试';
      errorEl.hidden = false;
      deleteBtn.disabled = false;
      deleteBtn.textContent = '删除';
      popup.update();
      return;
    }
    removeMarkerLayer(marker.id);
    map.closePopup(popup);
  });

  actions.append(cancelBtn, deleteBtn);
  wrap.append(text, errorEl, actions);
  popup.setContent(wrap);
  popup.update();
}

map.on('click', (event) => {
  if (draftMarker) {
    map.removeLayer(draftMarker);
    draftMarker = null;
  }
  map.closePopup();
  openAddForm(event.latlng);
});

document.getElementById('export-btn').addEventListener('click', exportSubmission);
document.getElementById('sync-btn').addEventListener('click', syncFromRemote);

loadMarkers();
renderMarkers();
