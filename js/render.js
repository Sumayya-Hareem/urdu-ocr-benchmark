// Draws the test pages on a canvas, so the correct text is known exactly.
// The same page id always produces the same picture.

import { hashStr, mulberry32, canvasToBlob } from './util.js';

export const FONTS = {
  nastaliq: {
    label: 'Nastaliq',
    css: '"Noto Nastaliq Urdu", "Urdu Typesetting", serif',
    size: 42,
    lineHeight: 2.2,
  },
  naskh: {
    label: 'Naskh',
    css: '"Noto Naskh Arabic", "Noto Sans Arabic", serif',
    size: 40,
    lineHeight: 1.8,
  },
};

export const CONDITIONS = {
  clean: { label: 'Clean', note: 'Black text on white, no noise.' },
  scan: { label: 'Scanned', note: 'Paper tint, grain, uneven light and a slight softness.' },
  blur: { label: 'Blurred', note: 'Out of focus, as from a shaky phone photo.' },
  skew: { label: 'Skewed', note: 'Rotated by two to three degrees.' },
  lowres: { label: 'Low resolution', note: 'Shrunk to about a third and enlarged again.' },
};

export const condLabel = (c) => CONDITIONS[c]?.label || (c === 'custom' ? 'Your own pages' : String(c));

const WIDTH = 1000;
const PAD = 56;

let fontsReady;
export function ensureFonts() {
  if (!fontsReady) {
    const sample = 'اردو ۱۲۳ abc';
    fontsReady = Promise.all([
      document.fonts.load('42px "Noto Nastaliq Urdu"', sample),
      document.fonts.load('40px "Noto Naskh Arabic"', sample),
      document.fonts.load('16px "IBM Plex Sans"', 'abc'),
    ]).catch(() => {});
  }
  return fontsReady;
}

function wrapLines(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

// Blur by shrinking and enlarging with smoothing. Works in every browser.
function soften(canvas, factor) {
  const small = document.createElement('canvas');
  small.width = Math.max(8, Math.round(canvas.width * factor));
  small.height = Math.max(8, Math.round(canvas.height * factor));
  const sx = small.getContext('2d');
  sx.imageSmoothingQuality = 'high';
  sx.drawImage(canvas, 0, 0, small.width, small.height);
  const cx = canvas.getContext('2d');
  cx.imageSmoothingEnabled = true;
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(small, 0, 0, canvas.width, canvas.height);
}

function addScanNoise(canvas, rnd) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const tilt = rnd() * Math.PI * 2;
  for (let y = 0; y < h; y++) {
    const band = 1 - 0.035 * Math.sin(y / 70 + tilt);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const edge = 1 - 0.09 * Math.pow(x / w, 2) - 0.05 * Math.pow(y / h, 3);
      const k = band * edge;
      const n = (rnd() - 0.5) * 30;
      d[i] = d[i] * k + n;
      d[i + 1] = d[i + 1] * k + n;
      d[i + 2] = d[i + 2] * k + n * 0.9;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(40,36,30,0.55)';
  for (let i = 0; i < 70; i++) {
    const r = 0.6 + rnd() * 1.4;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function skewCanvas(src, angle) {
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const w = Math.ceil(src.width * cos + src.height * sin) + 20;
  const h = Math.ceil(src.width * sin + src.height * cos) + 20;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(angle);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}

export async function renderPageCanvas(spec) {
  await ensureFonts();
  const font = FONTS[spec.font] || FONTS.nastaliq;
  const rnd = mulberry32(hashStr(spec.id));
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = `${font.size}px ${font.css}`;
  probe.direction = 'rtl';
  const lines = wrapLines(probe, spec.text, WIDTH - PAD * 2);
  const box = font.size * font.lineHeight;
  const height = Math.ceil(PAD * 1.3 + lines.length * box);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = spec.cond === 'scan' ? '#efebe0' : '#ffffff';
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = spec.cond === 'scan' ? '#2b2823' : '#111111';
  ctx.font = `${font.size}px ${font.css}`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, i) => {
    ctx.fillText(line, WIDTH - PAD, PAD * 0.55 + i * box + box * 0.66);
  });

  switch (spec.cond) {
    case 'scan':
      addScanNoise(canvas, rnd);
      soften(canvas, 0.8);
      return canvas;
    case 'blur':
      soften(canvas, 0.3);
      return canvas;
    case 'lowres':
      soften(canvas, 0.3);
      return canvas;
    case 'skew': {
      const sign = rnd() < 0.5 ? -1 : 1;
      return skewCanvas(canvas, sign * (2.2 + rnd() * 0.9) * (Math.PI / 180));
    }
    default:
      return canvas;
  }
}

// Page images are cached as PNG blobs, drawn only when asked for.
const blobs = new Map();
const urls = new Map();
const customBlobs = new Map();

export function registerCustomPage(id, blob) {
  customBlobs.set(id, blob);
}

export function pageBlob(spec) {
  if (spec.custom) {
    const b = customBlobs.get(spec.id);
    return b ? Promise.resolve(b) : Promise.reject(new Error('The image for this custom page is no longer in memory. Add it again.'));
  }
  if (!blobs.has(spec.id)) {
    blobs.set(
      spec.id,
      renderPageCanvas(spec).then((c) => canvasToBlob(c, 'image/png'))
    );
  }
  return blobs.get(spec.id);
}

export async function pageUrl(spec) {
  if (!urls.has(spec.id)) {
    const blob = await pageBlob(spec);
    urls.set(spec.id, URL.createObjectURL(blob));
  }
  return urls.get(spec.id);
}

export async function pageDataUrl(spec) {
  const blob = await pageBlob(spec);
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
