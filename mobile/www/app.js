const MAP_WIDTH = 6912;
const MAP_HEIGHT = 6912;
const MAP_BOUNDS = {
  north: 45.882360730184025,
  south: 45.675482175606454,
  west: 126.463623046875,
  east: 126.76025390625,
};
const AREAS = ['道里区', '道外区', '南岗区', '香坊区', '松北区', '平房区', '呼兰区', '阿城区', '双城区', '其他'];
const DISTRICT_CENTERS = [
  { name: '道里区', lng: 126.575, lat: 45.755 },
  { name: '道外区', lng: 126.675, lat: 45.788 },
  { name: '南岗区', lng: 126.655, lat: 45.745 },
  { name: '香坊区', lng: 126.695, lat: 45.715 },
  { name: '松北区', lng: 126.575, lat: 45.805 },
  { name: '平房区', lng: 126.635, lat: 45.605 },
  { name: '呼兰区', lng: 126.60, lat: 45.89 },
  { name: '阿城区', lng: 126.96, lat: 45.54 },
  { name: '双城区', lng: 126.30, lat: 45.38 },
];
const HARBIN_CITY = { name: '哈尔滨市', adcode: '230100' };
const POPULAR_CITIES = [
  { name: '哈尔滨市', adcode: '230100', center: [126.592, 45.762] },
  { name: '北京市', adcode: '110000', center: [116.4074, 39.9042] },
  { name: '上海市', adcode: '310000', center: [121.4737, 31.2304] },
  { name: '广州市', adcode: '440100', center: [113.2644, 23.1291] },
  { name: '深圳市', adcode: '440300', center: [114.0579, 22.5431] },
  { name: '长春市', adcode: '220100', center: [125.3235, 43.8171] },
  { name: '沈阳市', adcode: '210100', center: [123.4315, 41.8057] },
  { name: '大连市', adcode: '210200', center: [121.6147, 38.9140] },
  { name: '天津市', adcode: '120000', center: [117.2010, 39.0842] },
  { name: '重庆市', adcode: '500000', center: [106.5516, 29.5630] },
  { name: '成都市', adcode: '510100', center: [104.0665, 30.5723] },
  { name: '武汉市', adcode: '420100', center: [114.3054, 30.5931] },
  { name: '西安市', adcode: '610100', center: [108.9398, 34.3416] },
  { name: '南京市', adcode: '320100', center: [118.7969, 32.0603] },
  { name: '杭州市', adcode: '330100', center: [120.1551, 30.2741] },
];
const MUNICIPALITIES = {
  北京市: '110000',
  上海市: '310000',
  天津市: '120000',
  重庆市: '500000',
};
const CATEGORY_LABEL = { food: '美食', fun: '好玩' };
const AUTHOR_STORAGE_KEY = 'harbin-food-map-author';
const CITY_STORAGE_KEY = 'harbin-food-map-city';
const STORAGE_KEY = 'harbin-food-map-markers';
const SYNC_BASE_KEY = 'harbin-food-map-sync-base';
const PENDING_CHANGES_KEY = 'harbin-food-map-pending-changes';
const LEGACY_PENDING_KEY = 'harbin-food-map-pending-edits';
const MODE_STORAGE_KEY = 'harbin-food-map-mode';
const PANEL_STORAGE_KEY = 'harbin-food-map-panel-open';
const DEVICE_STORAGE_KEY = 'harbin-food-map-device';
const LAST_SUBMISSION_KEY = 'harbin-food-map-last-submission';
const REMOTE_URLS = [
  'https://gitee.com/lu-haifeng23333/food_map/raw/main/shared/markers.json',
  'https://raw.githubusercontent.com/lllhhhfff/Harbin_food_Map/main/shared/markers.json',
  'https://cdn.jsdelivr.net/gh/lllhhhfff/Harbin_food_Map@main/shared/markers.json',
];
const AMAP_CENTER = [126.592, 45.762];
const bridge = window.HarbinBridge || null;
const githubConfig = window.__GITHUB_CONFIG__ || null;
const giteeConfig = window.__GITEE_CONFIG__ || null;

let markers = [];
let pendingChanges = {};
let currentCity = { ...HARBIN_CITY };
let mode = 'viewer';
let selectedArea = '全部';
let panelOpen = false;
let syncing = false;
let syncResolver = null;
let mapBackend = null;
let submitting = false;

window.__onRemoteMarkers = (json, error) => {
  if (syncResolver) syncResolver(json, error);
};

/* ---------- 坐标与区域工具 ---------- */

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}

function mercY(lat) {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}

function invMercY(y) {
  return (180 / Math.PI) * (2 * Math.atan(Math.exp(y)) - Math.PI / 2);
}

const MERC_N = mercY(MAP_BOUNDS.north);
const MERC_S = mercY(MAP_BOUNDS.south);

function pixelToGeo(x, y) {
  const px = Number(x);
  const py = Number(y);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  const lng = MAP_BOUNDS.west + (px / MAP_WIDTH) * (MAP_BOUNDS.east - MAP_BOUNDS.west);
  const m = MERC_N - (py / MAP_HEIGHT) * (MERC_N - MERC_S);
  return { lng: round6(lng), lat: round6(invMercY(m)) };
}

function toGeo(marker) {
  if (!marker || typeof marker !== 'object') return null;
  const lng = Number(marker.lng);
  const lat = Number(marker.lat);
  if (Number.isFinite(lng) && Number.isFinite(lat)) return { lng: round6(lng), lat: round6(lat) };
  if (Number.isFinite(Number(marker.x)) && Number.isFinite(Number(marker.y))) {
    return pixelToGeo(marker.x, marker.y);
  }
  return null;
}

function isGeoWithinChina(geo) {
  if (!geo) return false;
  return geo.lng >= 73 && geo.lng <= 136 && geo.lat >= 3 && geo.lat <= 54;
}

function sanitizeArea(value) {
  return typeof value === 'string' ? value.trim().slice(0, 20) : '';
}

function sanitizeCityName(value) {
  const name = typeof value === 'string' ? value.trim().slice(0, 20) : '';
  return name || '哈尔滨市';
}

function sanitizeAdcode(value, cityName) {
  const code = typeof value === 'string' ? value.trim().replace(/[^0-9]/g, '').slice(0, 12) : '';
  if (code) return code;
  if (MUNICIPALITIES[cityName]) return MUNICIPALITIES[cityName];
  if (cityName === HARBIN_CITY.name) return HARBIN_CITY.adcode;
  return '';
}

function cityFromGeocode(component) {
  if (!component) return null;
  const district = typeof component.district === 'string' ? component.district : '';
  const districtAdcode = component.adcode ? String(component.adcode).replace(/[^0-9]/g, '') : '';
  let cityName = '';
  let adcode = '';
  if (typeof component.province === 'string' && MUNICIPALITIES[component.province]) {
    cityName = component.province;
    adcode = MUNICIPALITIES[cityName];
  } else {
    cityName = typeof component.city === 'string' && component.city ? component.city : '';
    if (!cityName && typeof component.province === 'string') cityName = component.province;
    if (districtAdcode.length >= 4) adcode = districtAdcode.slice(0, 4) + '00';
  }
  if (!cityName) return null;
  return { name: cityName, adcode: sanitizeAdcode(adcode, cityName), area: district };
}

function sameCity(a, b) {
  if (!a || !b) return false;
  if (a.adcode && b.adcode) return String(a.adcode) === String(b.adcode);
  return (a.name || '') === (b.name || '');
}

function markerMatchesCity(marker) {
  return sameCity({ name: marker.city, adcode: marker.adcode }, currentCity);
}

function loadCurrentCity() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CITY_STORAGE_KEY) || 'null');
    if (parsed && typeof parsed.name === 'string' && parsed.name) {
      currentCity = {
        name: sanitizeCityName(parsed.name),
        adcode: sanitizeAdcode(parsed.adcode, sanitizeCityName(parsed.name)),
      };
      return;
    }
  } catch {
    /* ignore */
  }
  currentCity = { ...HARBIN_CITY };
}

function saveCurrentCity() {
  try {
    localStorage.setItem(CITY_STORAGE_KEY, JSON.stringify(currentCity));
  } catch {
    return;
  }
}

function guessArea(geo) {
  if (!geo) return '其他';
  let best = '其他';
  let bestDist = Infinity;
  for (const center of DISTRICT_CENTERS) {
    const dx = (geo.lng - center.lng) * 0.7;
    const dy = geo.lat - center.lat;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = center.name;
    }
  }
  return best;
}

