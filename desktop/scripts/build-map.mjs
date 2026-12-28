import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const CACHE_DIR = path.join(__dirname, '.tile-cache');
const OUT_FILE = path.join(DESKTOP_DIR, 'assets', 'harbin-map.jpg');
const META_FILE = path.join(DESKTOP_DIR, 'assets', 'map-meta.json');

const ZOOM = 15;
const STYLE = 8;
const BOUNDS = { north: 45.875, south: 45.68, west: 126.47, east: 126.76 };
const CONCURRENCY = 8;
const MAX_RETRIES = 4;
const TILE_SIZE = 256;

function lngToTileX(lng, z) {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

function latToTileY(lat, z) {
  const rad = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
}

function tileXToLng(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

function tileYToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

const xMin = lngToTileX(BOUNDS.west, ZOOM);
const xMax = lngToTileX(BOUNDS.east, ZOOM);
const yMin = latToTileY(BOUNDS.north, ZOOM);
const yMax = latToTileY(BOUNDS.south, ZOOM);
const cols = xMax - xMin + 1;
const rows = yMax - yMin + 1;
const width = cols * TILE_SIZE;
const height = rows * TILE_SIZE;

function tileUrl(x, y) {
  const host = 1 + ((x + y) % 4);
  return `https://webrd0${host}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=${STYLE}&x=${x}&y=${y}&z=${ZOOM}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchTile(x, y) {
  const cacheFile = path.join(CACHE_DIR, `${ZOOM}_${x}_${y}.png`);
  if (fs.existsSync(cacheFile) && fs.statSync(cacheFile).size > 0) {
    return fs.readFileSync(cacheFile);
  }

  let lastError;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(tileUrl(x, y), {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 HarbinMapOffline/1.0',
          Referer: 'https://www.amap.com/',
        },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (!type.includes('image')) throw new Error(`unexpected content-type: ${type}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 60 || buf.readUInt32BE(0) !== 0x89504e47) {
        throw new Error(`invalid png: ${buf.length} bytes`);
      }
      const meta = await sharp(buf).metadata();
      if (meta.width !== TILE_SIZE || meta.height !== TILE_SIZE) {
        throw new Error(`unexpected tile size: ${meta.width}x${meta.height}`);
      }
      fs.writeFileSync(cacheFile, buf);
      return buf;
    } catch (err) {
      lastError = err;
      if (attempt < MAX_RETRIES) await sleep(500 * attempt);
    }
  }
  throw new Error(`下载瓦片失败 (${x},${y}): ${lastError?.message}`);
}

async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });

  const tiles = [];
  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) tiles.push({ x, y });
  }

  console.log(`范围: 缩放 ${ZOOM}, ${cols} x ${rows} = ${tiles.length} 张瓦片, 输出 ${width} x ${height}px`);

  const canvas = Buffer.alloc(width * height * 3);
  let done = 0;
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < tiles.length) {
      const index = nextIndex++;
      const { x, y } = tiles[index];
      const buf = await fetchTile(x, y);
      const raw = await sharp(buf).removeAlpha().raw().toBuffer();
      if (raw.length !== TILE_SIZE * TILE_SIZE * 3) {
        throw new Error(`瓦片尺寸异常 (${x},${y}): ${raw.length} 字节`);
      }
      const left = (x - xMin) * TILE_SIZE;
      const top = (y - yMin) * TILE_SIZE;
      for (let r = 0; r < TILE_SIZE; r++) {
        const srcStart = r * TILE_SIZE * 3;
        const dstStart = ((top + r) * width + left) * 3;
        raw.copy(canvas, dstStart, srcStart, srcStart + TILE_SIZE * 3);
      }
      done++;
      if (done % 50 === 0 || done === tiles.length) {
        console.log(`进度: ${done}/${tiles.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  console.log('正在合成地图图片…');
  await sharp(canvas, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 82, progressive: true })
    .toFile(OUT_FILE);

  const meta = {
    file: 'harbin-map.jpg',
    width,
    height,
    tileZoom: ZOOM,
    tileRange: { xMin, xMax, yMin, yMax },
    bounds: {
      north: tileYToLat(yMin, ZOOM),
      south: tileYToLat(yMax + 1, ZOOM),
      west: tileXToLng(xMin, ZOOM),
      east: tileXToLng(xMax + 1, ZOOM),
    },
    source: '高德地图',
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2) + '\n');

  const sizeMB = (fs.statSync(OUT_FILE).size / 1024 / 1024).toFixed(1);
  console.log(`完成: ${OUT_FILE} (${sizeMB} MB)`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
