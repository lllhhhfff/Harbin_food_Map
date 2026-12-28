import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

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

const round6 = (v) => Math.round(v * 1e6) / 1e6;
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const invMercY = (y) => (180 / Math.PI) * (2 * Math.atan(Math.exp(y)) - Math.PI / 2);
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
  const lng = Number(marker?.lng);
  const lat = Number(marker?.lat);
  if (Number.isFinite(lng) && Number.isFinite(lat)) return { lng: round6(lng), lat: round6(lat) };
  return pixelToGeo(marker?.x, marker?.y);
}

function guessArea(geo) {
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

function migrateFile(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${file} 不是标记数组`);
  let converted = 0;
  let filledArea = 0;
  const out = raw.map((marker) => {
    const geo = toGeo(marker);
    if (!geo) throw new Error(`标记 ${marker?.id} 缺少有效坐标`);
    let area = typeof marker.area === 'string' ? marker.area.trim().slice(0, 20) : '';
    if (!area) {
      area = guessArea(geo);
      filledArea++;
    }
    const city = typeof marker.city === 'string' && marker.city.trim() ? marker.city.trim().slice(0, 20) : '哈尔滨市';
    const adcode = typeof marker.adcode === 'string' && marker.adcode.trim()
      ? marker.adcode.trim()
      : MUNICIPALITIES[city] || (city === '哈尔滨市' ? '230100' : '');
    if (marker.lng === undefined || marker.lat === undefined) converted++;
    return {
      id: Number(marker.id),
      name: marker.name,
      note: typeof marker.note === 'string' ? marker.note : '',
      category: marker.category,
      author: typeof marker.author === 'string' ? marker.author : '',
      city,
      adcode,
      area,
      lng: geo.lng,
      lat: geo.lat,
      createdAt: typeof marker.createdAt === 'string' && marker.createdAt ? marker.createdAt : new Date().toISOString(),
    };
  });
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`${path.relative(ROOT_DIR, file)}: ${out.length} 条，坐标转换 ${converted} 条，补充区域 ${filledArea} 条`);
}

const targets = process.argv.slice(2);
const files = targets.length
  ? targets.map((p) => path.resolve(p))
  : [
      path.join(ROOT_DIR, 'shared', 'markers.json'),
      path.join(ROOT_DIR, 'dist', 'HarbinMap-Admin-win32-x64', 'data', 'markers.json'),
    ];

for (const file of files) {
  if (!fs.existsSync(file)) {
    console.log(`跳过（不存在）: ${file}`);
    continue;
  }
  migrateFile(file);
}
