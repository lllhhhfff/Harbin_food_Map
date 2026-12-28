const MAP_WIDTH = 6912;
const MAP_HEIGHT = 6912;
const CATEGORY_LABEL = { food: '美食', fun: '好玩' };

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

L.imageOverlay('../assets/harbin-map.jpg', bounds, { alt: '哈尔滨市区地图' }).addTo(map);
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

const markerLayers = new Map();

function addMarker(marker) {
  const layer = L.marker(xyToLatLng(marker.x, marker.y), { icon: pinIcon(marker.category) }).addTo(map);
  layer.bindPopup(createInfoContent(marker, layer));
  markerLayers.set(marker.id, layer);
  return layer;
}

async function listMarkers() {
  if (!window.harbinAPI) throw new Error('请在桌面软件中打开');
  const res = await window.harbinAPI.listMarkers();
  if (!res.ok) throw new Error(res.error || '加载标记失败');
  return res.data;
}

async function createMarker(payload) {
  const res = await window.harbinAPI.addMarker(payload);
  if (!res.ok) throw new Error(res.error || '保存失败，请稍后重试');
  return res.data;
}

async function updateMarker(payload) {
  const res = await window.harbinAPI.updateMarker(payload);
  if (!res.ok) throw new Error(res.error || '保存失败，请稍后重试');
  return res.data;
}

async function deleteMarker(id) {
  const res = await window.harbinAPI.deleteMarker(id);
  if (!res.ok) throw new Error(res.error || '删除失败，请稍后重试');
  return res.data;
}

const AUTHOR_STORAGE_KEY = 'harbin-food-map-author';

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
    minWidth: 240,
    maxWidth: 280,
  }).setLatLng(latlng);

  popup.on('remove', () => {
    if (!saved) map.removeLayer(draft);
    if (draftMarker === draft) draftMarker = null;
  });

  const { form, nameInput } = buildForm({
    initial: { author: loadAuthor() },
    onSubmit: async (payload) => {
      const created = await createMarker({ ...payload, ...latLngToXY(latlng) });
      saveAuthor(payload.author);
      saved = true;
      map.removeLayer(draft);
      draftMarker = null;
      map.closePopup(popup);
      addMarker(created).openPopup();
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
    minWidth: 240,
    maxWidth: 280,
  }).setLatLng(layer.getLatLng());

  const { form, nameInput } = buildForm({
    initial: marker,
    submitText: '保存修改',
    onSubmit: async (payload) => {
      const updated = await updateMarker({ id: marker.id, ...payload });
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
    try {
      await deleteMarker(marker.id);
      markerLayers.delete(marker.id);
      map.removeLayer(layer);
      map.closePopup(popup);
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
      deleteBtn.disabled = false;
      deleteBtn.textContent = '删除';
      popup.update();
    }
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

async function reloadMarkers() {
  map.closePopup();
  for (const layer of markerLayers.values()) map.removeLayer(layer);
  markerLayers.clear();
  const markers = await listMarkers();
  markers.forEach(addMarker);
}

reloadMarkers().catch((err) => {
  const hint = document.querySelector('.panel .hint');
  if (hint) hint.textContent = err.message;
});

if (window.harbinAPI?.onMarkersChanged) {
  window.harbinAPI.onMarkersChanged(() => {
    reloadMarkers().catch(() => {});
  });
}

const openAdminBtn = document.getElementById('open-admin');
if (openAdminBtn) {
  openAdminBtn.addEventListener('click', () => {
    window.harbinAPI?.openAdmin?.();
  });
}