function normalizeArea(value) {
  return sanitizeArea(value);
}

/* ---------- 通用工具 ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function hashString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function randomHex(bytes) {
  let out = '';
  if (window.crypto && window.crypto.getRandomValues) {
    const arr = new Uint8Array(bytes);
    window.crypto.getRandomValues(arr);
    out = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    for (let i = 0; i < bytes; i++) out += Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
  }
  return out;
}

function getDeviceId() {
  let id = '';
  try {
    id = localStorage.getItem(DEVICE_STORAGE_KEY) || '';
  } catch {
    id = '';
  }
  if (!id) {
    id = `dev-${randomHex(4)}`;
    try {
      localStorage.setItem(DEVICE_STORAGE_KEY, id);
    } catch {
      return id;
    }
  }
  return id.replace(/[^a-zA-Z0-9_-]/g, '');
}

function formatStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || '');
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function bytesToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/* ---------- 本地数据存取 ---------- */

function normalizeStoredMarker(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = Number(raw.id);
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const category = raw.category === 'food' || raw.category === 'fun' ? raw.category : null;
  if (!Number.isFinite(id) || !name || !category) return null;
  const geo = toGeo(raw);
  if (!isGeoWithinChina(geo)) return null;
  const city = sanitizeCityName(raw.city);
  const marker = {
    id: Math.round(id),
    name,
    note: typeof raw.note === 'string' ? raw.note : '',
    category,
    author: typeof raw.author === 'string' ? raw.author : '',
    city,
    adcode: sanitizeAdcode(raw.adcode, city),
    area: sanitizeArea(raw.area),
    lng: geo.lng,
    lat: geo.lat,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
  };
  if (raw.localOnly === true) marker.localOnly = true;
  return marker;
}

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
    const list = Array.isArray(parsed) ? parsed.map(normalizeStoredMarker).filter(Boolean) : [];
    const seen = new Set();
    markers = list.filter((m) => {
      if (seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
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

function normalizePendingEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.action === 'delete') return { action: 'delete' };
  if (entry.action === 'update' || entry.name !== undefined) {
    return {
      action: 'update',
      name: typeof entry.name === 'string' ? entry.name : '',
      category: entry.category === 'fun' ? 'fun' : 'food',
      author: typeof entry.author === 'string' ? entry.author : '',
      note: typeof entry.note === 'string' ? entry.note : '',
      area: normalizeArea(entry.area),
    };
  }
  return null;
}

function loadPendingChanges() {
  pendingChanges = {};
  try {
    const rawNew = localStorage.getItem(PENDING_CHANGES_KEY);
    if (rawNew) {
      const parsed = JSON.parse(rawNew);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [key, entry] of Object.entries(parsed)) {
          const normalized = normalizePendingEntry(entry);
          if (normalized) pendingChanges[key] = normalized;
        }
      }
    } else {
      const rawLegacy = localStorage.getItem(LEGACY_PENDING_KEY);
      if (rawLegacy) {
        const parsed = JSON.parse(rawLegacy);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [key, entry] of Object.entries(parsed)) {
            const normalized = normalizePendingEntry({ ...entry, action: 'update' });
            if (normalized) pendingChanges[key] = normalized;
          }
          savePendingChanges();
          try {
            localStorage.removeItem(LEGACY_PENDING_KEY);
          } catch {
            /* ignore */
          }
        }
      }
    }
  } catch {
    pendingChanges = {};
  }
}

function savePendingChanges() {
  try {
    localStorage.setItem(PENDING_CHANGES_KEY, JSON.stringify(pendingChanges));
  } catch {
    return;
  }
}

function loadMode() {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    mode = saved === 'contributor' ? 'contributor' : 'viewer';
  } catch {
    mode = 'viewer';
  }
}

function saveMode() {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    return;
  }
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

function loadLastSubmission() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LAST_SUBMISSION_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveLastSubmission(info) {
  try {
    if (info) localStorage.setItem(LAST_SUBMISSION_KEY, JSON.stringify(info));
    else localStorage.removeItem(LAST_SUBMISSION_KEY);
  } catch {
    return;
  }
}

function pendingDrafts() {
  return markers.filter((m) => m.localOnly === true);
}

function pendingUpdates() {
  return markers
    .filter((m) => !m.localOnly && pendingChanges[String(m.id)] && pendingChanges[String(m.id)].action === 'update')
    .map((m) => ({ marker: m, change: pendingChanges[String(m.id)] }));
}

function pendingDeletes() {
  return markers
    .filter((m) => !m.localOnly && pendingChanges[String(m.id)] && pendingChanges[String(m.id)].action === 'delete')
    .map((m) => ({ marker: m, change: pendingChanges[String(m.id)] }));
}

function pendingCount() {
  return pendingDrafts().length + pendingUpdates().length + pendingDeletes().length;
}

/* ---------- 提交内容构建 ---------- */

function buildSubmissionItems() {
  const items = [];
  for (const marker of markers) {
    if (marker.localOnly === true) {
      items.push({
        action: 'add',
        clientId: Number(marker.id),
        marker: {
          name: marker.name,
          note: marker.note || '',
          category: marker.category,
          author: marker.author || '',
          city: marker.city || '哈尔滨市',
          adcode: marker.adcode || sanitizeAdcode(marker.adcode, marker.city || '哈尔滨市'),
          area: marker.area || '',
          lng: marker.lng,
          lat: marker.lat,
          createdAt: marker.createdAt,
        },
      });
    }
  }
  for (const marker of markers) {
    if (marker.localOnly === true) continue;
    const change = pendingChanges[String(marker.id)];
    if (!change) continue;
    if (change.action === 'update') {
      items.push({
        action: 'update',
        id: Number(marker.id),
        marker: {
          id: Number(marker.id),
          name: change.name,
          note: change.note || '',
          category: change.category,
          author: change.author || '',
          city: marker.city || '哈尔滨市',
          adcode: marker.adcode || '',
          area: change.area || '',
          lng: marker.lng,
          lat: marker.lat,
          createdAt: marker.createdAt,
        },
      });
    } else if (change.action === 'delete') {
      items.push({
        action: 'delete',
        id: Number(marker.id),
        marker: {
          id: Number(marker.id),
          name: marker.name,
          note: marker.note || '',
          category: marker.category,
          author: marker.author || '',
          city: marker.city || '哈尔滨市',
          adcode: marker.adcode || '',
          area: marker.area || '',
          lng: marker.lng,
          lat: marker.lat,
        },
      });
    }
  }
  return items;
}

function buildLegacySnapshot() {
  return markers.map((marker) => {
    const base = {
      id: Number(marker.id),
      name: marker.name,
      note: marker.note || '',
      category: marker.category,
      author: marker.author || '',
      city: marker.city || '哈尔滨市',
      adcode: marker.adcode || '',
      area: marker.area || '',
      lng: marker.lng,
      lat: marker.lat,
      createdAt: marker.createdAt,
    };
    const change = marker.localOnly ? null : pendingChanges[String(marker.id)];
    if (change && change.action === 'update') {
      return {
        ...base,
        name: change.name,
        note: change.note || '',
        category: change.category,
        author: change.author || '',
        area: change.area || '',
      };
    }
    return base;
  });
}

function currentPendingSignature() {
  const items = buildSubmissionItems();
  if (!items.length) return null;
  return hashString(JSON.stringify(items));
}

function buildSubmissionPayload() {
  const items = buildSubmissionItems();
  if (!items.length) return null;
  const now = new Date();
  const author = (loadAuthor() || '匿名').trim();
  const deviceId = getDeviceId();
  const payload = {
    format: 'harbin-food-map-submission',
    version: 2,
    submissionId: `sub-${formatStamp(now)}-${randomHex(4)}`,
    author,
    deviceId,
    createdAt: now.toISOString(),
    baseVersion: hashString(JSON.stringify(loadSyncBase())),
    items,
    markers: buildLegacySnapshot(),
  };
  return { payload, items, author, deviceId, now };
}

/* ---------- 状态提示与面板 ---------- */

function showStatus(text, isError = false) {
  const hint = document.getElementById('status-hint');
  if (!hint) return;
  hint.hidden = false;
  hint.textContent = text;
  hint.className = isError ? 'status-hint status-hint-error' : 'status-hint';
  if (!panelOpen) setPanelOpen(true);
}

