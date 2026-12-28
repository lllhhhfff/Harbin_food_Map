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
const GIT_TIMEOUT_MS = 90000;

const FIELD_LABELS = {
  name: '名称',
  category: '分类',
  area: '区域',
  author: '添加人',
  note: '备注',
  position: '位置',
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
const MAP_WIDTH = 6912;
const MAP_HEIGHT = 6912;
const MAP_BOUNDS = {
  north: 45.882360730184025,
  south: 45.675482175606454,
  west: 126.463623046875,
  east: 126.76025390625,
};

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

function isGeoWithinMap(geo) {
  if (!geo) return false;
  return (
    geo.lng >= MAP_BOUNDS.west - 0.3 && geo.lng <= MAP_BOUNDS.east + 0.3 &&
    geo.lat >= MAP_BOUNDS.south - 0.3 && geo.lat <= MAP_BOUNDS.north + 0.3
  );
}

function normalizeArea(value) {
  return AREAS.includes(value) ? value : '';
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

function getMapSize() {
  try {
    const meta = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'assets', 'map-meta.json'), 'utf8')
    );
    return { width: Number(meta.width) || 6912, height: Number(meta.height) || 6912 };
  } catch {
    return { width: 6912, height: 6912 };
  }
}

function readMarkerFile(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : null;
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

function validateFields(payload) {
  const data = payload ?? {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const note = typeof data.note === 'string' ? data.note.trim() : '';
  const author = typeof data.author === 'string' ? data.author.trim() : '';
  const category = typeof data.category === 'string' ? data.category : '';
  const area = typeof data.area === 'string' ? data.area.trim() : '';

  if (!name || name.length > 40) return { error: '名称不能为空，且不超过 40 个字' };
  if (!CATEGORIES.has(category)) return { error: '分类只能是「美食」或「好玩」' };
  if (author.length > 20) return { error: '添加人不能超过 20 个字' };
  if (note.length > 200) return { error: '备注不能超过 200 个字' };
  if (data.area !== undefined && area !== '' && !AREAS.includes(area)) {
    return { error: '区域不在可选范围内' };
  }

  const fields = { name, note, category };
  if (data.author !== undefined) fields.author = author;
  if (data.area !== undefined) fields.area = area;
  return fields;
}

function validateMarker(payload) {
  const fields = validateFields(payload);
  if (fields.error) return fields;

  const geo = toGeo(payload);
  if (!isGeoWithinMap(geo)) {
    return { error: '标记位置不合法' };
  }
  return { ...fields, lng: geo.lng, lat: geo.lat };
}

function normalizeMarker(marker) {
  const geo = toGeo(marker) || { lng: 0, lat: 0 };
  return {
    name: typeof marker?.name === 'string' ? marker.name : '',
    category: typeof marker?.category === 'string' ? marker.category : '',
    area: normalizeArea(marker?.area),
    author: typeof marker?.author === 'string' ? marker.author : '',
    note: typeof marker?.note === 'string' ? marker.note : '',
    lng: round6(geo.lng),
    lat: round6(geo.lat),
  };
}

function markerContentKey(marker) {
  const n = normalizeMarker(marker);
  return JSON.stringify([n.name, n.category, n.area, n.author, n.note, n.lng, n.lat]);
}

function sameContent(a, b) {
  const x = normalizeMarker(a);
  const y = normalizeMarker(b);
  const close = (p, q) => Math.abs(p - q) <= 0.00003;
  return (
    x.name === y.name && x.category === y.category && x.area === y.area &&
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
  for (const field of ['name', 'category', 'area', 'author', 'note']) {
    if (a[field] !== b[field]) {
      fields.push({ field, label: FIELD_LABELS[field], before: displayValue(field, a), after: displayValue(field, b) });
    }
  }
  if (Math.abs(a.lng - b.lng) > 0.00003 || Math.abs(a.lat - b.lat) > 0.00003) {
    fields.push({ field: 'position', label: FIELD_LABELS.position, before: displayValue('position', a), after: displayValue('position', b) });
  }
  return fields;
}

function listInboxFiles() {
  const dir = getInboxDir();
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

function buildSubmission(fileName, localMarkers) {
  const filePath = path.join(getInboxDir(), fileName);
  const raw = readMarkerFile(filePath);
  if (!raw) {
    return { file: fileName, error: '文件无法解析或不是标记数组', items: [], invalidCount: 0, total: 0, missingLocal: 0 };
  }

  const localById = new Map(localMarkers.map((marker) => [Number(marker.id), marker]));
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
    let area;
    if (checked.area !== undefined) {
      area = checked.area || '';
    } else {
      area = existing ? normalizeArea(existing.area) : guessArea(geo);
    }

    const submitted = {
      name: checked.name,
      note: checked.note,
      category: checked.category,
      author: checked.author ?? '',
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
        marker: {
          ...submitted,
          createdAt: typeof entry?.createdAt === 'string' ? entry.createdAt : '',
        },
        fields: [],
      });
    }
  });

  let missingLocal = 0;
  for (const id of localById.keys()) {
    if (!seenIds.has(id)) missingLocal++;
  }

  return { file: fileName, error: null, items, invalidCount, total: raw.length, missingLocal };
}

