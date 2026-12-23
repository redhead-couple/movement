const filename = 'movement-temporary-cover.webp';

function prepareStarterCover(flow, cover) {
  if (cover === undefined) return null;
  if (!cover || typeof cover.credit !== 'string' || cover.credit.length > 120 ||
      typeof cover.dataUrl !== 'string' || cover.dataUrl.length > 2 * 1024 * 1024 ||
      !/^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(cover.dataUrl)) {
    throw Error('The temporary cover could not be read. Please create the slideshow again.');
  }
  const bytes = Buffer.from(cover.dataUrl.split(',')[1], 'base64');
  if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'RIFF' ||
      bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) + 8 !== bytes.length) {
    throw Error('The temporary cover must be a WebP image.');
  }
  flow.openingImage = filename;
  return bytes;
}

module.exports = {prepareStarterCover, filename};