function setPanelOpen(open) {
  panelOpen = open;
  const panel = document.getElementById('panel');
  if (panel) panel.classList.toggle('collapsed', !open);
  const toggleText = document.getElementById('panel-toggle-text');
  if (toggleText) toggleText.textContent = open ? '收起' : '展开';
  try {
    localStorage.setItem(PANEL_STORAGE_KEY, open ? '1' : '0');
  } catch {
    return;
  }
}

function updatePendingBadge() {
  const btn = document.getElementById('pending-btn');
  if (btn) btn.textContent = `待提交 (${pendingCount()})`;
}

function updateModeUi() {
  const viewerBtn = document.getElementById('mode-viewer');
  const contributorBtn = document.getElementById('mode-contributor');
  if (viewerBtn) viewerBtn.classList.toggle('active', mode === 'viewer');
  if (contributorBtn) contributorBtn.classList.toggle('active', mode === 'contributor');
  const badge = document.getElementById('mode-badge');
  if (badge) {
    badge.textContent = mode === 'contributor' ? '添加者' : '使用者';
    badge.className = mode === 'contributor' ? 'mode-badge contributor' : 'mode-badge';
  }
  const hint = document.getElementById('panel-hint');
  if (hint) {
    hint.textContent =
      mode === 'contributor'
        ? '点击地图添加标记；修改/删除建议会进入「待提交」，提交后由管理员同意'
        : '当前为使用者模式（只读）：可浏览、筛选、同步内容';
  }
  const pendingBtn = document.getElementById('pending-btn');
  if (pendingBtn) pendingBtn.hidden = mode !== 'contributor';
  updatePendingBadge();
}

/* ---------- 底部弹层 ---------- */

function openSheet(contentNode) {
  const overlay = document.getElementById('sheet-overlay');
  const sheet = document.getElementById('sheet');
  sheet.textContent = '';
  sheet.appendChild(el('div', 'sheet-grip'));
  sheet.appendChild(contentNode);
  sheet.scrollTop = 0;
  overlay.hidden = false;
}

function closeSheet() {
  const overlay = document.getElementById('sheet-overlay');
  const sheet = document.getElementById('sheet');
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
  if (overlay) overlay.hidden = true;
  if (sheet) sheet.textContent = '';
}

function createSheetHead(title) {
  const head = el('div', 'sheet-head');
  head.appendChild(el('h2', 'sheet-title', title));
  const closeBtn = el('button', 'sheet-close', '收起');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', '收起');
  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    closeSheet();
  });
  head.appendChild(closeBtn);
  return head;
}

function findMarker(id) {
  return markers.find((m) => Number(m.id) === Number(id)) || null;
}

function matchesAreaFilter(marker) {
  if (!markerMatchesCity(marker)) return false;
  if (selectedArea === '全部') return true;
  if (selectedArea === '未分区') return !marker.area;
  return marker.area === selectedArea;
}

/* ---------- 地图后端（与之前一致） ---------- */

function loadAmapScript(config) {
  return new Promise((resolve, reject) => {
    if (window.AMap && window.AMap.Map) return resolve();
    window._AMapSecurityConfig = { securityJsCode: config.securityJsCode };
    const script = document.createElement('script');
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.key)}&plugin=AMap.Geocoder,AMap.DistrictSearch,AMap.CitySearch`;
    script.async = true;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      script.remove();
      reject(new Error('AMap load timeout'));
    }, 8000);
    script.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (window.AMap && window.AMap.Map) resolve();
      else reject(new Error('AMap unavailable'));
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('AMap load error'));
    };
    document.head.appendChild(script);
  });
}

function createAmapBackend() {
  const amap = new AMap.Map('map', {
    zoom: 13.2,
    center: AMAP_CENTER,
    viewMode: '2D',
    resizeEnable: true,
    mapStyle: 'amap://styles/normal',
  });
  const markerObjs = new Map();
  let clickHandler = null;
  let markerClickHandler = null;
  amap.on('click', (event) => {
    if (!clickHandler) return;
    const lnglat = event.lnglat;
    clickHandler({ lng: round6(lnglat.getLng()), lat: round6(lnglat.getLat()) });
  });
  let geocoder = null;
  let districtSearch = null;
  let citySearch = null;
  try {
    geocoder = new AMap.Geocoder({ radius: 500, extensions: 'base' });
  } catch {
    geocoder = null;
  }
  try {
    districtSearch = new AMap.DistrictSearch({ extensions: 'base', subdistrict: 0, level: 'city' });
  } catch {
    districtSearch = null;
  }
  try {
    citySearch = new AMap.CitySearch();
  } catch {
    citySearch = null;
  }
  function searchCity(query) {
    return new Promise((resolve) => {
      if (!districtSearch || !query) return resolve([]);
      try {
        districtSearch.search(query, (status, result) => {
          if (status === 'complete' && result && Array.isArray(result.districtList)) {
            const list = result.districtList
              .filter((d) => d && d.name)
              .map((d) => ({
                name: d.name,
                adcode: sanitizeAdcode(d.adcode, d.name),
                center: d.center ? [d.center.lng, d.center.lat] : Array.isArray(d.center) ? d.center : null,
              }));
            return resolve(list);
          }
          resolve([]);
        });
      } catch {
        resolve([]);
      }
    });
  }
  return {
    kind: 'amap',
    setMarkers(list, onMarkerClick) {
      markerClickHandler = onMarkerClick;
      amap.clearMap();
      markerObjs.clear();
      for (const marker of list) {
        const content = `<div class="pin-wrap"><div class="pin pin-${marker.category}"></div></div>`;
        const amapMarker = new AMap.Marker({
          position: [marker.lng, marker.lat],
          content,
          anchor: 'bottom-center',
          title: marker.name,
          zIndex: 120,
        });
        amapMarker.on('click', () => {
          if (markerClickHandler) markerClickHandler(marker);
        });
        amap.add(amapMarker);
        markerObjs.set(Number(marker.id), amapMarker);
      }
    },
    onMapClick(handler) {
      clickHandler = handler;
    },
    reverseGeocode(geo) {
      return new Promise((resolve) => {
        if (!geocoder) return resolve(null);
        try {
          geocoder.getAddress([geo.lng, geo.lat], (status, result) => {
            if (status === 'complete' && result && result.regeocode && result.regeocode.addressComponent) {
              return resolve(cityFromGeocode(result.regeocode.addressComponent));
            }
            resolve(null);
          });
        } catch {
          resolve(null);
        }
      });
    },
    locateCity() {
      return new Promise((resolve) => {
        if (!citySearch) return resolve(null);
        try {
          citySearch.getLocalCity((status, result) => {
            if (status === 'complete' && result && result.city) {
              const name = sanitizeCityName(result.city);
              return resolve({ name, adcode: sanitizeAdcode(result.adcode, name) });
            }
            resolve(null);
          });
        } catch {
          resolve(null);
        }
      });
    },
    searchCity,
    setCityView(city) {
      if (Array.isArray(city.center) && city.center.length === 2) {
        try {
          amap.setZoomAndCenter(12, city.center);
          return Promise.resolve(true);
        } catch {
          /* fallthrough */
        }
      }
      return searchCity(city.adcode || city.name).then((list) => {
        const hit = list.find((item) => item.adcode && item.adcode === city.adcode) || list[0];
        if (hit && Array.isArray(hit.center) && hit.center.length === 2) {
          try {
            amap.setZoomAndCenter(12, hit.center);
            return true;
          } catch {
            /* fallthrough */
          }
        }
        try {
          amap.setCity(city.adcode || city.name);
        } catch {
          /* ignore */
        }
        return false;
      });
    },
    supportsCity() {
      return true;
    },
  };
}

function createLeafletBackend() {
  const bounds = L.latLngBounds([MAP_BOUNDS.south, MAP_BOUNDS.west], [MAP_BOUNDS.north, MAP_BOUNDS.east]);
  const map = L.map('map', {
    center: [AMAP_CENTER[1], AMAP_CENTER[0]],
    zoom: 13,
    minZoom: 11,
    maxZoom: 17,
    zoomSnap: 0.25,
    maxBounds: bounds.pad(0.2),
    maxBoundsViscosity: 0.8,
  });
  L.imageOverlay('assets/harbin-map.jpg', bounds, { alt: '哈尔滨离线地图' }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('离线底图 © 高德地图');

  let initialized = false;
  function syncView() {
    map.invalidateSize();
    const size = map.getSize();
    if (!size.x || !size.y) return;
    const fitZoom = map.getBoundsZoom(bounds);
    if (!Number.isFinite(fitZoom)) return;
    map.setMinZoom(fitZoom);
    if (!initialized) {
      const initialZoom = Math.min(map.getMaxZoom(), fitZoom + 1);
      map.setView([AMAP_CENTER[1], AMAP_CENTER[0]], initialZoom, { animate: false });
      initialized = true;
    } else if (map.getZoom() < fitZoom) {
      map.setView(map.getCenter(), fitZoom, { animate: false });
    }
  }
  syncView();
  new ResizeObserver(syncView).observe(document.getElementById('map'));

  const layers = new Map();
  let clickHandler = null;
  let markerClickHandler = null;
  map.on('click', (event) => {
    if (!clickHandler) return;
    clickHandler({ lng: round6(event.latlng.lng), lat: round6(event.latlng.lat) });
  });
  return {
    kind: 'leaflet',
    setMarkers(list, onMarkerClick) {
      markerClickHandler = onMarkerClick;
      for (const layer of layers.values()) map.removeLayer(layer);
      layers.clear();
      for (const marker of list) {
        const icon = L.divIcon({
          className: 'pin-icon',
          html: `<div class="pin pin-${marker.category}"></div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 31],
        });
        const layer = L.marker([marker.lat, marker.lng], { icon }).addTo(map);
        layer.on('click', () => {
          if (markerClickHandler) markerClickHandler(marker);
        });
        layers.set(Number(marker.id), layer);
      }
    },
    onMapClick(handler) {
      clickHandler = handler;
    },
    reverseGeocode(geo) {
      return Promise.resolve({ name: HARBIN_CITY.name, adcode: HARBIN_CITY.adcode, area: guessArea(geo) });
    },
    supportsCity(cityName, cityAdcode) {
      return sameCity({ name: cityName, adcode: cityAdcode }, HARBIN_CITY);
    },
  };
}

