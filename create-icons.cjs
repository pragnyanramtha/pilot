const fs = require('fs');
const path = require('path');

// Simple solid color PNG generator (creates a blue square)
function createPNG(size) {
  // PNG signature
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  
  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(size, 0);  // width
  ihdrData.writeUInt32BE(size, 4);  // height
  ihdrData.writeUInt8(8, 8);        // bit depth
  ihdrData.writeUInt8(2, 9);        // color type (RGB)
  ihdrData.writeUInt8(0, 10);       // compression
  ihdrData.writeUInt8(0, 11);       // filter
  ihdrData.writeUInt8(0, 12);       // interlace
  
  const ihdrChunk = createChunk('IHDR', ihdrData);
  
  // IDAT chunk (image data)
  const zlib = require('zlib');
  const rawData = Buffer.alloc(size * (size * 3 + 1)); // RGB + filter byte per row
  
  // Fill with a gradient blue color
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 3 + 1);
    rawData[rowStart] = 0; // filter byte (none)
    
    for (let x = 0; x < size; x++) {
      const pixelStart = rowStart + 1 + x * 3;
      // Create a simple rounded rectangle with gradient
      const centerX = size / 2;
      const centerY = size / 2;
      const radius = size * 0.35;
      const cornerRadius = size * 0.2;
      
      const dx = Math.abs(x - centerX);
      const dy = Math.abs(y - centerY);
      
      // Simple rounded rect check
      const inRect = dx < radius && dy < radius;
      const inCorner = dx >= radius - cornerRadius && dy >= radius - cornerRadius;
      const cornerDist = Math.sqrt(Math.pow(dx - (radius - cornerRadius), 2) + Math.pow(dy - (radius - cornerRadius), 2));
      const isInside = inRect && (!inCorner || cornerDist <= cornerRadius);
      
      if (isInside) {
        // Blue gradient
        rawData[pixelStart] = 14;     // R
        rawData[pixelStart + 1] = 165; // G
        rawData[pixelStart + 2] = 233; // B
      } else {
        // Transparent (white for RGB)
        rawData[pixelStart] = 255;
        rawData[pixelStart + 1] = 255;
        rawData[pixelStart + 2] = 255;
      }
    }
  }
  
  const compressed = zlib.deflateSync(rawData);
  const idatChunk = createChunk('IDAT', compressed);
  
  // IEND chunk
  const iendChunk = createChunk('IEND', Buffer.alloc(0));
  
  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function createChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  
  const typeBuffer = Buffer.from(type);
  const crcData = Buffer.concat([typeBuffer, data]);
  const crc = crc32(crcData);
  
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc >>> 0);
  
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

// CRC32 implementation
function crc32(buf) {
  let crc = -1;
  for (let i = 0; i < buf.length; i++) {
    crc = crc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return crc ^ -1;
}

const crc32Table = new Int32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crc32Table[i] = c;
}

// Generate icons
const sizes = [16, 32, 48, 128];
const iconsDir = path.join(__dirname, 'dist', 'icons');

if (!fs.existsSync(iconsDir)) {
  fs.mkdirSync(iconsDir, { recursive: true });
}

sizes.forEach(size => {
  const png = createPNG(size);
  const filename = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(filename, png);
  console.log(`Created ${filename}`);
});

console.log('Done!');
