// Generates plain placeholder PWA icons (blue square + white "К"-like block letter) with node zlib.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const BLUE: [number, number, number] = [10, 79, 179];
const WHITE: [number, number, number] = [255, 255, 255];

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

// letter К in a unit box [0,1]^2: stem + two diagonal arms
function inLetter(x: number, y: number): boolean {
  const t = 0.12;
  if (x >= 0.1 && x <= 0.1 + t && y >= 0 && y <= 1) return true;
  const my = 0.5;
  // upper arm: from (0.1+t, 0.5) to (1, 0); lower arm: to (1, 1)
  for (const dir of [-1, 1]) {
    const ex = 0.1 + t + (y - my) * 0 ;
    void ex;
    const yy = my + dir * ((x - (0.1 + t)) / (1 - (0.1 + t))) * 0.5;
    if (x >= 0.1 + t && Math.abs(y - yy) <= t * 0.75) return true;
  }
  return false;
}

function png(size: number, letterFrac: number): Buffer {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const box = size * letterFrac;
  const off = (size - box) / 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const on = inLetter((x - off) / box, (y - off) / box)
        && x >= off && x < off + box && y >= off && y < off + box;
      const c = on ? WHITE : BLUE;
      const i = y * (size * 3 + 1) + 1 + x * 3;
      raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, 0.6));
writeFileSync('public/icons/icon-512.png', png(512, 0.6));
// maskable: letter within the central 60% safe zone (80% circle is guaranteed visible)
writeFileSync('public/icons/maskable-512.png', png(512, 0.5));