async function initMapBackend() {
  const config = window.__AMAP_CONFIG__;
  if (config && typeof config.key === 'string' && config.key && typeof config.securityJsCode === 'string' && config.securityJsCode) {
    try {
      await loadAmapScript(config);
      mapBackend = createAmapBackend();
      return;
    } catch {
      mapBackend = null;
    }
  }
  mapBackend = createLeafletBackend();
  showStatus('未获取到高德在线地图，当前使用离线底图');
}

/* ---------- 标记渲染与区域筛选 ---------- */

function renderAreaFilters() {
  const container = document.getElementById('area-filter');
  if (!container) return;
  const cityMarkers = markers.filter(markerMatchesCity);
  const counts = new Map();
  for (const marker of cityMarkers) {
    const key = marker.area || '未分区';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const options = [{ name: '全部', count: cityMarkers.length }];
  const areas = [...counts.keys()].filter((k) => k !== '未分区').sort((a, b) => a.localeCompare(b, 'zh-CN'));
  for (const area of areas) options.push({ name: area, count: counts.get(area) });
  if (counts.has('未分区')) options.push({ name: '未分区', count: counts.get('未分区') });
  if (!options.some((o) => o.name === selectedArea)) selectedArea = '全部';

  container.textContent = '';
  for (const option of options) {
    const chip = el('button', option.name === selectedArea ? 'chip active' : 'chip', `${option.name} ${option.count}`);
    chip.type = 'button';
    chip.addEventListener('click', () => {
      selectedArea = option.name;
      renderMarkers();
    });
    container.appendChild(chip);
  }
}

function visibleMarkers() {
  return markers.filter(matchesAreaFilter);
}

function renderMarkers() {
  renderAreaFilters();
  updatePendingBadge();
  if (!mapBackend) return;
  mapBackend.setMarkers(visibleMarkers(), (marker) => openInfoSheet(Number(marker.id)));
}

/* ---------- 弹层：信息 / 待提交 / 表单 / 确认 ---------- */

function openInfoSheet(markerId) {
  const marker = findMarker(markerId);
  if (!marker) return;
  const change = marker.localOnly ? null : pendingChanges[String(marker.id)];

  const wrap = el('div', 'marker-info');
  wrap.appendChild(createSheetHead('标记详情'));
  wrap.appendChild(el('p', 'info-title', marker.name));

  const tags = el('div', 'info-tags');
  tags.appendChild(el('span', `badge badge-${marker.category}`, CATEGORY_LABEL[marker.category] ?? marker.category));
  if (marker.localOnly) tags.appendChild(el('span', 'tag tag-draft', '草稿 · 待提交新增'));
  else if (change && change.action === 'update') tags.appendChild(el('span', 'tag tag-review', '待同意修改'));
  else if (change && change.action === 'delete') tags.appendChild(el('span', 'tag tag-review', '待同意删除'));
  else tags.appendChild(el('span', 'tag', '已发布'));
  wrap.appendChild(tags);

  const cityLine = el('p', 'info-meta');
  cityLine.append(el('span', 'meta-label', '城市：'), marker.city || '哈尔滨市');
  wrap.appendChild(cityLine);
  const areaLine = el('p', 'info-meta');
  areaLine.append(el('span', 'meta-label', '区域：'), marker.area || '未分区');
  wrap.appendChild(areaLine);
  const authorLine = el('p', 'info-meta');
  authorLine.append(el('span', 'meta-label', '添加人：'), marker.author || '未填写');
  wrap.appendChild(authorLine);
  if (marker.note) wrap.appendChild(el('p', 'info-note', marker.note));

  const actions = el('div', 'sheet-actions');
  if (mode === 'contributor') {
    if (marker.localOnly) {
      const editBtn = el('button', 'btn btn-secondary', '编辑');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openEditDraftSheet(marker.id));
      const deleteBtn = el('button', 'btn btn-danger', '删除');
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', () => openDeleteConfirmSheet(marker.id));
      actions.append(editBtn, deleteBtn);
    } else if (change && change.action === 'delete') {
      const withdrawBtn = el('button', 'btn btn-secondary', '撤回删除建议');
      withdrawBtn.type = 'button';
      withdrawBtn.addEventListener('click', () => withdrawChange(marker.id));
      actions.appendChild(withdrawBtn);
    } else if (change && change.action === 'update') {
      const editBtn = el('button', 'btn btn-primary', '编辑建议');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openSuggestionSheet(marker.id));
      const withdrawBtn = el('button', 'btn btn-secondary', '撤回建议');
      withdrawBtn.type = 'button';
      withdrawBtn.addEventListener('click', () => withdrawChange(marker.id));
      const deleteBtn = el('button', 'btn btn-danger', '建议删除');
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', () => openDeleteSuggestionConfirm(marker.id));
      actions.append(editBtn, withdrawBtn, deleteBtn);
    } else {
      const suggestBtn = el('button', 'btn btn-primary', '提交修改建议');
      suggestBtn.type = 'button';
      suggestBtn.addEventListener('click', () => openSuggestionSheet(marker.id));
      const deleteBtn = el('button', 'btn btn-secondary', '建议删除');
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', () => openDeleteSuggestionConfirm(marker.id));
      actions.append(suggestBtn, deleteBtn);
    }
  } else {
    const closeBtn = el('button', 'btn btn-cancel', '关闭');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeSheet);
    actions.appendChild(closeBtn);
  }
  wrap.appendChild(actions);
  openSheet(wrap);
}