function buildOwnChanges(localMarkers, sharedMarkers) {
  const sharedById = new Map(sharedMarkers.map((marker) => [Number(marker.id), marker]));
  const localById = new Map(localMarkers.map((marker) => [Number(marker.id), marker]));
  const changes = [];

  for (const marker of localMarkers) {
    const id = Number(marker.id);
    const base = sharedById.get(id);
    if (!base) {
      changes.push({ key: `add:${id}`, type: 'add', marker, before: null, fields: [] });
    } else if (!sameContent(base, marker)) {
      changes.push({ key: `update:${id}`, type: 'update', marker, before: base, fields: diffFields(base, marker) });
    }
  }
  for (const marker of sharedMarkers) {
    const id = Number(marker.id);
    if (!localById.has(id)) {
      changes.push({ key: `delete:${id}`, type: 'delete', marker, before: marker, fields: [] });
    }
  }
  return changes;
}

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

async function getAdminState() {
  const localMarkers = readMarkers();
  const repoRoot = findRepoRoot();
  let sharedMarkers = null;
  if (repoRoot) {
    const sharedFile = getSharedFile(repoRoot);
    if (fs.existsSync(sharedFile)) {
      sharedMarkers = readMarkerFile(sharedFile) ?? [];
    }
  }

  const allSubmissions = listInboxFiles().map((fileName) => buildSubmission(fileName, localMarkers));
  const submissions = allSubmissions.filter((submission) => submission.items.length > 0 || submission.error);
  const processedSubmissions = allSubmissions.length - submissions.length;
  const ownChanges = repoRoot ? buildOwnChanges(localMarkers, sharedMarkers ?? []) : [];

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
    submissions,
    processedSubmissions,
    ownChanges,
  };
}

ipcMain.handle('admin:state', async () => {
  try {
    return await getAdminState();
  } catch (err) {
    return { ok: false, error: `读取状态失败: ${err.message}` };
  }
});

