const { app, BrowserWindow, ipcMain, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const CATEGORIES = new Set(['food', 'fun']);
const DATA_DIR_NAME = 'data';
const DATA_FILE_NAME = 'markers.json';
const CONFIG_FILE_NAME = 'admin-config.json';
const SHARED_DIR_NAME = 'shared';
const SHARED_FILE_NAME = 'markers.json';
const SUBMISSIONS_DIR_NAME = 'submissions';
const GIT_TIMEOUT_MS = 90000;

const FIELD_LABELS = {
  name: '名称',
  category: '分类',
  city: '城市',
  area: '区域',
  author: '添加人',
  note: '备注',
  position: '位置',
};

const MUNICIPALITIES = { 北京市: '110000', 上海市: '310000', 天津市: '120000', 重庆市: '500000' };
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
const MAP_WIDTH = 6912;
const MAP_HEIGHT = 6912;
const MAP_BOUNDS = {
  north: 45.882360730184025,
  south: 45.675482175606454,
  west: 126.463623046875,
  east: 126.76025390625,
};

let adminWindow = null;

function getBaseDir() {
  return app.isPackaged ? path.dirname(app.getPath('exe')) : __dirname;
}
function getDataDir() {
  return path.join(getBaseDir(), DATA_DIR_NAME);
}
function getDataFile() {
  return path.join(getDataDir(), DATA_FILE_NAME);
}
function getConfigFile() {
  return path.join(getDataDir(), CONFIG_FILE_NAME);
}
function getInboxDir() {
  return path.join(getBaseDir(), 'inbox');
}

function readConfig() {
  try {
    const data = JSON.parse(fs.readFileSync(getConfigFile(), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function writeConfig(config) {
  try {
    fs.mkdirSync(getDataDir(), { recursive: true });
    fs.writeFileSync(getConfigFile(), JSON.stringify(config, null, 2) + '\n', 'utf8');
  } catch {
    return;
  }
}

function isRepoRoot(dir) {
  return fs.existsSync(path.join(dir, '.git')) && fs.existsSync(path.join(dir, 'desktop'));
}

function findRepoRoot() {
  const configured = readConfig().repoPath;
  if (typeof configured === 'string' && configured && isRepoRoot(configured)) return configured;

  let dir = getBaseDir();
  for (let i = 0; i < 8; i++) {
    if (isRepoRoot(dir)) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function getSharedFile(repoRoot) {
  return path.join(repoRoot, SHARED_DIR_NAME, SHARED_FILE_NAME);
}
function getSubmissionsDir(repoRoot) {
  return path.join(repoRoot, SUBMISSIONS_DIR_NAME);
}

/* ---------- 坐标 / 区域工具 ---------- */

function round6(value) {
  return Math.round(value * 1e6) / 1e6;
}
function mercY(lat) {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}
function invMercY(value) {
  return (180 / Math.PI) * (2 * Math.atan(Math.exp(value)) - Math.PI / 2);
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
  if (cityName === '哈尔滨市') return '230100';
  return '';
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

/* ---------- 数据读写 ---------- */

function readMarkerFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function readRawJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function readMarkers() {
  return readMarkerFile(getDataFile()) ?? [];
}

function writeJsonFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmpFile = `${file}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpFile, file);
}

function writeMarkers(markers) {
  writeJsonFile(getDataFile(), markers);
}

function ensureLocalData() {
  try {
    if (fs.existsSync(getDataFile())) return;
    const repoRoot = findRepoRoot();
    if (!repoRoot) return;
    const sharedFile = getSharedFile(repoRoot);
    if (!fs.existsSync(sharedFile)) return;
    const shared = readMarkerFile(sharedFile);
    if (shared) writeMarkers(shared);
  } catch {
    return;
  }
}

/* ---------- 校验与差异 ---------- */

function validateFields(payload) {
  const data = payload ?? {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const note = typeof data.note === 'string' ? data.note.trim() : '';
  const author = typeof data.author === 'string' ? data.author.trim() : '';
  const category = typeof data.category === 'string' ? data.category : '';
  const area = sanitizeArea(data.area);

  if (!name || name.length > 40) return { error: '名称不能为空，且不超过 40 个字' };
  if (!CATEGORIES.has(category)) return { error: '分类只能是「美食」或「好玩」' };
  if (author.length > 20) return { error: '添加人不能超过 20 个字' };
  if (note.length > 200) return { error: '备注不能超过 200 个字' };
  if (typeof data.area === 'string' && data.area.trim().length > 20) return { error: '区域不能超过 20 个字' };

  const fields = { name, note, category };
  if (data.author !== undefined) fields.author = author;
  if (data.area !== undefined) fields.area = area;
  if (data.city !== undefined) {
    const city = typeof data.city === 'string' ? data.city.trim() : '';
    if (city.length > 20) return { error: '城市不能超过 20 个字' };
    fields.city = sanitizeCityName(city);
  }
  if (data.adcode !== undefined) {
    const adcode = data.adcode === null || data.adcode === undefined ? '' : String(data.adcode).trim().slice(0, 12);
    fields.adcode = adcode;
  }
  return fields;
}

function validateMarker(payload) {
  const fields = validateFields(payload);
  if (fields.error) return fields;
  const geo = toGeo(payload);
  if (!isGeoWithinChina(geo)) return { error: '标记位置不合法' };
  return { ...fields, lng: geo.lng, lat: geo.lat };
}

function normalizeMarker(marker) {
  const geo = toGeo(marker) || { lng: 0, lat: 0 };
  const city = sanitizeCityName(marker?.city);
  return {
    name: typeof marker?.name === 'string' ? marker.name : '',
    category: typeof marker?.category === 'string' ? marker.category : '',
    city,
    adcode: sanitizeAdcode(marker?.adcode, city),
    area: sanitizeArea(marker?.area),
    author: typeof marker?.author === 'string' ? marker.author : '',
    note: typeof marker?.note === 'string' ? marker.note : '',
    lng: round6(geo.lng),
    lat: round6(geo.lat),
  };
}

function markerContentKey(marker) {
  const n = normalizeMarker(marker);
  return JSON.stringify([n.name, n.category, n.city, n.adcode, n.area, n.author, n.note, n.lng, n.lat]);
}

function sameContent(a, b) {
  const x = normalizeMarker(a);
  const y = normalizeMarker(b);
  const close = (p, q) => Math.abs(p - q) <= 0.00003;
  return (
    x.name === y.name && x.category === y.category && x.city === y.city &&
    x.adcode === y.adcode && x.area === y.area &&
    x.author === y.author && x.note === y.note &&
    close(x.lng, y.lng) && close(x.lat, y.lat)
  );
}

function categoryLabel(value) {
  if (value === 'food') return '美食';
  if (value === 'fun') return '好玩';
  return String(value ?? '');
}

function displayValue(field, marker) {
  if (field === 'category') return categoryLabel(marker.category);
  if (field === 'city') return marker.city || '哈尔滨市';
  if (field === 'area') return marker.area || '（未分区）';
  if (field === 'position') return `${marker.lng.toFixed(5)}, ${marker.lat.toFixed(5)}`;
  if (field === 'author') return marker.author || '（未填写）';
  if (field === 'note') return marker.note || '（无）';
  return marker.name;
}

function diffFields(before, after) {
  const a = normalizeMarker(before);
  const b = normalizeMarker(after);
  const fields = [];
  for (const field of ['name', 'category', 'city', 'area', 'author', 'note']) {
    if (a[field] !== b[field]) {
      fields.push({ field, label: FIELD_LABELS[field], before: displayValue(field, a), after: displayValue(field, b) });
    }
  }
  if (Math.abs(a.lng - b.lng) > 0.00003 || Math.abs(a.lat - b.lat) > 0.00003) {
    fields.push({ field: 'position', label: FIELD_LABELS.position, before: displayValue('position', a), after: displayValue('position', b) });
  }
  return fields;
}

/* ---------- 提交文件解析 ---------- */

function listJsonFiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
      .map((entry) => ({ name: entry.name, mtime: fs.statSync(path.join(dir, entry.name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function buildLegacySubmission(fileName, raw, localMarkers) {
  const localById = new Map(localMarkers.map((m) => [Number(m.id), m]));
  const localSignatures = new Set(localMarkers.map(markerContentKey));
  const items = [];
  const seenIds = new Set();
  let invalidCount = 0;

  raw.forEach((entry, index) => {
    const checked = validateMarker(entry);
    if (checked.error) {
      invalidCount++;
      return;
    }
    const submitId = Number(entry?.id);
    if (Number.isFinite(submitId)) seenIds.add(submitId);
    const existing = Number.isFinite(submitId) ? localById.get(submitId) : null;
    const geo = { lng: checked.lng, lat: checked.lat };
    const city = checked.city !== undefined ? checked.city : existing ? sanitizeCityName(existing.city) : '哈尔滨市';
    const adcode = checked.adcode !== undefined ? sanitizeAdcode(checked.adcode, city) : sanitizeAdcode(existing ? existing.adcode : '', city);
    const area = checked.area !== undefined
      ? checked.area || ''
      : existing
        ? sanitizeArea(existing.area)
        : city === '哈尔滨市'
          ? guessArea(geo)
          : '';
    const submitted = {
      name: checked.name,
      note: checked.note,
      category: checked.category,
      author: checked.author ?? '',
      city,
      adcode,
      area,
      lng: checked.lng,
      lat: checked.lat,
    };
    if (existing) {
      if (!sameContent(existing, submitted)) {
        items.push({
          key: `update:${submitId}:${index}`,
          type: 'update',
          marker: { id: submitId, ...submitted },
          fields: diffFields(existing, submitted),
        });
      }
    } else if (!localSignatures.has(markerContentKey(submitted))) {
      items.push({
        key: `add:${index}`,
        type: 'add',
        marker: { ...submitted, createdAt: typeof entry?.createdAt === 'string' ? entry.createdAt : '' },
        fields: [],
      });
    }
  });

  let missingLocal = 0;
  for (const id of localById.keys()) if (!seenIds.has(id)) missingLocal++;

  return { file: fileName, kind: 'legacy', error: null, items, invalidCount, total: raw.length, missingLocal, meta: null };
}

function buildV2Submission(fileName, data, localMarkers) {
  const localById = new Map(localMarkers.map((m) => [Number(m.id), m]));
  const signatures = new Set(localMarkers.map(markerContentKey));
  const items = [];
  let invalidCount = 0;
  const rawItems = Array.isArray(data.items) ? data.items : [];

  rawItems.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      invalidCount++;
      return;
    }
    const action = item.action;
    if (action === 'add') {
      const checked = validateMarker(item.marker);
      if (checked.error) {
        invalidCount++;
        return;
      }
      const geo = { lng: checked.lng, lat: checked.lat };
      const city = sanitizeCityName(checked.city !== undefined ? checked.city : '哈尔滨市');
      const adcode = sanitizeAdcode(checked.adcode, city);
      const area = checked.area !== undefined ? checked.area : city === '哈尔滨市' ? guessArea(geo) : '';
      const nextMarker = {
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        city,
        adcode,
        area,
        lng: checked.lng,
        lat: checked.lat,
      };
      const sig = markerContentKey(nextMarker);
      if (signatures.has(sig)) return;
      items.push({
        key: `add:${index}`,
        type: 'add',
        marker: { ...nextMarker, createdAt: typeof item.marker?.createdAt === 'string' ? item.marker.createdAt : '' },
        fields: [],
      });
      return;
    }
    if (action === 'update') {
      const id = Number(item.id ?? item.marker?.id);
      const existing = Number.isFinite(id) ? localById.get(id) : null;
      if (!existing) {
        invalidCount++;
        return;
      }
      const source = item.marker && typeof item.marker === 'object' ? { ...item.marker } : {};
      if (source.lng === undefined && source.x === undefined) {
        source.lng = existing.lng;
        source.lat = existing.lat;
      }
      const checked = validateMarker(source);
      if (checked.error) {
        invalidCount++;
        return;
      }
      const geo = { lng: checked.lng, lat: checked.lat };
      const city = checked.city !== undefined ? checked.city : sanitizeCityName(existing.city);
      const adcode = checked.adcode !== undefined ? sanitizeAdcode(checked.adcode, city) : sanitizeAdcode(existing.adcode, city);
      const area = checked.area !== undefined ? checked.area : sanitizeArea(existing.area);
      const nextMarker = {
        id,
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        city,
        adcode,
        area,
        lng: checked.lng,
        lat: checked.lat,
        createdAt: typeof existing.createdAt === 'string' && existing.createdAt ? existing.createdAt : new Date().toISOString(),
      };
      if (sameContent(existing, nextMarker)) return;
      items.push({
        key: `update:${id}:${index}`,
        type: 'update',
        marker: nextMarker,
        fields: diffFields(existing, nextMarker),
      });
      return;
    }
    if (action === 'delete') {
      const id = Number(item.id ?? item.marker?.id);
      const existing = Number.isFinite(id) ? localById.get(id) : null;
      if (!existing) return;
      items.push({
        key: `delete:${id}:${index}`,
        type: 'delete',
        marker: existing,
        fields: [],
      });
      return;
    }
    invalidCount++;
  });

  return {
    file: fileName,
    kind: 'v2',
    error: null,
    items,
    invalidCount,
    total: rawItems.length,
    missingLocal: 0,
    meta: {
      submissionId: typeof data.submissionId === 'string' ? data.submissionId : '',
      author: typeof data.author === 'string' ? data.author : '',
      deviceId: typeof data.deviceId === 'string' ? data.deviceId : '',
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
      baseVersion: typeof data.baseVersion === 'string' ? data.baseVersion : '',
    },
  };
}

function buildSubmissionFromFile(filePath, fileName, location, localMarkers) {
  const raw = readRawJson(filePath);
  if (raw === null) {
    return { file: fileName, location, kind: 'unknown', error: '文件无法解析或不是有效的提交', items: [], invalidCount: 0, total: 0, missingLocal: 0, meta: null };
  }
  if (Array.isArray(raw)) {
    return { ...buildLegacySubmission(fileName, raw, localMarkers), location };
  }
  if (raw && typeof raw === 'object' && Array.isArray(raw.items)) {
    return { ...buildV2Submission(fileName, raw, localMarkers), location };
  }
  return { file: fileName, location, kind: 'unknown', error: '文件不是有效的标记提交格式', items: [], invalidCount: 0, total: 0, missingLocal: 0, meta: null };
}

/* ---------- Git ---------- */

async function runGit(repoRoot, args) {
  const { stdout, stderr } = await execFileAsync('git', args, {
    cwd: repoRoot,
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  return `${stdout || ''}${stderr || ''}`.trim();
}

function gitFailureDetail(error) {
  return [error?.stdout, error?.stderr, error?.message].filter(Boolean).join('\n').trim();
}

async function pushToRemote(repoRoot, remote, logs, label) {
  try {
    await runGit(repoRoot, ['push', remote, 'main']);
    logs.push(`[git push ${label}] ok`);
    return { ok: true };
  } catch (firstErr) {
    logs.push(`[git push ${label} 失败，尝试 pull --rebase 后重试] ` + gitFailureDetail(firstErr).slice(0, 300));
    try {
      await runGit(repoRoot, ['pull', '--rebase', remote, 'main']);
      await runGit(repoRoot, ['push', remote, 'main']);
      logs.push(`[git push ${label} 重试] ok`);
      return { ok: true };
    } catch (secondErr) {
      const detail = gitFailureDetail(secondErr);
      logs.push(`[git push ${label} 最终失败] ` + detail.slice(0, 800));
      return { ok: false, detail };
    }
  }
}

async function commitAndPush(repoRoot, message) {
  const logs = [];
  await runGit(repoRoot, ['add', '-A', '--', 'shared', 'submissions']);
  logs.push('[git add] ok');
  const status = await runGit(repoRoot, ['status', '--porcelain', '--', 'shared', 'submissions']);
  if (!status) return { ok: true, changed: false, log: logs.join('\n') };

  await runGit(repoRoot, ['commit', '-m', message, '--', 'shared', 'submissions']);
  logs.push(`[git commit] ${message}`);

  const remotes = (await runGit(repoRoot, ['remote']))
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const hasGitee = remotes.includes('gitee');
  const hasGithub = remotes.includes('origin');
  if (!hasGitee && !hasGithub) {
    return { ok: false, changed: true, error: '未配置 git 远端（gitee / origin）', log: logs.join('\n') };
  }

  const results = {};
  if (hasGitee) results.gitee = await pushToRemote(repoRoot, 'gitee', logs, 'Gitee');
  if (hasGithub) results.origin = await pushToRemote(repoRoot, 'origin', logs, 'GitHub');

  const primaryKey = hasGitee ? 'gitee' : 'origin';
  const primaryLabel = hasGitee ? 'Gitee' : 'GitHub';
  if (!results[primaryKey].ok) {
    const detail = results[primaryKey].detail || '';
    const brief = detail.split(/\r?\n/).find((line) => /error|fatal|rejected|timed?\s*out|conflict/i.test(line)) || detail.split(/\r?\n/)[0] || '未知错误';
    return { ok: false, changed: true, error: `已提交到本地 Git，但推送到 ${primaryLabel} 失败：${brief}`, log: logs.join('\n') };
  }

  const warnings = [];
  if (hasGitee && !results.gitee.ok) warnings.push('Gitee 推送失败');
  if (hasGithub && !results.origin.ok) warnings.push('GitHub 推送失败（不影响 Gitee 发布，可稍后在代理可用时 git push origin main）');
  return { ok: true, changed: true, warning: warnings.join('；'), log: logs.join('\n') };
}

/* ---------- 应用改动 ---------- */

function applyItemsToMarkers(baseMarkers, items) {
  const markers = baseMarkers.map((m) => ({ ...m }));
  const signatures = new Set(markers.map(markerContentKey));
  let applied = 0;
  let skipped = 0;

  for (const item of items) {
    if (!item || !item.marker) {
      skipped++;
      continue;
    }
    if (item.type === 'delete') {
      const id = Number(item.marker.id);
      const index = markers.findIndex((m) => Number(m.id) === id);
      if (index === -1) {
        skipped++;
        continue;
      }
      signatures.delete(markerContentKey(markers[index]));
      markers.splice(index, 1);
      applied++;
      continue;
    }
    const checked = validateMarker(item.marker);
    if (checked.error) {
      skipped++;
      continue;
    }
    const geo = { lng: checked.lng, lat: checked.lat };
    if (item.type === 'update') {
      const id = Number(item.marker.id);
      const index = markers.findIndex((m) => Number(m.id) === id);
      if (index === -1) {
        skipped++;
        continue;
      }
      const existing = markers[index];
      const city = checked.city !== undefined ? checked.city : sanitizeCityName(existing.city);
      const adcode = checked.adcode !== undefined ? sanitizeAdcode(checked.adcode, city) : sanitizeAdcode(existing.adcode, city);
      const nextArea = checked.area !== undefined ? checked.area : sanitizeArea(existing.area);
      const nextMarker = {
        id: Number(existing.id),
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        city,
        adcode,
        area: nextArea,
        lng: checked.lng,
        lat: checked.lat,
        createdAt: typeof existing.createdAt === 'string' && existing.createdAt ? existing.createdAt : new Date().toISOString(),
      };
      if (sameContent(existing, nextMarker)) {
        skipped++;
        continue;
      }
      signatures.delete(markerContentKey(existing));
      markers[index] = nextMarker;
      signatures.add(markerContentKey(nextMarker));
      applied++;
    } else if (item.type === 'add') {
      const city = sanitizeCityName(checked.city !== undefined ? checked.city : '哈尔滨市');
      const adcode = sanitizeAdcode(checked.adcode, city);
      const nextArea = checked.area !== undefined && checked.area !== ''
        ? checked.area
        : city === '哈尔滨市'
          ? guessArea(geo)
          : '';
      const nextMarker = {
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        city,
        adcode,
        area: nextArea,
        lng: checked.lng,
        lat: checked.lat,
      };
      const sig = markerContentKey(nextMarker);
      if (signatures.has(sig)) {
        skipped++;
        continue;
      }
      const maxId = markers.reduce((max, m) => Math.max(max, Number(m.id) || 0), 0);
      const createdAt = typeof item.marker.createdAt === 'string' && item.marker.createdAt ? item.marker.createdAt : new Date().toISOString();
      markers.push({ id: maxId + 1, ...nextMarker, createdAt });
      signatures.add(sig);
      applied++;
    } else {
      skipped++;
    }
  }
  return { markers, applied, skipped };
}

/* ---------- 管理端状态 ---------- */

async function getAdminState() {
  const localMarkers = readMarkers();
  const repoRoot = findRepoRoot();
  let sharedMarkers = null;
  if (repoRoot) {
    const sharedFile = getSharedFile(repoRoot);
    if (fs.existsSync(sharedFile)) sharedMarkers = readMarkerFile(sharedFile) ?? [];
  }

  const submissions = [];
  if (repoRoot) {
    const submissionsDir = getSubmissionsDir(repoRoot);
    for (const fileName of listJsonFiles(submissionsDir)) {
      submissions.push(buildSubmissionFromFile(path.join(submissionsDir, fileName), fileName, 'github', localMarkers));
    }
  }
  for (const fileName of listJsonFiles(getInboxDir())) {
    submissions.push(buildSubmissionFromFile(path.join(getInboxDir(), fileName), fileName, 'inbox', localMarkers));
  }
  submissions.sort((a, b) => {
    if (a.location !== b.location) return a.location === 'github' ? -1 : 1;
    const ta = Date.parse(a.meta?.createdAt || '') || 0;
    const tb = Date.parse(b.meta?.createdAt || '') || 0;
    return tb - ta;
  });

  let repoBranch = null;
  if (repoRoot) {
    try {
      repoBranch = (await runGit(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD'])).split(/\r?\n/).pop() || null;
    } catch {
      repoBranch = null;
    }
  }

  return {
    ok: true,
    baseDir: getBaseDir(),
    localPath: getDataFile(),
    localCount: localMarkers.length,
    sharedPath: repoRoot ? getSharedFile(repoRoot) : null,
    sharedExists: sharedMarkers !== null,
    sharedCount: sharedMarkers ? sharedMarkers.length : 0,
    repoRoot,
    repoBranch,
    inboxDir: getInboxDir(),
    submissionsDir: repoRoot ? getSubmissionsDir(repoRoot) : null,
    submissions,
  };
}

/* ---------- IPC ---------- */

ipcMain.handle('admin:state', async () => {
  try {
    return await getAdminState();
  } catch (err) {
    return { ok: false, error: `读取状态失败: ${err.message}` };
  }
});

ipcMain.handle('admin:refreshRepo', async () => {
  const repoRoot = findRepoRoot();
  if (!repoRoot) return { ok: false, error: '未找到项目目录，请先点击「选择项目目录…」' };
  try {
    const remotes = (await runGit(repoRoot, ['remote']))
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const log = remotes.includes('gitee')
      ? await runGit(repoRoot, ['pull', '--rebase', 'gitee', 'main'])
      : await runGit(repoRoot, ['pull', '--rebase']);
    return { ok: true, log: log || '已是最新' };
  } catch (err) {
    const detail = gitFailureDetail(err);
    const brief = detail.split(/\r?\n/).find((line) => /error|fatal|rejected|conflict/i.test(line)) || detail.split(/\r?\n/)[0] || '拉取失败';
    return { ok: false, error: `刷新提交失败：${brief}`, log: detail };
  }
});

ipcMain.handle('admin:resolveSubmission', async (event, payload) => {
  try {
    const file = typeof payload?.file === 'string' ? payload.file : '';
    const location = payload?.location === 'inbox' ? 'inbox' : 'github';
    const action = payload?.action === 'ignore' ? 'ignore' : 'approve';
    const keys = new Set(Array.isArray(payload?.keys) ? payload.keys.map(String) : []);
    if (!file || !keys.size) return { ok: false, error: '请先勾选要处理的改动' };

    const repoRoot = findRepoRoot();
    if (location === 'github' && !repoRoot) return { ok: false, error: '未找到 GitHub 项目目录' };

    const filePath = location === 'github'
      ? path.join(getSubmissionsDir(repoRoot), path.basename(file))
      : path.join(getInboxDir(), path.basename(file));
    if (!fs.existsSync(filePath)) return { ok: false, error: '提交文件不存在，请刷新后重试' };

    const raw = readRawJson(filePath);
    if (raw === null) return { ok: false, error: '提交文件无法解析' };
    const localMarkers = readMarkers();
    const submission = Array.isArray(raw)
      ? { ...buildLegacySubmission(file, raw, localMarkers) }
      : buildV2Submission(file, raw, localMarkers);

    const selectedItems = submission.items.filter((item) => keys.has(item.key));
    if (!selectedItems.length) return { ok: false, error: '勾选的改动已不存在，请刷新后重试' };
    const selectedIndices = new Set(
      selectedItems.map((item) => Number(String(item.key).split(':').pop())).filter((n) => Number.isFinite(n))
    );

    let applied = 0;
    let skipped = 0;
    let publishLog = '';
    let publishWarning = '';
    let repoChanged = false;
    let remaining = 0;

    if (action === 'approve') {
      if (!repoRoot) return { ok: false, error: '未找到 GitHub 项目目录，无法发布' };
      const sharedFile = getSharedFile(repoRoot);
      let sharedMarkers = [];
      if (fs.existsSync(sharedFile)) {
        const parsed = readMarkerFile(sharedFile);
        if (!parsed) return { ok: false, error: '仓库中的 shared/markers.json 无法解析' };
        sharedMarkers = parsed;
      }
      const result = applyItemsToMarkers(sharedMarkers, selectedItems);
      applied = result.applied;
      skipped = result.skipped;
      if (applied > 0) {
        writeJsonFile(sharedFile, result.markers);
        writeMarkers(result.markers);
      }
    }

    remaining = Math.max(0, (Array.isArray(raw) ? raw.length : raw.items.length) - selectedIndices.size);
    if (remaining === 0) {
      fs.rmSync(filePath, { force: true });
    } else if (Array.isArray(raw)) {
      const nextRaw = raw.filter((_, index) => !selectedIndices.has(index));
      writeJsonFile(filePath, nextRaw);
    } else {
      const nextItems = raw.items.filter((_, index) => !selectedIndices.has(index));
      writeJsonFile(filePath, { ...raw, items: nextItems });
    }
    if (location === 'github') repoChanged = true;

    if (repoRoot && (action === 'approve' || repoChanged)) {
      const author = submission.meta?.author || file.replace(/\.json$/i, '');
      const message = action === 'approve'
        ? `review: 同意 ${author} 的提交（批准 ${applied} 项${skipped ? `，跳过 ${skipped} 项` : ''}）`
        : `review: 忽略 ${author} 的提交项（${selectedIndices.size} 项）`;
      const gitResult = await commitAndPush(repoRoot, message);
      publishLog = gitResult.log;
      publishWarning = gitResult.warning || '';
      if (!gitResult.ok) {
        return { ok: false, error: gitResult.error, log: publishLog, applied };
      }
      repoChanged = gitResult.changed;
    }

    return {
      ok: true,
      action,
      applied: action === 'approve' ? applied : 0,
      skipped: action === 'approve' ? skipped : 0,
      ignored: action === 'ignore' ? selectedIndices.size : 0,
      remaining,
      published: repoChanged,
      warning: publishWarning,
      log: publishLog,
    };
  } catch (err) {
    return { ok: false, error: `处理失败: ${err.message}` };
  }
});

ipcMain.handle('admin:openInbox', async () => {
  try {
    const dir = getInboxDir();
    fs.mkdirSync(dir, { recursive: true });
    const err = await shell.openPath(dir);
    return err ? { ok: false, error: err } : { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('admin:importFile', async () => {
  try {
    const parent = adminWindow && !adminWindow.isDestroyed() ? adminWindow : undefined;
    const result = await dialog.showOpenDialog(parent, {
      title: '选择用户提交文件（提交-XXX.json 或 markers.json）',
      filters: [{ name: 'JSON 文件', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return { ok: true, canceled: true };

    const src = result.filePaths[0];
    const raw = readRawJson(src);
    const valid = Array.isArray(raw) || (raw && typeof raw === 'object' && Array.isArray(raw.items));
    if (!valid) return { ok: false, error: '该文件不是有效的标记提交（JSON 数组或带 items 的提交对象）' };

    const inboxDir = getInboxDir();
    fs.mkdirSync(inboxDir, { recursive: true });
    const parsed = path.parse(src);
    let targetName = `${parsed.name}.json`;
    if (fs.existsSync(path.join(inboxDir, targetName))) targetName = `${parsed.name}-${Date.now()}.json`;
    fs.copyFileSync(src, path.join(inboxDir, targetName));
    return { ok: true, imported: targetName };
  } catch (err) {
    return { ok: false, error: `导入失败: ${err.message}` };
  }
});

ipcMain.handle('admin:chooseRepo', async () => {
  try {
    const parent = adminWindow && !adminWindow.isDestroyed() ? adminWindow : undefined;
    const result = await dialog.showOpenDialog(parent, {
      title: '选择 GitHub 项目根目录（包含 .git 与 desktop 文件夹）',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return { ok: true, canceled: true };
    const dir = result.filePaths[0];
    if (!isRepoRoot(dir)) return { ok: false, error: '所选文件夹不是本项目的 Git 仓库根目录（需同时包含 .git 和 desktop 文件夹）' };
    writeConfig({ ...readConfig(), repoPath: dir });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

function createAdminWindow() {
  if (adminWindow && !adminWindow.isDestroyed()) {
    if (adminWindow.isMinimized()) adminWindow.restore();
    adminWindow.show();
    adminWindow.focus();
    return adminWindow;
  }

  adminWindow = new BrowserWindow({
    width: 1100,
    height: 840,
    minWidth: 880,
    minHeight: 620,
    title: '哈尔滨美食地图 · 管理端',
    backgroundColor: '#f5f6f8',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  adminWindow.once('ready-to-show', () => adminWindow.show());
  adminWindow.on('closed', () => {
    adminWindow = null;
  });
  adminWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  adminWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  adminWindow.loadFile(path.join(__dirname, 'renderer', 'admin.html'));
  return adminWindow;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    ensureLocalData();
    createAdminWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createAdminWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