function openPendingSheet() {
  const wrap = el('div', 'pending-sheet');
  wrap.appendChild(createSheetHead('待提交改动'));

  const drafts = pendingDrafts();
  const updates = pendingUpdates();
  const deletes = pendingDeletes();
  const total = drafts.length + updates.length + deletes.length;

  if (!total) {
    wrap.appendChild(
      el('p', 'pending-empty', '还没有待提交的改动。\n添加标记、对已发布标记提交修改建议或删除建议后，会出现在这里。')
    );
  } else {
    const list = el('ul', 'pending-list');
    for (const marker of drafts) {
      const li = el('li', 'pending-item');
      const main = el('div', 'pending-main');
      const row = el('div', 'pending-row');
      row.append(el('span', 'badge-action badge-add', '新增'), el('span', 'pending-title', marker.name));
      main.appendChild(row);
      main.appendChild(el('div', 'pending-sub', `城市：${marker.city || '哈尔滨市'} · 分类：${CATEGORY_LABEL[marker.category]} · 区域：${marker.area || '未分区'}${marker.note ? ' · ' + marker.note : ''}`));
      const actions = el('div', 'pending-actions');
      const editBtn = el('button', 'mini-btn', '编辑');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openEditDraftSheet(marker.id));
      const delBtn = el('button', 'mini-btn mini-btn-danger', '删除');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => openDeleteConfirmSheet(marker.id));
      actions.append(editBtn, delBtn);
      li.append(main, actions);
      list.appendChild(li);
    }
    for (const { marker, change } of updates) {
      const li = el('li', 'pending-item');
      const main = el('div', 'pending-main');
      const row = el('div', 'pending-row');
      row.append(el('span', 'badge-action badge-update', '修改'), el('span', 'pending-title', marker.name));
      main.appendChild(row);
      const parts = [];
      if (change.name !== marker.name) parts.push(`名称 → ${change.name}`);
      if (change.category !== marker.category) parts.push(`分类 → ${CATEGORY_LABEL[change.category]}`);
      if ((change.area || '') !== (marker.area || '')) parts.push(`区域 → ${change.area || '未分区'}`);
      if ((change.author || '') !== (marker.author || '')) parts.push(`添加人 → ${change.author || '未填写'}`);
      if ((change.note || '') !== (marker.note || '')) parts.push('备注已修改');
      main.appendChild(el('div', 'pending-sub', parts.length ? parts.join('；') : '已提交修改建议'));
      const actions = el('div', 'pending-actions');
      const editBtn = el('button', 'mini-btn', '编辑');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => openSuggestionSheet(marker.id));
      const withdrawBtn = el('button', 'mini-btn mini-btn-danger', '撤回');
      withdrawBtn.type = 'button';
      withdrawBtn.addEventListener('click', () => withdrawChange(marker.id, true));
      actions.append(editBtn, withdrawBtn);
      li.append(main, actions);
      list.appendChild(li);
    }
    for (const { marker } of deletes) {
      const li = el('li', 'pending-item');
      const main = el('div', 'pending-main');
      const row = el('div', 'pending-row');
      row.append(el('span', 'badge-action badge-delete', '删除'), el('span', 'pending-title', marker.name));
      main.appendChild(row);
      main.appendChild(el('div', 'pending-sub', '建议管理员删除该已发布标记'));
      const actions = el('div', 'pending-actions');
      const withdrawBtn = el('button', 'mini-btn', '撤回');
      withdrawBtn.type = 'button';
      withdrawBtn.addEventListener('click', () => withdrawChange(marker.id, true));
      actions.appendChild(withdrawBtn);
      li.append(main, actions);
      list.appendChild(li);
    }
    wrap.appendChild(list);
  }

  const lastSubmission = loadLastSubmission();
  if (lastSubmission) {
    const signature = currentPendingSignature();
    let statusText = `已于 ${formatTime(lastSubmission.submittedAt)} 提交 ${lastSubmission.itemCount} 项到 GitHub，等待管理员同意`;
    if (!signature) statusText = `上次提交（${formatTime(lastSubmission.submittedAt)}）已全部处理完成`;
    else if (signature !== lastSubmission.signature) statusText = `上次提交（${formatTime(lastSubmission.submittedAt)}，${lastSubmission.itemCount} 项）之后有新修改，可重新提交更新`;
    wrap.appendChild(el('p', 'pending-status', statusText));
  }

  const actions = el('div', 'sheet-actions');
  const githubBtn = el('button', 'btn btn-primary', submitting ? '正在提交…' : submitButtonLabel());
  githubBtn.type = 'button';
  githubBtn.id = 'submit-github-btn';
  githubBtn.disabled = total === 0 || submitting;
  githubBtn.addEventListener('click', submitToGitHub);
  const exportBtn = el('button', 'btn btn-secondary', '导出文件（备用）');
  exportBtn.type = 'button';
  exportBtn.id = 'export-fallback-btn';
  exportBtn.disabled = total === 0 || submitting;
  exportBtn.addEventListener('click', exportSubmission);
  actions.append(githubBtn, exportBtn);
  wrap.appendChild(actions);
  openSheet(wrap);
}

function buildFormSheet({ title, initial = {}, submitText = '保存', onSubmit }) {
  const wrap = el('div', 'marker-form');
  wrap.appendChild(createSheetHead(title));

  const form = el('form');
  form.noValidate = true;

  const nameField = el('div', 'field');
  nameField.appendChild(el('label', '', '名称'));
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.name = 'name';
  nameInput.maxLength = 40;
  nameInput.placeholder = '例如：老厨家锅包肉';
  nameInput.value = initial.name || '';
  nameField.appendChild(nameInput);
  form.appendChild(nameField);

  const categoryField = el('div', 'field');
  categoryField.appendChild(el('span', 'field-label', '分类'));
  const categoryGroup = el('div', 'category-group');
  for (const value of ['food', 'fun']) {
    const option = el('label', 'category-option');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'category';
    input.value = value;
    input.checked = (initial.category || 'food') === value;
    option.append(input, el('span', '', CATEGORY_LABEL[value]));
    categoryGroup.appendChild(option);
  }
  categoryField.appendChild(categoryGroup);
  form.appendChild(categoryField);

  const areaField = el('div', 'field');
  areaField.appendChild(el('label', '', '区域（区/县）'));
  const areaInput = document.createElement('input');
  areaInput.type = 'text';
  areaInput.name = 'area';
  areaInput.maxLength = 20;
  areaInput.placeholder = '例如：道里区（自动识别，可修改）';
  areaInput.value = sanitizeArea(initial.area);
  areaInput.setAttribute('list', 'area-suggestions');
  const areaList = document.createElement('datalist');
  areaList.id = 'area-suggestions';
  const suggestions = new Set();
  for (const marker of markers) {
    if (markerMatchesCity(marker) && marker.area) suggestions.add(marker.area);
  }
  if (currentCity.name === HARBIN_CITY.name) {
    for (const area of AREAS) suggestions.add(area);
  }
  for (const area of suggestions) {
    const option = document.createElement('option');
    option.value = area;
    areaList.appendChild(option);
  }
  areaField.append(areaInput, areaList);
  form.appendChild(areaField);

  const authorField = el('div', 'field');
  authorField.appendChild(el('label', '', '添加人'));
  const authorInput = document.createElement('input');
  authorInput.type = 'text';
  authorInput.name = 'author';
  authorInput.maxLength = 20;
  authorInput.placeholder = '填写你的姓名（选填）';
  authorInput.value = initial.author || '';
  authorField.appendChild(authorInput);
  form.appendChild(authorField);

  const noteField = el('div', 'field');
  noteField.appendChild(el('label', '', '备注'));
  const noteInput = document.createElement('textarea');
  noteInput.name = 'note';
  noteInput.rows = 3;
  noteInput.maxLength = 200;
  noteInput.placeholder = '推荐菜、人均、营业时间……（选填）';
  noteInput.value = initial.note || '';
  noteField.appendChild(noteInput);
  form.appendChild(noteField);

  const errorEl = el('p', 'form-error', '');
  errorEl.hidden = true;
  form.appendChild(errorEl);

  const actions = el('div', 'sheet-actions');
  const cancelBtn = el('button', 'btn btn-cancel', '取消');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeSheet);
  const saveBtn = el('button', 'btn btn-primary', submitText);
  saveBtn.type = 'submit';
  actions.append(cancelBtn, saveBtn);
  form.appendChild(actions);
  wrap.appendChild(form);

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
    const payload = {
      name,
      category,
      area: sanitizeArea(areaInput.value),
      author: authorInput.value.trim(),
      note: noteInput.value.trim(),
    };
    saveBtn.disabled = true;
    saveBtn.textContent = '保存中…';
    try {
      await onSubmit(payload);
    } catch (err) {
      errorEl.textContent = (err && err.message) || '保存失败，请重试';
      errorEl.hidden = false;
      saveBtn.disabled = false;
      saveBtn.textContent = submitText;
    }
  });

  return { element: wrap, areaInput };
}

