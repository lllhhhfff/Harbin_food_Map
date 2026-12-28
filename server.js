import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const PORT = Number(process.env.PORT) || 3000;
const CATEGORIES = new Set(['food', 'fun']);

const db = new DatabaseSync(path.join(DATA_DIR, 'harbin-map.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS markers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('food', 'fun')),
    note TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const app = express();
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const listMarkers = db.prepare(
  'SELECT id, name, category, note, lat, lng, created_at FROM markers ORDER BY id'
);
const insertMarker = db.prepare(
  'INSERT INTO markers (name, category, note, lat, lng, created_at) VALUES (?, ?, ?, ?, ?, ?)'
);
const getMarker = db.prepare(
  'SELECT id, name, category, note, lat, lng, created_at FROM markers WHERE id = ?'
);

app.get('/api/markers', (req, res) => {
  res.json(listMarkers.all());
});

app.post('/api/markers', (req, res) => {
  const { name, category, note, lat, lng } = req.body ?? {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanNote = typeof note === 'string' ? note.trim() : '';
  const cleanCategory = typeof category === 'string' ? category : '';
  const cleanLat = Number(lat);
  const cleanLng = Number(lng);

  if (!cleanName || cleanName.length > 40) {
    return res.status(400).json({ error: '名称不能为空，且不超过 40 个字' });
  }
  if (!CATEGORIES.has(cleanCategory)) {
    return res.status(400).json({ error: '分类只能是「美食」或「好玩」' });
  }
  if (cleanNote.length > 200) {
    return res.status(400).json({ error: '备注不能超过 200 个字' });
  }
  if (
    !Number.isFinite(cleanLat) || !Number.isFinite(cleanLng) ||
    cleanLat < -90 || cleanLat > 90 || cleanLng < -180 || cleanLng > 180
  ) {
    return res.status(400).json({ error: '经纬度不合法' });
  }

  const result = insertMarker.run(
    cleanName,
    cleanCategory,
    cleanNote,
    cleanLat,
    cleanLng,
    new Date().toISOString()
  );
  res.status(201).json(getMarker.get(Number(result.lastInsertRowid)));
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

app.listen(PORT, () => {
  console.log(`哈尔滨美食地图已启动: http://localhost:${PORT}`);
});
