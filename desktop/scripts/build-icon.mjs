import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, '..', 'assets');

const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f76707"/>
      <stop offset="1" stop-color="#d9480f"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <path d="M256 84c-86 0-154 66-154 152 0 114 154 196 154 196s154-82 154-196c0-86-68-152-154-152z" fill="#ffffff"/>
  <circle cx="256" cy="234" r="66" fill="#e8590c"/>
  <circle cx="256" cy="234" r="30" fill="#ffffff"/>
</svg>`;

async function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const master = await sharp(Buffer.from(SVG)).resize(512, 512).png().toBuffer();

  await sharp(master).resize(256, 256).png().toFile(path.join(ASSETS_DIR, 'icon.png'));

  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const images = [];
  for (const size of sizes) {
    const png = await sharp(master).resize(size, size).png().toBuffer();
    images.push({ size, png });
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = 6 + images.length * 16;
  const entries = [];
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  const ico = Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
  fs.writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), ico);
  console.log('图标已生成: assets/icon.png, assets/icon.ico');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