function openAddSheet(geo) {
  let areaTouched = false;
  let resolvedCity = { ...currentCity };
  const initialArea = mapBackend && mapBackend.kind !== 'amap' ? guessArea(geo) : '';
  const { element, areaInput } = buildFormSheet({
    title: '添加标记',
    initial: { area: initialArea, author: loadAuthor(), category: 'food' },
    submitText: '保存标记',
    onSubmit: async (payload) => {
      const city = sanitizeCityName(resolvedCity.name || currentCity.name);
      const created = {
        id: nextId(),
        ...payload,
        city,
        adcode: sanitizeAdcode(resolvedCity.adcode, city),
        area: sanitizeArea(payload.area),
        lng: geo.lng,
        lat: geo.lat,
        createdAt: new Date().toISOString(),
        localOnly: true,
      };
      if (!commit(markers.concat([created]))) throw new Error('保存失败，请重试');
      saveAuthor(payload.author);
      closeSheet();
      renderMarkers();
      showStatus(`已加入待提交（新增，${created.city}），当前待提交 ${pendingCount()} 项`);
    },
  });
  areaInput.addEventListener('input', () => {
    areaTouched = true;
  });
  openSheet(element);
  if (mapBackend && typeof mapBackend.reverseGeocode === 'function') {
    mapBackend
      .reverseGeocode(geo)
      .then((res) => {
        if (!res) return;
        if (res.name) {
          resolvedCity = {
            name: sanitizeCityName(res.name),
            adcode: sanitizeAdcode(res.adcode, sanitizeCityName(res.name)),
          };
        }
        if (!areaTouched && res.area && areaInput.value !== res.area) areaInput.value = sanitizeArea(res.area);
      })
      .catch(() => {});
  }
}

function openEditDraftSheet(markerId) {
  const marker = findMarker(markerId);
  if (!marker || !marker.localOnly) return;
  const { element } = buildFormSheet({
    title: '编辑草稿标记',
    initial: marker,
    submitText: '保存修改',
    onSubmit: async (payload) => {
      const nextList = markers.map((m) => (Number(m.id) === Number(marker.id) ? { ...m, ...payload } : m));
      if (!commit(nextList)) throw new Error('保存失败，请重试');
      closeSheet();
      renderMarkers();
      showStatus('草稿标记已更新');
    },
  });
  openSheet(element);
}

function openSuggestionSheet(markerId) {
  const marker = findMarker(markerId);
  if (!marker || marker.localOnly) return;
  const change = pendingChanges[String(marker.id)];
  const existing = change && change.action === 'update' ? change : {};
  const { element } = buildFormSheet({
    title: '提交修改建议',
    initial: { ...marker, ...existing },
    submitText: '保存建议',
    onSubmit: async (payload) => {
      pendingChanges[String(marker.id)] = { action: 'update', ...payload };
      savePendingChanges();
      saveAuthor(payload.author);
      closeSheet();
      renderMarkers();
      showStatus(`修改建议已加入待提交，当前待提交 ${pendingCount()} 项`);
    },
  });
  openSheet(element);
}

function openDeleteSuggestionConfirm(markerId) {
  const marker = findMarker(markerId);
  if (!marker || marker.localOnly) return;
  openConfirmSheet({
    title: '建议删除标记',
    message: `确定向管理员建议删除「${marker.name}」吗？管理员同意后才会正式删除。`,
    confirmText: '提交删除建议',
    onConfirm: () => {
      pendingChanges[String(marker.id)] = { action: 'delete' };
      savePendingChanges();
      renderMarkers();
      showStatus(`删除建议已加入待提交，当前待提交 ${pendingCount()} 项`);
    },
  });
}

function withdrawChange(markerId, reopenPending = false) {
  const key = String(markerId);
  if (!pendingChanges[key]) return;
  delete pendingChanges[key];
  savePendingChanges();
  renderMarkers();
  showStatus('已撤回该建议');
  if (reopenPending) openPendingSheet();
  else closeSheet();
}

function openDeleteConfirmSheet(markerId) {
  const marker = findMarker(markerId);
  if (!marker || !marker.localOnly) return;
  openConfirmSheet({
    title: '删除草稿',
    message: `确定删除草稿「${marker.name}」吗？删除后不可恢复。`,
    confirmText: '删除',
    danger: true,
    onConfirm: () => {
      const nextList = markers.filter((m) => Number(m.id) !== Number(marker.id));
      if (!commit(nextList)) {
        showStatus('删除失败，请重试', true);
        return;
      }
      renderMarkers();
      showStatus(`草稿已删除，当前待提交 ${pendingCount()} 项`);
    },
  });
}

function openConfirmSheet({ title, message, confirmText = '确定', danger = false, onConfirm }) {
  const wrap = el('div', 'confirm-box');
  wrap.appendChild(createSheetHead(title));
  wrap.appendChild(el('p', 'confirm-text', message));
  const actions = el('div', 'sheet-actions');
  const cancelBtn = el('button', 'btn btn-cancel', '取消');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', closeSheet);
  const confirmBtn = el('button', danger ? 'btn btn-danger' : 'btn btn-primary', confirmText);
  confirmBtn.type = 'button';
  confirmBtn.addEventListener('click', () => {
    closeSheet();
    onConfirm();
  });
  actions.append(cancelBtn, confirmBtn);
  wrap.appendChild(actions);
  openSheet(wrap);
}

/* ---------- 模式切换 ---------- */

function applyMode(nextMode) {
  mode = nextMode;
  saveMode();
  updateModeUi();
  closeSheet();
  renderMarkers();
  showStatus(mode === 'contributor' ? '已切换到添加者模式：可添加标记、提交修改/删除建议' : '已切换到使用者模式（只读）');
}

function requestModeChange(nextMode) {
  if (mode === nextMode) return;
  if (nextMode === 'contributor') {
    openConfirmSheet({
      title: '切换到添加者模式',
      message: '添加者模式可以添加标记、对已发布标记提交修改或删除建议；所有改动需提交给管理员同意后才会发布。确定切换吗？',
      confirmText: '切换为添加者',
      onConfirm: () => applyMode('contributor'),
    });
  } else {
    applyMode('viewer');
  }
}

/* ---------- 城市切换 ---------- */

function updateCityUi() {
  const nameEl = document.getElementById('city-name');
  if (nameEl) nameEl.textContent = currentCity.name;
}

async function selectCity(city, notifyError) {
  const name = sanitizeCityName(city && city.name);
  const adcode = sanitizeAdcode(city && city.adcode, name);
  if (mapBackend && typeof mapBackend.supportsCity === 'function' && !mapBackend.supportsCity(name, adcode)) {
    const msg = '离线底图仅支持哈尔滨市，请联网后切换其他城市';
    if (typeof notifyError === 'function') notifyError(msg);
    else showStatus(msg, true);
    return false;
  }
  currentCity = { name, adcode };
  saveCurrentCity();
  updateCityUi();
  selectedArea = '全部';
  closeSheet();
  if (mapBackend && typeof mapBackend.setCityView === 'function') {
    try {
      await mapBackend.setCityView({ name, adcode, center: city.center });
    } catch {
      /* ignore */
    }
  }
  renderMarkers();
  showStatus(`已切换到 ${name}，只显示该城市的标记`);
  return true;
}

