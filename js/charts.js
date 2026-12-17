// Charts are hand-built SVG so they can also be turned into PNG for the
// share image and the reports. Every chart has a table twin.

import { esc, pct, abs, hexToRgb, rgbToHex, contrast, canvasToBlob } from './util.js';

export const INK = '#191919';
export const MUTED = '#666666';
export const GRID = '#e7e7e7';
export const AXIS = '#c2c2c2';
const FONT = '"IBM Plex Sans", system-ui, sans-serif';

// Blue sequential ramp, light to dark.
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'].map(hexToRgb);

export function rampColor(t) {
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  return rgbToHex(RAMP[i].map((v, k) => v + (RAMP[i + 1][k] - v) * f));
}

function inkOn(hex) {
  const rgb = hexToRgb(hex);
  return contrast(rgb, hexToRgb(INK)) >= contrast(rgb, [255, 255, 255]) ? INK : '#ffffff';
}

export function niceMax(v, floor = 0.05) {
  const steps = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.75, 1];
  const m = Math.max(v * 1.12, floor);
  return steps.find((s) => s >= m) || Math.ceil(m * 10) / 10;
}

function ticks(max, step) {
  step = step || (max <= 0.1 ? 0.025 : max <= 0.25 ? 0.05 : max <= 0.5 ? 0.1 : 0.25);
  const out = [];
  for (let t = 0; t <= max + 1e-9; t += step) out.push(+t.toFixed(4));
  return out;
}

// Scale for seconds-per-page charts.
export function secondsScale(v) {
  const table = [[2, 0.5], [4, 1], [5, 1], [10, 2], [20, 5], [40, 10], [60, 15], [120, 30], [300, 60], [600, 120]];
  const hit = table.find(([m]) => m >= v * 1.12) || [Math.ceil(v * 1.12), Math.ceil(v / 4)];
  return { max: hit[0], step: hit[1] };
}

// Path with a 4px round on the right end only, flat at the baseline.
function barPath(x, y, w, h, r = 4) {
  if (w <= 0) return '';
  r = Math.min(r, w, h / 2);
  return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
}

// Room for the row labels, sized to the longest one.
function labelWidth(labels) {
  const longest = Math.max(0, ...labels.map((l) => String(l).length));
  return Math.min(300, Math.max(120, Math.ceil(longest * 7.6) + 30));
}

// Split a label into lines of at most n characters, breaking at spaces.
function wrapLabel(text, n) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if (line && (line + ' ' + w).length > n) {
      lines.push(line);
      line = w;
    } else line = line ? line + ' ' + w : w;
  }
  if (line) lines.push(line);
  return lines;
}

function textLines(x, y, lines, { anchor = 'start', size = 14, fill = INK, lh = 16, weight = 400 } = {}) {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}">${lines
    .map((l, i) => `<tspan x="${x}" dy="${i ? lh : 0}">${esc(l)}</tspan>`)
    .join('')}</text>`;
}

function wrap(width, height, body, label) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}" font-family='${FONT}'><rect width="${width}" height="${height}" fill="#ffffff"/>${body}</svg>`;
}

/* ---------- Horizontal bars, one per engine ---------- */

export function barsSVG({ rows, width = 720, max, tickStep, format = (v) => pct(v), axisLabel = '', label = 'Bar chart' }) {
  const narrow = width < 480;
  const left = narrow ? 20 : labelWidth(rows.map((r) => r.label));
  const right = narrow ? 64 : 86;
  const top = 12;
  const rowH = narrow ? 62 : 46;
  const barH = 20;
  const axisH = narrow ? 50 : 44;
  const vals = rows.map((r) => r.value).filter((v) => v != null);
  const m = max || niceMax(Math.max(0, ...vals));
  const plotW = width - left - right;
  const height = top + rows.length * rowH + axisH;
  const x = (v) => left + (v / m) * plotW;
  let g = '';
  const tk = ticks(m, tickStep);
  const thin = narrow && tk.length > 4 ? tk.filter((_, i) => i % 2 === 0) : tk;
  for (const t of tk) {
    g += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${height - axisH}" stroke="${t === 0 ? AXIS : GRID}" stroke-width="1"/>`;
    if (thin.includes(t)) g += `<text x="${x(t)}" y="${height - axisH + 18}" text-anchor="middle" font-size="12" fill="${MUTED}">${esc(format(t, true))}</text>`;
  }
  if (axisLabel) {
    g += `<text x="${left + plotW / 2}" y="${height - 8}" text-anchor="middle" font-size="12" fill="${MUTED}">${esc(axisLabel)}</text>`;
  }
  rows.forEach((r, i) => {
    const rowTop = top + i * rowH;
    const cy = narrow ? rowTop + 38 : rowTop + rowH / 2;
    if (narrow) g += `<text x="${left}" y="${rowTop + 15}" font-size="14" fill="${INK}">${esc(r.label)}</text>`;
    else g += `<text x="${left - 14}" y="${cy + 4.5}" text-anchor="end" font-size="14" fill="${INK}">${esc(r.label)}</text>`;
    if (r.value == null) {
      g += `<text x="${left + 8}" y="${cy + 4.5}" font-size="13" fill="${MUTED}">${esc(r.note || 'no results')}</text>`;
      return;
    }
    const w = Math.max(2, x(r.value) - left);
    g += `<path d="${barPath(left, cy - barH / 2, w, barH)}" fill="${r.color}"><title>${esc(r.label)}: ${esc(format(r.value))}</title></path>`;
    g += `<text x="${left + w + 8}" y="${cy + 4.5}" font-size="14" font-weight="600" fill="${INK}">${esc(format(r.value))}</text>`;
  });
  return wrap(width, height, g, label);
}