ipcMain.handle('admin:approve', (event, payload) => {
  try {
    const items = Array.isArray(payload) ? payload : [];
    if (!items.length) return { ok: false, error: '请先勾选要批准的改动' };

    const markers = readMarkers();
    const signatures = new Set(markers.map(markerContentKey));
    let applied = 0;
    let skipped = 0;

    for (const item of items) {
      if (!item || (item.type !== 'add' && item.type !== 'update') || !item.marker) {
        skipped++;
        continue;
      }
      const checked = validateMarker(item.marker);
      if (checked.error) {
        skipped++;
        continue;
      }
      const geo = { lng: checked.lng, lat: checked.lat };
      const fields = {
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        lng: checked.lng,
        lat: checked.lat,
      };
      const area = checked.area !== undefined ? (checked.area || '') : null;

      if (item.type === 'update') {
        const id = Number(item.marker.id);
        const index = markers.findIndex((marker) => Number(marker.id) === id);
        if (index === -1) {
          skipped++;
          continue;
        }
        const existing = markers[index];
        const nextArea = area !== null ? area : normalizeArea(existing.area);
        const nextMarker = {
          id: Number(existing.id),
          name: fields.name,
          note: fields.note,
          category: fields.category,
          author: fields.author,
          area: nextArea,
          lng: fields.lng,
          lat: fields.lat,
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
      } else {
        const nextArea = area !== null && area !== '' ? area : guessArea(geo);
        const nextMarker = {
          name: fields.name,
          note: fields.note,
          category: fields.category,
          author: fields.author,
          area: nextArea,
          lng: fields.lng,
          lat: fields.lat,
        };
        const sig = markerContentKey(nextMarker);
        if (signatures.has(sig)) {
          skipped++;
          continue;
        }
        const maxId = markers.reduce((max, marker) => Math.max(max, Number(marker.id) || 0), 0);
        const createdAt =
          typeof item.marker.createdAt === 'string' && item.marker.createdAt
            ? item.marker.createdAt
            : new Date().toISOString();
        markers.push({ id: maxId + 1, ...nextMarker, createdAt });
        signatures.add(sig);
        applied++;
      }
    }

    if (applied > 0) {
      writeMarkers(markers);
    }
    return { ok: true, applied, skipped };
  } catch (err) {
    return { ok: false, error: `批准失败: ${err.message}` };
  }
});

ipcMain.handle('admin:upload', async (event, keysPayload) => {
  const keys = new Set(Array.isArray(keysPayload) ? keysPayload.map(String) : []);
  if (!keys.size) return { ok: false, error: '请先勾选要上传的改动' };

  const repoRoot = findRepoRoot();
  if (!repoRoot) return { ok: false, error: '未找到 GitHub 项目目录，请先点击「选择项目目录」' };

  try {
    const localMarkers = readMarkers();
    const sharedFile = getSharedFile(repoRoot);
    let sharedMarkers = [];
    if (fs.existsSync(sharedFile)) {
      const parsed = readMarkerFile(sharedFile);
      if (!parsed) return { ok: false, error: '仓库中的 shared/markers.json 无法解析，已中止上传' };
      sharedMarkers = parsed;
    }

    const changes = buildOwnChanges(localMarkers, sharedMarkers).filter((change) => keys.has(change.key));
    if (!changes.length) return { ok: false, error: '勾选的改动已不存在，请刷新后重试' };

    const nextShared = sharedMarkers.map((marker) => ({ ...marker }));
    let added = 0;
    let updated = 0;
    let deleted = 0;

    for (const change of changes) {
      const id = Number(change.marker.id);
      if (change.type === 'add') {
        if (nextShared.some((marker) => Number(marker.id) === id)) {
          const maxId = nextShared.reduce((max, marker) => Math.max(max, Number(marker.id) || 0), 0);
          nextShared.push({ ...change.marker, id: maxId + 1 });
        } else {
          nextShared.push({ ...change.marker });
        }
        added++;
      } else if (change.type === 'update') {
        const index = nextShared.findIndex((marker) => Number(marker.id) === id);
        if (index !== -1) {
          nextShared[index] = { ...change.marker };
          updated++;
        }
      } else if (change.type === 'delete') {
        const index = nextShared.findIndex((marker) => Number(marker.id) === id);
        if (index !== -1) {
          nextShared.splice(index, 1);
          deleted++;
        }
      }
    }

    writeJsonFile(sharedFile, nextShared);

    const logs = [];
    try {
      await runGit(repoRoot, ['add', '--', 'shared/markers.json']);
      logs.push('[git add] ok');
      const status = await runGit(repoRoot, ['status', '--porcelain', '--', 'shared/markers.json']);
      if (!status) {
        return { ok: true, added: 0, updated: 0, deleted: 0, pushed: false, log: logs.join('\n') };
      }
      const summary = `data: 更新共享标记数据 (+${added} ~${updated} -${deleted})`;
      await runGit(repoRoot, ['commit', '-m', summary, '--', 'shared/markers.json']);
      logs.push(`[git commit] ${summary}`);
      await runGit(repoRoot, ['push']);
      logs.push('[git push] ok');
      return { ok: true, added, updated, deleted, pushed: true, log: logs.join('\n') };
    } catch (gitErr) {
      const detail = [gitErr?.stdout, gitErr?.stderr, gitErr?.message].filter(Boolean).join('\n').trim();
      logs.push(detail);
      const brief = detail.split(/\r?\n/).find((line) => /error|fatal|rejected|timed?\s*out/i.test(line)) || detail.split(/\r?\n/)[0] || '未知错误';
      return {
        ok: false,
        error: `已写入 shared/markers.json，但提交/推送 GitHub 失败：${brief}`,
        log: logs.join('\n'),
      };
    }
  } catch (err) {
    return { ok: false, error: `上传失败: ${err.message}` };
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
    if (!readMarkerFile(src)) return { ok: false, error: '该文件不是有效的标记数据（应为 JSON 数组）' };

    const inboxDir = getInboxDir();
    fs.mkdirSync(inboxDir, { recursive: true });
    const parsed = path.parse(src);
    let targetName = `${parsed.name}.json`;
    if (fs.existsSync(path.join(inboxDir, targetName))) {
      targetName = `${parsed.name}-${Date.now()}.json`;
    }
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
    if (!isRepoRoot(dir)) {
      return { ok: false, error: '所选文件夹不是本项目的 Git 仓库根目录（需同时包含 .git 和 desktop 文件夹）' };
    }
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