function openCitySheet() {
  const wrap = el('div', 'city-sheet');
  wrap.appendChild(createSheetHead('切换城市'));
  wrap.appendChild(el('p', 'info-meta', `当前城市：${currentCity.name}`));
  const online = mapBackend && mapBackend.kind === 'amap';
  wrap.appendChild(
    el(
      'p',
      'info-meta',
      online
        ? '可自动定位当前城市、搜索城市名或点选常用城市；哈尔滨支持离线底图，其他城市需联网。'
        : '当前为离线底图，仅支持哈尔滨市；联网后可自动定位/搜索切换其他城市。'
    )
  );
  const errorEl = el('p', 'form-error', '');
  errorEl.hidden = true;
  const reportErr = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  };

  const locateBtn = el('button', 'btn btn-secondary btn-block', online ? '自动定位当前城市' : '自动定位（需联网）');
  locateBtn.type = 'button';
  locateBtn.disabled = !online;
  locateBtn.addEventListener('click', async () => {
    if (!online || typeof mapBackend.locateCity !== 'function') return;
    errorEl.hidden = true;
    locateBtn.disabled = true;
    locateBtn.textContent = '定位中…';
    let res = null;
    try {
      res = await mapBackend.locateCity();
    } catch {
      res = null;
    }
    locateBtn.disabled = false;
    locateBtn.textContent = '自动定位当前城市';
    if (res && res.name) await selectCity(res, reportErr);
    else reportErr('自动定位失败，请手动搜索城市');
  });
  wrap.appendChild(locateBtn);

  const searchRow = el('div', 'city-search');
  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = '输入城市名，如 北京 / 长春';
  searchInput.maxLength = 20;
  const searchBtn = el('button', 'btn btn-primary', '搜索');
  searchBtn.type = 'button';
  searchBtn.disabled = !online;
  const resultsEl = el('div', 'city-results');
  resultsEl.hidden = true;

  const doSearch = async () => {
    errorEl.hidden = true;
    resultsEl.textContent = '';
    resultsEl.hidden = true;
    const query = searchInput.value.trim();
    if (!query) {
      reportErr('请输入城市名');
      return;
    }
    if (!online || typeof mapBackend.searchCity !== 'function') {
      reportErr('离线底图仅支持哈尔滨市，请联网后搜索其他城市');
      return;
    }
    searchBtn.disabled = true;
    searchBtn.textContent = '搜索中…';
    let list = [];
    try {
      list = await mapBackend.searchCity(query);
    } catch {
      list = [];
    }
    searchBtn.disabled = false;
    searchBtn.textContent = '搜索';
    const cities = (list || []).filter((c) => c && c.name);
    if (!cities.length) {
      reportErr('未找到匹配的城市');
      return;
    }
    resultsEl.hidden = false;
    for (const city of cities) {
      const btn = el('button', 'city-result', city.name + (city.adcode ? `（${city.adcode}）` : ''));
      btn.type = 'button';
      btn.addEventListener('click', () => selectCity(city, reportErr));
      resultsEl.appendChild(btn);
    }
  };
  searchBtn.addEventListener('click', doSearch);
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      doSearch();
    }
  });
  searchRow.append(searchInput, searchBtn);
  wrap.append(searchRow, resultsEl);

  wrap.appendChild(el('span', 'city-label', '常用城市'));
  const listEl = el('div', 'city-list');
  for (const city of POPULAR_CITIES) {
    const chip = el('button', sameCity(city, currentCity) ? 'city-chip active' : 'city-chip', city.name);
    chip.type = 'button';
    chip.addEventListener('click', () => selectCity(city, reportErr));
    listEl.appendChild(chip);
  }
  wrap.appendChild(listEl);
  wrap.appendChild(errorEl);
  openSheet(wrap);
}

/* ---------- 提交到 Gitee / GitHub / 导出兜底 ---------- */

function submitProvider() {
  if (giteeConfig && typeof giteeConfig.token === 'string' && giteeConfig.token) return 'gitee';
  if (githubConfig && typeof githubConfig.token === 'string' && githubConfig.token) return 'github';
  return null;
}

function submitButtonLabel() {
  const provider = submitProvider();
  if (provider === 'gitee') return '提交到 Gitee';
  if (provider === 'github') return '提交到 GitHub';
  return '提交建议';
}

