const HARBIN_CENTER = [45.8038, 126.5349];
const CATEGORY_LABEL = { food: '美食', fun: '好玩' };

const map = L.map('map', {
  center: HARBIN_CENTER,
  zoom: 13,
  minZoom: 10,
  maxZoom: 19,
});

L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

L.control.scale({ imperial: false }).addTo(map);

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

function createInfoContent(marker) {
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

  if (marker.note) {
    const note = document.createElement('p');
    note.className = 'marker-note';
    note.textContent = marker.note;
    wrap.appendChild(note);
  }

  return wrap;
}

function addMarker(marker) {
  const layer = L.marker([marker.lat, marker.lng], { icon: pinIcon(marker.category) })
    .bindPopup(createInfoContent(marker))
    .addTo(map);
  return layer;
}

async function fetchMarkers() {
  const res = await fetch('/api/markers');
  if (!res.ok) throw new Error('加载标记失败');
  return res.json();
}

async function createMarker(payload) {
  const res = await fetch('/api/markers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '保存失败，请稍后重试');
  return data;
}

let draftMarker = null;

function openAddForm(latlng) {
  const template = document.getElementById('form-template');
  const form = template.content.firstElementChild.cloneNode(true);
  const errorEl = form.querySelector('.form-error');
  const saveBtn = form.querySelector('.btn-save');
  const nameInput = form.querySelector('input[name="name"]');

  const draft = L.marker(latlng, { icon: pinIcon(null, true), interactive: false }).addTo(map);
  draftMarker = draft;

  const popup = L.popup({
    closeOnClick: true,
    autoClose: true,
    minWidth: 240,
    maxWidth: 280,
  })
    .setLatLng(latlng)
    .setContent(form)
    .openOn(map);

  let saved = false;

  popup.on('remove', () => {
    if (!saved) map.removeLayer(draft);
    if (draftMarker === draft) draftMarker = null;
  });

  form.querySelector('.btn-cancel').addEventListener('click', () => {
    map.closePopup(popup);
  });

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
    const note = form.querySelector('textarea[name="note"]').value.trim();

    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      const created = await createMarker({
        name,
        category,
        note,
        lat: latlng.lat,
        lng: latlng.lng,
      });
      saved = true;
      map.removeLayer(draft);
      draftMarker = null;
      map.closePopup(popup);
      const layer = addMarker(created);
      layer.openPopup();
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = '保存标记';
    }
  });

  setTimeout(() => nameInput.focus(), 60);
}

map.on('click', (event) => {
  if (draftMarker) {
    map.removeLayer(draftMarker);
    draftMarker = null;
  }
  map.closePopup();
  openAddForm(event.latlng);
});

fetchMarkers()
  .then((markers) => {
    markers.forEach(addMarker);
  })
  .catch((err) => {
    const hint = document.querySelector('.panel .hint');
    if (hint) hint.textContent = err.message;
  });
