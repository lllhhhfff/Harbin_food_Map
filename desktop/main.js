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
  author: '添加人',
  note: '备注',
  position: '位置',
};

let mainWindow = null;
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
    return { width: Number(meta.width) || 0, height: Number(meta.height) || 0 };
  } catch {
    return { width: 0, height: 0 };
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

function validateFields(payload) {
  const data = payload ?? {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const note = typeof data.note === 'string' ? data.note.trim() : '';
  const author = typeof data.author === 'string' ? data.author.trim() : '';
  const category = typeof data.category === 'string' ? data.category : '';

  if (!name || name.length > 40) return { error: '名称不能为空，且不超过 40 个字' };
  if (!CATEGORIES.has(category)) return { error: '分类只能是「美食」或「好玩」' };
  if (author.length > 20) return { error: '添加人不能超过 20 个字' };
  if (note.length > 200) return { error: '备注不能超过 200 个字' };

  const fields = { name, note, category };
  if (data.author !== undefined) fields.author = author;
  return fields;
}

function validateMarker(payload) {
  const fields = validateFields(payload);
  if (fields.error) return fields;

  const x = Number(payload?.x);
  const y = Number(payload?.y);
  const { width, height } = getMapSize();
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) {
    return { error: '标记位置不合法' };
  }
  return { ...fields, x: Math.round(x), y: Math.round(y) };
}

function normalizeMarker(marker) {
  const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  return {
    name: typeof marker?.name === 'string' ? marker.name : '',
    category: typeof marker?.category === 'string' ? marker.category : '',
    author: typeof marker?.author === 'string' ? marker.author : '',
    note: typeof marker?.note === 'string' ? marker.note : '',
    x: Math.round(num(marker?.x)),
    y: Math.round(num(marker?.y)),
  };
}

function markerContentKey(marker) {
  const n = normalizeMarker(marker);
  return JSON.stringify([n.name, n.category, n.author, n.note, n.x, n.y]);
}

function sameContent(a, b) {
  return markerContentKey(a) === markerContentKey(b);
}

function categoryLabel(value) {
  if (value === 'food') return '美食';
  if (value === 'fun') return '好玩';
  return String(value ?? '');
}

function displayValue(field, marker) {
  if (field === 'category') return categoryLabel(marker.category);
  if (field === 'position') return `(${marker.x}, ${marker.y})`;
  if (field === 'author') return marker.author || '（未填写）';
  if (field === 'note') return marker.note || '（无）';
  return marker.name;
}

function diffFields(before, after) {
  const a = normalizeMarker(before);
  const b = normalizeMarker(after);
  const fields = [];
  for (const field of ['name', 'category', 'author', 'note']) {
    if (a[field] !== b[field]) {
      fields.push({ field, label: FIELD_LABELS[field], before: displayValue(field, a), after: displayValue(field, b) });
    }
  }
  if (a.x !== b.x || a.y !== b.y) {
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
    const submitted = {
      name: checked.name,
      note: checked.note,
      category: checked.category,
      author: checked.author ?? '',
      x: checked.x,
      y: checked.y,
    };
    const submitId = Number(entry?.id);
    if (Number.isFinite(submitId)) seenIds.add(submitId);

    const existing = Number.isFinite(submitId) ? localById.get(submitId) : null;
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

function notifyMarkersChanged() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('markers:changed');
  }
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

ipcMain.handle('markers:list', () => {
  try {
    return { ok: true, data: readMarkers() };
  } catch (err) {
    return { ok: false, error: `读取数据失败: ${err.message}` };
  }
});

ipcMain.handle('markers:add', (event, payload) => {
  try {
    const checked = validateMarker(payload);
    if (checked.error) return { ok: false, error: checked.error };

    const markers = readMarkers();
    const maxId = markers.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0);
    const marker = {
      id: maxId + 1,
      name: checked.name,
      note: checked.note,
      category: checked.category,
      author: checked.author ?? '',
      x: checked.x,
      y: checked.y,
      createdAt: new Date().toISOString(),
    };
    markers.push(marker);
    writeMarkers(markers);
    return { ok: true, data: marker };
  } catch (err) {
    return { ok: false, error: `保存失败: ${err.message}` };
  }
});

ipcMain.handle('markers:update', (event, payload) => {
  try {
    const id = Number(payload?.id);
    const markers = readMarkers();
    const index = markers.findIndex((item) => Number(item.id) === id);
    if (index === -1) return { ok: false, error: '标记不存在或已被删除' };

    const fields = validateFields(payload);
    if (fields.error) return { ok: false, error: fields.error };

    markers[index] = { ...markers[index], ...fields };
    writeMarkers(markers);
    return { ok: true, data: markers[index] };
  } catch (err) {
    return { ok: false, error: `保存失败: ${err.message}` };
  }
});

ipcMain.handle('markers:delete', (event, id) => {
  try {
    const targetId = Number(id);
    const markers = readMarkers();
    const remaining = markers.filter((item) => Number(item.id) !== targetId);
    if (remaining.length === markers.length) {
      return { ok: false, error: '标记不存在或已被删除' };
    }
    writeMarkers(remaining);
    return { ok: true, data: { id: targetId } };
  } catch (err) {
    return { ok: false, error: `删除失败: ${err.message}` };
  }
});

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
      const fields = {
        name: checked.name,
        note: checked.note,
        category: checked.category,
        author: checked.author ?? '',
        x: checked.x,
        y: checked.y,
      };

      if (item.type === 'update') {
        const id = Number(item.marker.id);
        const index = markers.findIndex((marker) => Number(marker.id) === id);
        if (index === -1 || sameContent(markers[index], fields)) {
          skipped++;
          continue;
        }
        signatures.delete(markerContentKey(markers[index]));
        markers[index] = { ...markers[index], ...fields };
        signatures.add(markerContentKey(markers[index]));
        applied++;
      } else {
        const sig = markerContentKey(fields);
        if (signatures.has(sig)) {
          skipped++;
          continue;
        }
        const maxId = markers.reduce((max, marker) => Math.max(max, Number(marker.id) || 0), 0);
        const createdAt =
          typeof item.marker.createdAt === 'string' && item.marker.createdAt
            ? item.marker.createdAt
            : new Date().toISOString();
        markers.push({ id: maxId + 1, ...fields, createdAt });
        signatures.add(sig);
        applied++;
      }
    }

    if (applied > 0) {
      writeMarkers(markers);
      notifyMarkersChanged();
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
      title: '选择提交文件（markers.json）',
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

ipcMain.handle('admin:open', () => {
  createAdminWindow();
  return { ok: true };
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    title: '哈尔滨美食地图',
    backgroundColor: '#e9eef3',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  return mainWindow;
}

function createAdminWindow() {
  if (adminWindow && !adminWindow.isDestroyed()) {
    if (adminWindow.isMinimized()) adminWindow.restore();
    adminWindow.show();
    adminWindow.focus();
    return adminWindow;
  }

  adminWindow = new BrowserWindow({
    width: 1080,
    height: 820,
    minWidth: 880,
    minHeight: 620,
    title: '哈尔滨美食地图 · 管理员界面',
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
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const adminOnly = process.argv.includes('--admin');
    if (adminOnly) {
      createAdminWindow();
    } else {
      createWindow();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        if (process.argv.includes('--admin')) createAdminWindow();
        else createWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