function ghHeaders(config, withBody) {
  const headers = {
    Authorization: `Bearer ${config.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (withBody) headers['Content-Type'] = 'application/json';
  return headers;
}

async function remoteError(response, prefix, provider) {
  let detail = '';
  try {
    const data = await response.json();
    if (data && data.message) detail = data.message;
  } catch {
    detail = '';
  }
  if (response.status === 401 || response.status === 403) {
    return new Error(`${prefix}：${provider} 令牌无效或无权限`);
  }
  if (response.status === 404) return new Error(`${prefix}：仓库/分支路径不存在`);
  return new Error(detail ? `${prefix}：${detail}` : `${prefix}：HTTP ${response.status}`);
}

function safeFileAuthor(author) {
  return (author || '匿名').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 20) || '匿名';
}

function setSubmitBusy(busy) {
  submitting = busy;
  for (const id of ['submit-github-btn', 'export-fallback-btn']) {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = busy || pendingCount() === 0;
  }
  const githubBtn = document.getElementById('submit-github-btn');
  if (githubBtn) githubBtn.textContent = busy ? '正在提交…' : submitButtonLabel();
}

async function submitViaGitee(built, fileName, content) {
  const config = giteeConfig;
  const path = `submissions/${fileName}`;
  const base = `https://gitee.com/api/v5/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodeURIComponent(path)}`;
  const token = encodeURIComponent(config.token);
  const getSha = async () => {
    const res = await fetch(`${base}?access_token=${token}&ref=${encodeURIComponent(config.branch)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (res.ok) {
      const info = await res.json().catch(() => null);
      return info && info.sha ? info.sha : null;
    }
    if (res.status === 404) return null;
    throw await remoteError(res, '读取已有提交失败', 'Gitee');
  };
  const send = async (currentSha) => {
    const method = currentSha ? 'PUT' : 'POST';
    const body = {
      access_token: config.token,
      content,
      message: `submit: ${built.author} 的标记提交（${built.items.length} 项）`,
      branch: config.branch,
    };
    if (currentSha) body.sha = currentSha;
    return fetch(base, {
      method,
      headers: { 'Content-Type': 'application/json;charset=UTF-8', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
  };
  let sha = await getSha();
  let putRes = await send(sha);
  if (putRes.status === 409 || putRes.status === 422) {
    sha = await getSha();
    putRes = await send(sha);
  }
  if (!putRes.ok) throw await remoteError(putRes, '提交到 Gitee 失败', 'Gitee');
  return { provider: 'gitee', label: 'Gitee', filePath: `submissions/${fileName}` };
}

async function submitViaGitHub(built, fileName, content) {
  const config = githubConfig;
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/submissions/${encodeURIComponent(fileName)}`;
  let sha = null;
  const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(config.branch)}`, {
    headers: ghHeaders(config, false),
    cache: 'no-store',
  });
  if (getRes.ok) {
    const info = await getRes.json().catch(() => null);
    sha = info && info.sha ? info.sha : null;
  } else if (getRes.status !== 404) {
    throw await remoteError(getRes, '读取已有提交失败', 'GitHub');
  }

  const putOnce = async (currentSha) => {
    const body = {
      message: `submit: ${built.author} 的标记提交（${built.items.length} 项）`,
      content,
      branch: config.branch,
    };
    if (currentSha) body.sha = currentSha;
    return fetch(apiUrl, { method: 'PUT', headers: ghHeaders(config, true), body: JSON.stringify(body) });
  };

  let putRes = await putOnce(sha);
  if (putRes.status === 409 || putRes.status === 422) {
    const retryGet = await fetch(`${apiUrl}?ref=${encodeURIComponent(config.branch)}`, {
      headers: ghHeaders(config, false),
      cache: 'no-store',
    });
    sha = retryGet.ok ? (await retryGet.json().catch(() => ({}))).sha || null : null;
    putRes = await putOnce(sha);
  }
  if (!putRes.ok) throw await remoteError(putRes, '提交到 GitHub 失败', 'GitHub');
  return { provider: 'github', label: 'GitHub', filePath: `submissions/${fileName}` };
}

async function submitToGitHub() {
  if (submitting) return;
  if (mode !== 'contributor') {
    showStatus('请先切换到添加者模式', true);
    return;
  }
  const built = buildSubmissionPayload();
  if (!built) {
    showStatus('没有待提交的改动', true);
    return;
  }
  const provider = submitProvider();
  if (!provider) {
    showStatus('未配置 Gitee / GitHub 上传令牌，请改用「导出文件（备用）」发给管理员', true);
    return;
  }

  const fileName = `${safeFileAuthor(built.author)}-${built.deviceId}.json`;
  const json = JSON.stringify(built.payload, null, 2) + '\n';
  const content = bytesToBase64(json);
  const label = provider === 'gitee' ? 'Gitee' : 'GitHub';

  setSubmitBusy(true);
  showStatus(`正在提交 ${built.items.length} 项改动到 ${label}…`);
  try {
    const result = provider === 'gitee'
      ? await submitViaGitee(built, fileName, content)
      : await submitViaGitHub(built, fileName, content);

    saveLastSubmission({
      submissionId: built.payload.submissionId,
      submittedAt: built.payload.createdAt,
      fileName: result.filePath,
      provider: result.provider,
      itemCount: built.items.length,
      signature: hashString(JSON.stringify(built.items)),
    });
    closeSheet();
    showStatus(`已提交到 ${result.label}（${built.items.length} 项改动），等待管理员同意；同步最新内容后会自动更新`);
    renderMarkers();
  } catch (err) {
    const msg = err && err.message ? err.message : `提交到 ${label} 失败`;
    showStatus(`${msg}。可改用「导出文件（备用）」发给管理员`, true);
  } finally {
    setSubmitBusy(false);
  }
}

function exportSubmission() {
  if (submitting) return;
  if (mode !== 'contributor') {
    showStatus('请先切换到添加者模式', true);
    return;
  }
  const built = buildSubmissionPayload();
  if (!built) {
    showStatus('没有待提交的改动', true);
    return;
  }
  const fileName = `提交-${safeFileAuthor(built.author)}-${formatStamp(built.now)}.json`;
  const json = JSON.stringify(built.payload, null, 2) + '\n';

  if (bridge) {
    let message = '';
    try {
      message = bridge.exportSubmission(json, fileName) || '';
    } catch {
      message = '';
    }
    closeSheet();
    if (message) showStatus(message);
    else showStatus(`已生成提交文件：${fileName}，请在微信/QQ 中通过「文件」发送给管理员`);
    return;
  }

  const blob = new Blob([json], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  closeSheet();
  showStatus(`已导出提交文件：${fileName}`);
}

/* ---------- 同步最新内容 ---------- */

function sameFields(a, b) {
  const ga = toGeo(a);
  const gb = toGeo(b);
  const cityA = sanitizeCityName(a.city);
  const cityB = sanitizeCityName(b.city);
  return (
    (a.name || '') === (b.name || '') &&
    (a.note || '') === (b.note || '') &&
    a.category === b.category &&
    (a.author || '') === (b.author || '') &&
    cityA === cityB &&
    sanitizeAdcode(a.adcode, cityA) === sanitizeAdcode(b.adcode, cityB) &&
    sanitizeArea(a.area) === sanitizeArea(b.area) &&
    !!ga && !!gb &&
    Math.abs(ga.lng - gb.lng) <= 0.00003 &&
    Math.abs(ga.lat - gb.lat) <= 0.00003
  );
}

function sanitizeRemoteMarkers(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const marker = normalizeStoredMarker(raw);
    if (!marker) continue;
    delete marker.localOnly;
    if (seen.has(marker.id)) continue;
    seen.add(marker.id);
    out.push(marker);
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
  let approved = 0;

  for (const remoteMarker of remoteList) {
    const id = Number(remoteMarker.id);
    const index = result.findIndex((m) => Number(m.id) === id);
    if (index === -1) {
      const draftIndex = result.findIndex((m) => m.localOnly === true && sameFields(m, remoteMarker));
      if (draftIndex !== -1) {
        const draft = result[draftIndex];
        delete draft.localOnly;
        Object.assign(draft, {
          id: remoteMarker.id,
          name: remoteMarker.name,
          note: remoteMarker.note,
          category: remoteMarker.category,
          author: remoteMarker.author,
          city: remoteMarker.city,
          adcode: remoteMarker.adcode,
          area: remoteMarker.area,
          lng: remoteMarker.lng,
          lat: remoteMarker.lat,
        });
        approved++;
        continue;
      }
      result.push({ ...remoteMarker });
      added++;
      continue;
    }

    const localMarker = result[index];
    if (sameFields(localMarker, remoteMarker)) {
      if (localMarker.localOnly) {
        delete localMarker.localOnly;
        approved++;
      }
      continue;
    }

    const baseMarker = baseById.get(id);
    if (localMarker.localOnly || !baseMarker) {
      const duplicate = result.some((m) => Number(m.id) !== id && sameFields(m, remoteMarker));
      if (duplicate) continue;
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
        city: remoteMarker.city,
        adcode: remoteMarker.adcode,
        area: remoteMarker.area,
        lng: remoteMarker.lng,
        lat: remoteMarker.lat,
      });
      updated++;
    }
  }

  for (const [id, baseMarker] of baseById.entries()) {
    if (remoteById.has(id)) continue;
    const index = result.findIndex((m) => Number(m.id) === id);
    if (index === -1) continue;
    if (result[index].localOnly === true) continue;
    if (sameFields(result[index], baseMarker)) {
      result.splice(index, 1);
      removed++;
    } else {
      keptLocal++;
    }
  }

  const localOnlyCount = result.filter((m) => m.localOnly === true).length;
  return { markers: result, added, updated, removed, keptLocal, localOnly: localOnlyCount, approved };
}

function suggestionMatches(edit, remoteMarker) {
  if (!edit || !remoteMarker) return false;
  return (
    (edit.name || '') === (remoteMarker.name || '') &&
    (edit.category || '') === (remoteMarker.category || '') &&
    (edit.author || '') === (remoteMarker.author || '') &&
    (edit.note || '') === (remoteMarker.note || '') &&
    normalizeArea(edit.area) === normalizeArea(remoteMarker.area)
  );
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

    let clearedUpdates = 0;
    let clearedDeletes = 0;
    for (const key of Object.keys(pendingChanges)) {
      const change = pendingChanges[key] || {};
      const remoteMarker = remoteMarkers.find((m) => String(m.id) === key);
      if (change.action === 'delete') {
        if (!remoteMarker) {
          delete pendingChanges[key];
          clearedDeletes++;
        }
        continue;
      }
      if (!remoteMarker) {
        delete pendingChanges[key];
        clearedUpdates++;
      } else if (suggestionMatches(change, remoteMarker)) {
        delete pendingChanges[key];
        clearedUpdates++;
      }
    }
    savePendingChanges();

    const summary = [];
    if (merge.added) summary.push(`新增 ${merge.added}`);
    if (merge.updated) summary.push(`更新 ${merge.updated}`);
    if (merge.removed) summary.push(`删除 ${merge.removed}`);
    if (merge.approved) summary.push(`本地草稿通过审核 ${merge.approved}`);
    if (clearedUpdates) summary.push(`修改建议已通过 ${clearedUpdates}`);
    if (clearedDeletes) summary.push(`删除建议已通过 ${clearedDeletes}`);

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

/* ---------- 初始化 ---------- */

function bindEvents() {
  document.getElementById('panel-toggle').addEventListener('click', () => setPanelOpen(!panelOpen));
  document.getElementById('mode-viewer').addEventListener('click', () => requestModeChange('viewer'));
  document.getElementById('mode-contributor').addEventListener('click', () => requestModeChange('contributor'));
  document.getElementById('sync-btn').addEventListener('click', syncFromRemote);
  document.getElementById('pending-btn').addEventListener('click', openPendingSheet);
  document.getElementById('city-btn').addEventListener('click', openCitySheet);

  const overlay = document.getElementById('sheet-overlay');
  overlay.addEventListener('pointerdown', (event) => {
    if (event.target === overlay) closeSheet();
  });
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeSheet();
  });

  const sheetEl = document.getElementById('sheet');
  let dragStartY = null;
  sheetEl.addEventListener('touchstart', (event) => {
    dragStartY = event.touches.length === 1 && sheetEl.scrollTop <= 0 ? event.touches[0].clientY : null;
  }, { passive: true });
  sheetEl.addEventListener('touchmove', (event) => {
    if (dragStartY === null || event.touches.length !== 1) return;
    if (event.touches[0].clientY - dragStartY > 70) {
      dragStartY = null;
      closeSheet();
    }
  }, { passive: true });
  sheetEl.addEventListener('touchend', () => {
    dragStartY = null;
  });
}

window.__handleBack = () => {
  const overlay = document.getElementById('sheet-overlay');
  if (overlay && !overlay.hidden) {
    closeSheet();
    return true;
  }
  if (panelOpen) {
    setPanelOpen(false);
    return true;
  }
  return false;
};

async function init() {
  loadCurrentCity();
  loadMarkers();
  loadPendingChanges();
  loadMode();

  let cleaned = false;
  for (const key of Object.keys(pendingChanges)) {
    if (!markers.some((m) => String(m.id) === key && !m.localOnly)) {
      delete pendingChanges[key];
      cleaned = true;
    }
  }
  if (cleaned) savePendingChanges();

  let storedPanel = null;
  try {
    storedPanel = localStorage.getItem(PANEL_STORAGE_KEY);
  } catch {
    storedPanel = null;
  }
  panelOpen = storedPanel === '1';
  const panel = document.getElementById('panel');
  if (panel) panel.classList.toggle('collapsed', !panelOpen);
  const toggleText = document.getElementById('panel-toggle-text');
  if (toggleText) toggleText.textContent = panelOpen ? '收起' : '展开';

  bindEvents();
  updateModeUi();
  updateCityUi();
  await initMapBackend();
  mapBackend.onMapClick((geo) => {
    if (mode !== 'contributor') {
      showStatus('当前为使用者模式（只读），切换到添加者模式后可添加标记');
      return;
    }
    openAddSheet(geo);
  });
  renderMarkers();
}

init();
