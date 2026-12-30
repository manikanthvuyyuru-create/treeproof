import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import zlib from "zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, "../../frontend/assets/icons");
fs.mkdirSync(outDir, { recursive: true });

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function makeIcon(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const s = size / 512;
  const corner = 112 * s;
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 3 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      let r = 0x17, g = 0x6B, b = 0x3A;
      // background white outside rounded corners
      const inCorner = (cx, cy) => (x - cx) ** 2 + (y - cy) ** 2 <= corner * corner;
      if ((x < corner && y < corner && !inCorner(corner, corner)) ||
          (x > size - corner && y < corner && !inCorner(size - corner, corner)) ||
          (x < corner && y > size - corner && !inCorner(corner, size - corner)) ||
          (x > size - corner && y > size - corner && !inCorner(size - corner, size - corner))) {
        r = 0xFF; g = 0xFF; b = 0xFF;
      }
      // Tree canopy (accent green triangles) + trunk
      const canopyTri = (apexY, halfW, baseY) => {
        if (y >= apexY && y <= baseY) {
          const t = (y - apexY) / (baseY - apexY);
          return Math.abs(x - 256 * s) <= halfW * s * t;
        }
        return false;
      };
      if (x >= 230 * s && x <= 282 * s && y >= 340 * s && y <= 426 * s) { r = 0xFF; g = 0xFF; b = 0xFF; }
      if (canopyTri(86 * s, 130 * s, 246 * s) || canopyTri(160 * s, 142 * s, 344 * s)) {
        r = 0xA3; g = 0xD9; b = 0x77;
      }
      const idx = rowStart + 1 + x * 3;
      raw[idx] = r; raw[idx + 1] = g; raw[idx + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0))
  ]);
  return png;
}

fs.writeFileSync(path.join(outDir, "icon-192.png"), makeIcon(192));
fs.writeFileSync(path.join(outDir, "icon-512.png"), makeIcon(512));
console.log("Generated PNG icons in", outDir);
