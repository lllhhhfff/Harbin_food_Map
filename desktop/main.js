const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const CATEGORIES = new Set(['food', 'fun']);
const DATA_DIR_NAME = 'data';
const DATA_FILE_NAME = 'markers.json';

function getDataFile() {
  const baseDir = app.isPackaged ? path.dirname(app.getPath('exe')) : __dirname;
  return path.join(baseDir, DATA_DIR_NAME, DATA_FILE_NAME);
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

function readMarkers() {
  const file = getDataFile();
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function writeMarkers(markers) {
  const file = getDataFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmpFile = `${file}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(markers, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpFile, file);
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

function createWindow() {
  const win = new BrowserWindow({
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

  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
