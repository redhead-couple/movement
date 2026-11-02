const path = require('node:path');
const IMAGE_MIME = Object.freeze({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.bmp': 'image/bmp' });

// nativeImage is an optimization, not the authority on browser-supported formats.
// The renderer validates every returned preview with Image before choosing IDs
// to commit. A fallback uses the exact immutable source bytes, never a file URL.
function createImageImportPreview(nativeImage, bytes, filename) {
  const mime = IMAGE_MIME[path.extname(filename).toLowerCase()];
  if (!mime) throw new Error('Unsupported image type.');
  const image = nativeImage.createFromBuffer(bytes);
  if (!image.isEmpty()) return image.resize({ width: 160 }).toDataURL();
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

module.exports = { createImageImportPreview };
