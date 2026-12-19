// Used by the Library. Lettering is drawn locally so names and
// titles are reproduced exactly, regardless of the image generation provider.
const MovementCover = (() => {
  const defaultSize = {width: 1922, height: 818};

  function linesFor(context, text, maxWidth) {
    const lines = [];
    let line = '';
    for (const word of text.trim().split(/\s+/u)) {
      const next = line ? line + ' ' + word : word;
      if (line && context.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  function lettering(context, title, credit, centered = false) {
    const {width, height} = context.canvas;
    // Keep the starter's text inside the central 16:9 area of a cinematic cover.
    const available = (centered ? Math.min(width, height * 16 / 9) : width) * 0.84;
    const x = centered ? width / 2 : (width - available) / 2;
    context.textAlign = centered ? 'center' : 'left';
    let size = Math.min(height * 0.14, width * 0.105), lines;
    do {
      context.font = '500 ' + size + 'px Georgia, serif';
      lines = linesFor(context, title, available);
      if (lines.length * size * 1.18 <= height * 0.54 || size <= 12) break;
      size *= 0.9;
    } while (true);
    const creditSize = Math.min(size * 0.48, height * 0.052);
    const spacing = size * 1.18;
    let y = (height - (lines.length * spacing + (credit ? creditSize * 1.9 : 0))) / 2;
    context.textBaseline = 'top';
    context.fillStyle = '#fffaf0';
    for (const line of lines) {
      context.fillText(line, x, y, available);
      y += spacing;
    }
    if (credit) {
      context.font = '400 ' + creditSize + 'px system-ui, sans-serif';
      context.fillStyle = '#f1e9d9';
      context.fillText(credit, x, y + creditSize * 0.45, available);
    }
  }

  function canvasFor(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    return canvas.getContext('2d', {alpha: false});
  }

  function base(context) {
    const {width, height} = context.canvas;
    const fill = context.createLinearGradient(0, height, width, 0);
    fill.addColorStop(0, '#173b36');
    fill.addColorStop(0.65, '#385a50');
    fill.addColorStop(1, '#758574');
    context.fillStyle = fill;
    context.fillRect(0, 0, width, height);
  }

  async function drawImage(context, src) {
    const image = new Image();
    image.src = src;
    await image.decode();
    const {width, height} = context.canvas;
    const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  }

  function starter(title, credit = '') {
    const context = canvasFor(defaultSize);
    base(context);
    lettering(context, title.trim(), credit.trim(), true);
    return {dataUrl: context.canvas.toDataURL('image/webp', 0.94), credit: credit.trim()};
  }

  async function compose(size, sources, title = '', credit = '') {
    const context = canvasFor(size);
    context.fillStyle = '#161b19';
    context.fillRect(0, 0, size.width, size.height);
    for (const src of sources) await drawImage(context, src);
    if (title) {
      const shade = context.createLinearGradient(0, 0, size.width, 0);
      shade.addColorStop(0, 'rgba(0,0,0,0.78)');
      shade.addColorStop(1, 'rgba(0,0,0,0.23)');
      context.fillStyle = shade;
      context.fillRect(0, 0, size.width, size.height);
      lettering(context, title, credit);
    }
    // The existing approval path inspects JPEG/PNG and publishes WebP.
    const dataUrl = context.canvas.toDataURL('image/jpeg', 0.95);
    return {source: 'upload', dataUrl, filename: 'opening-cover.jpg'};
  }
  return {starter, compose};
})();