/* ---------- Heat map ---------- */

export function heatmapSVG({ rows, cols, values, width = 720, format = (v) => pct(v), label = 'Heat map', max }) {
  const narrow = width < 480;
  const left = narrow ? 92 : labelWidth(rows);
  const plotW = width - left - 8;
  const cellW = plotW / cols.length;
  const rowChars = narrow ? 12 : 99;
  const colChars = Math.max(6, Math.floor(cellW / 6.8));
  const colLines = cols.map((c) => wrapLabel(c, colChars));
  const head = Math.max(...colLines.map((l) => l.length));
  const top = 24 + head * 15;
  const cellH = narrow ? 50 : 42;
  const gap = 2;
  const flat = values.flat().filter((v) => v != null);
  const m = max || Math.max(0.01, ...flat);
  const height = top + rows.length * cellH + 12;
  let g = '';
  cols.forEach((c, j) => {
    g += textLines(left + j * cellW + cellW / 2, top - 8 - (colLines[j].length - 1) * 15, colLines[j], { anchor: 'middle', size: 13, fill: MUTED, lh: 15 });
  });
  rows.forEach((r, i) => {
    const y = top + i * cellH;
    const lines = wrapLabel(r, rowChars);
    g += textLines(left - 12, y + cellH / 2 + 4.5 - (lines.length - 1) * 8, lines, { anchor: 'end', size: narrow ? 13 : 14, lh: 16 });
    cols.forEach((c, j) => {
      const v = values[i][j];
      const x = left + j * cellW;
      if (v == null) {
        g += `<rect x="${x + gap / 2}" y="${y + gap / 2}" width="${cellW - gap}" height="${cellH - gap}" fill="#f4f4f4"/>`;
        g += `<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4.5}" text-anchor="middle" font-size="13" fill="${MUTED}">–</text>`;
        return;
      }
      const fill = rampColor(v / m);
      g += `<rect x="${x + gap / 2}" y="${y + gap / 2}" width="${cellW - gap}" height="${cellH - gap}" rx="3" fill="${fill}"><title>${esc(r)}, ${esc(c)}: ${esc(format(v))}</title></rect>`;
      g += `<text x="${x + cellW / 2}" y="${y + cellH / 2 + 4.5}" text-anchor="middle" font-size="${narrow ? 13 : 14}" font-weight="600" fill="${inkOn(fill)}">${esc(format(v))}</text>`;
    });
  });
  return wrap(width, height, g, label);
}

/* ---------- Table twin ---------- */

export function tableHTML({ head, rows, firstColHead = '' }) {
  const th = [firstColHead, ...head].map((h, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('');
  const tr = rows
    .map(
      (r) =>
        `<tr><th scope="row">${esc(r[0])}</th>${r
          .slice(1)
          .map((c) => `<td class="num">${esc(c)}</td>`)
          .join('')}</tr>`
    )
    .join('');
  return `<table class="data"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

/* ---------- SVG to PNG ---------- */

let fontCss;
async function fontFaces() {
  if (fontCss) return fontCss;
  const pull = async (file, weight) => {
    const buf = await (await fetch(abs('fonts/' + file))).arrayBuffer();
    let bin = '';
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `@font-face{font-family:"IBM Plex Sans";font-weight:${weight};src:url(data:font/woff2;base64,${btoa(bin)}) format("woff2");}`;
  };
  try {
    fontCss = (await Promise.all([pull('ibm-plex-sans-latin-400-normal.woff2', 400), pull('ibm-plex-sans-latin-600-normal.woff2', 600)])).join('');
  } catch {
    fontCss = '';
  }
  return fontCss;
}

export async function svgToCanvas(svg, scale = 2) {
  const css = await fontFaces();
  const withFonts = svg.replace('<rect', `<style>${css}</style><rect`);
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const w = Math.round(+m[1]);
  const h = Math.round(+m[2]);
  const url = URL.createObjectURL(new Blob([withFonts], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((res, rej) => {
      img.onload = res;
      img.onerror = () => rej(new Error('Could not draw the chart as an image.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function svgToPngBlob(svg, scale = 2) {
  return canvasToBlob(await svgToCanvas(svg, scale), 'image/png');
}

/* ---------- Character diff, as HTML ---------- */

// Reference text with the mistakes marked. Strikethrough: missed.
// Wavy underline: wrong letter. Boxed (in the output line): extra.
export function diffHTML(ops) {
  let ref = '';
  let hyp = '';
  for (const o of ops) {
    if (o.t === 'eq') {
      ref += esc(o.r);
      hyp += esc(o.h);
    } else if (o.t === 'sub') {
      ref += `<mark class="sub">${esc(o.r)}</mark>`;
      hyp += `<mark class="sub">${esc(o.h)}</mark>`;
    } else if (o.t === 'del') {
      ref += `<mark class="del">${esc(o.r)}</mark>`;
    } else {
      hyp += `<mark class="ins">${esc(o.h)}</mark>`;
    }
  }
  return { ref, hyp };
}
