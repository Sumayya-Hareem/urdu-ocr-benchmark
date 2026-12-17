// Excel, Word, PDF, share image and raw JSON. Libraries are fetched from this
// site's own /vendor folder only when an export is asked for.

import { abs, loadScript, esc, pct, download, stamp, longDate } from './util.js';
import { FONTS, condLabel } from './render.js';
import { CATEGORIES } from './corpus.js';
import { scorePair } from './score.js';
import { engineById } from './engines.js';
import { state } from './state.js';
import { summaryText } from './model.js';
import { barsSVG, heatmapSVG, svgToPngBlob, svgToCanvas, niceMax, diffHTML, INK, MUTED } from './charts.js';

export const TITLE = 'Urdu OCR benchmark';

export const METHOD = [
  {
    h: 'What is tested',
    p: 'Short Urdu passages written for this project, so the correct text is known exactly. Each passage is drawn onto a page image in a chosen font (Nastaliq or Naskh) and under a chosen condition: clean, scanned, blurred, skewed or low resolution. Pages you add yourself are scored against the text you type in.',
  },
  {
    h: 'How a page is read',
    p: 'Every engine gets the same PNG image. The hosted models are asked once, with the same instruction, to transcribe the image and return the text only. Tesseract runs in your browser with its Urdu model. The raw output is stored before any scoring, so changing the scoring rules never needs a new run.',
  },
  {
    h: 'How it is scored',
    p: 'Both texts are first normalised: Unicode NFKC, diacritics and invisible direction marks removed, look-alike Arabic and Urdu letters unified (ي ى → ی, ك → ک, ه → ہ) and Arabic, Urdu and Western digits treated as the same number. Punctuation can be ignored too. The character error rate (CER) is the number of single-character edits needed to turn the output into the correct text, divided by the length of the correct text. The word error rate (WER) is the same count over whole words.',
  },
  {
    h: 'How results are combined',
    p: 'Totals are pooled, not averaged: all edits divided by all characters (or words). A long page therefore counts for more than a short one. Calls that failed, for example because of a wrong key or a rate limit, are left out of the scores and counted separately.',
  },
  {
    h: 'What to keep in mind',
    p: 'A short synthetic test is a snapshot, not a verdict. Results depend on the model version, the prompt and the page design, and the pages here are cleaner than most real documents. Treat the ranking as a starting point and repeat it on your own pages before choosing a tool.',
  },
];

const engineLabel = (e) => (e.simulated ? `${e.name} (simulated)` : e.name);
const metricName = (m) => (m === 'wer' ? 'Word error rate' : 'Character error rate');

/* ---------- Shared content ---------- */

export function worstRows(model, count = 6) {
  const pool = model.rows.filter((r) => !r.error);
  const real = pool.filter((r) => !engineById(r.engineId).simulated);
  const from = real.length ? real : pool;
  return from
    .filter((r) => r.edits > 0)
    .sort((a, b) => b.cer - a.cer)
    .slice(0, count)
    .map((r) => {
      const s = scorePair(r.page.text, r.text, model.scoring, true);
      return { ...r, ops: s.ops, engine: engineById(r.engineId) };
    });
}

export function report(model) {
  const e = model.engines;
  const m = model.metric;
  const bars = model.ranked.map((x) => ({ label: engineLabel(x), value: x[m], color: x.color }));
  const failedOnly = e.filter((x) => x.pages === 0).map((x) => ({ label: engineLabel(x), value: null, color: x.color, note: 'every call failed' }));
  const condVals = e.map((x) => model.conds.map((c) => model.byCond[x.id][c]?.[m] ?? null));
  const catVals = e.map((x) => model.cats.map((c) => model.byCat[x.id][c]?.[m] ?? null));
  return {
    title: TITLE,
    date: longDate(model.generatedAt),
    summary: summaryText(model),
    metric: m,
    metricName: metricName(m),
    bars: [...bars, ...failedOnly],
    engines: e,
    condLabels: model.conds.map((c) => condLabel(c)),
    catLabels: model.cats.map((c) => CATEGORIES[c].label),
    condVals,
    catVals,
    worst: worstRows(model),
    pagesN: model.pages.length,
    simulated: model.hasSimulated,
    onlySimulated: model.onlySimulated,
  };
}

export async function chartImages(model) {
  const r = report(model);
  const out = {};
  const max = niceMax(Math.max(0, ...r.bars.map((b) => b.value ?? 0)));
  const barsSvg = barsSVG({
    rows: r.bars,
    max,
    axisLabel: r.metricName + ' (lower is better)',
    label: r.metricName + ' by engine',
  });
  out.bars = { svg: barsSvg, blob: await svgToPngBlob(barsSvg, 2) };
  const names = r.engines.map(engineLabel);
  if (r.condLabels.length) {
    const svg = heatmapSVG({ rows: names, cols: r.condLabels, values: r.condVals, label: r.metricName + ' by page condition' });
    out.cond = { svg, blob: await svgToPngBlob(svg, 2) };
  }
  if (r.catLabels.length) {
    const svg = heatmapSVG({ rows: names, cols: r.catLabels, values: r.catVals, label: r.metricName + ' by text type' });
    out.cat = { svg, blob: await svgToPngBlob(svg, 2) };
  }
  return out;
}

const dims = (svg) => {
  const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  return { w: +m[1], h: +m[2] };
};
const u8 = async (blob) => new Uint8Array(await blob.arrayBuffer());
const fileName = (ext) => `urdu-ocr-benchmark-${stamp()}.${ext}`;

/* ---------- Excel ---------- */

export async function exportXLSX(model) {
  await loadScript(abs('vendor/xlsx.full.min.js'));
  const X = window.XLSX;
  const r = report(model);
  const wb = X.utils.book_new();

  const addSheet = (name, aoa, widths, percentCols = [], secondsCols = []) => {
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = widths.map((wch) => ({ wch }));
    const range = X.utils.decode_range(ws['!ref']);
    for (let R = 1; R <= range.e.r; R++) {
      for (const C of percentCols) {
        const cell = ws[X.utils.encode_cell({ r: R, c: C })];
        if (cell && typeof cell.v === 'number') cell.z = '0.0%';
      }
      for (const C of secondsCols) {
        const cell = ws[X.utils.encode_cell({ r: R, c: C })];
        if (cell && typeof cell.v === 'number') cell.z = '0.0';
      }
    }
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };
    X.utils.book_append_sheet(wb, ws, name);
  };

  const sim = r.simulated ? ' Simulated engines are marked and are not real OCR results.' : '';
  addSheet(
    'Summary',
    [
      ['Engine', 'Pages scored', 'Calls failed', 'Character error rate', 'Word error rate', 'Seconds per page', 'Real engine'],
      ...r.engines.map((e) => [engineLabel(e), e.pages, e.failed, e.cer, e.wer, e.avgMs == null ? null : +(e.avgMs / 1000).toFixed(2), e.simulated ? 'No (simulated)' : 'Yes']),
      [],
      [r.summary + sim],
    ],
    [30, 14, 13, 22, 18, 18, 16],
    [3, 4],
    [5]
  );

  const grid = (labels, vals) => [
    ['Engine', ...labels],
    ...r.engines.map((e, i) => [engineLabel(e), ...vals[i]]),
  ];
  addSheet('By condition', grid(r.condLabels, r.condVals), [30, ...r.condLabels.map(() => 16)], r.condLabels.map((_, i) => i + 1));
  addSheet('By text type', grid(r.catLabels, r.catVals), [30, ...r.catLabels.map(() => 18)], r.catLabels.map((_, i) => i + 1));

  addSheet(
    'Pages',
    [
      ['Page', 'Text type', 'Font', 'Condition', 'Engine', 'Characters', 'Edits', 'Character error rate', 'Words', 'Word edits', 'Word error rate', 'Seconds', 'Error'],
      ...model.rows.map((x) => {
        const label = state.run.pages.find((p) => p.id === x.page.id)?.label || x.page.id;
        const eng = engineLabel(engineById(x.engineId));
        const base = [label, CATEGORIES[x.page.cat]?.label || x.page.cat, FONTS[x.page.font]?.label || x.page.font || '', condLabel(x.page.cond), eng];
        return x.error
          ? [...base, null, null, null, null, null, null, null, x.error]
          : [...base, x.n, x.edits, x.cer, x.wn, x.wedits, x.wer, x.ms == null ? null : +(x.ms / 1000).toFixed(2), ''];
      }),
    ],
    [8, 20, 11, 16, 28, 12, 8, 20, 8, 12, 17, 10, 50],
    [7, 10],
    [11]
  );

  addSheet(
    'Text',
    [
      ['Page', 'Engine', 'Correct text', 'Text the engine returned'],
      ...model.rows.map((x) => [
        state.run.pages.find((p) => p.id === x.page.id)?.label || x.page.id,
        engineLabel(engineById(x.engineId)),
        x.page.text,
        x.error ? '(call failed)' : x.text,
      ]),
    ],
    [8, 28, 70, 70]
  );

  const models = Object.entries(state.engines)
    .filter(([id, v]) => v.on && v.model)
    .map(([id, v]) => [engineById(id).name + ' model', v.model]);
  addSheet(
    'Settings',
    [
      ['Setting', 'Value'],
      ['Report date', r.date],
      ['Test pages', r.pagesN],
      ['Main metric', r.metricName],
      ['Unify look-alike letters', model.scoring.letters ? 'Yes' : 'No'],
      ['Treat Urdu, Arabic and Western digits as equal', model.scoring.digits ? 'Yes' : 'No'],
      ['Ignore punctuation', model.scoring.punct ? 'Yes' : 'No'],
      ...models,
      ['Simulated engine included', r.simulated ? 'Yes, marked as simulated' : 'No'],
      ['API keys', 'Never written to this file'],
    ],
    [46, 40]
  );

  const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
  download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName('xlsx'));
}

/* ---------- Word ---------- */

export async function exportDOCX(model) {
  await loadScript(abs('vendor/docx.iife.js'));
  const D = window.docx;
  const r = report(model);
  const imgs = await chartImages(model);
  const FONT = 'Arial';
  const BORDER = { style: D.BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };
  const borders = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };

  const para = (text, opts = {}) =>
    new D.Paragraph({
      spacing: { after: opts.after ?? 140, line: 300 },
      ...(opts.heading ? { heading: opts.heading } : {}),
      children: [new D.TextRun({ text, font: FONT, size: opts.size ?? 22, bold: opts.bold, color: opts.color })],
    });
  const head = (text) =>
    new D.Paragraph({
      heading: D.HeadingLevel.HEADING_2,
      spacing: { before: 320, after: 120 },
      children: [new D.TextRun({ text, font: FONT, size: 28, bold: true, color: '17201C' })],
    });

  const cell = (text, w, o = {}) =>
    new D.TableCell({
      width: { size: w, type: D.WidthType.DXA },
      borders,
      margins: { top: 70, bottom: 70, left: 100, right: 100 },
      shading: o.head ? { type: D.ShadingType.CLEAR, fill: 'EEF1EE', color: 'auto' } : undefined,
      children: [
        new D.Paragraph({
          alignment: o.right ? D.AlignmentType.RIGHT : D.AlignmentType.LEFT,
          children: [new D.TextRun({ text: String(text), font: FONT, size: 20, bold: !!o.head })],
        }),
      ],
    });

  const widths = [2900, 1150, 1150, 1300, 1250, 1276];
  const tableRows = [
    new D.TableRow({
      tableHeader: true,
      children: ['Engine', 'Pages', 'Failed', 'Char. error', 'Word error', 'Sec / page'].map((t, i) => cell(t, widths[i], { head: true, right: i > 0 })),
    }),
    ...r.engines.map(
      (e) =>
        new D.TableRow({
          children: [engineLabel(e), e.pages, e.failed, pct(e.cer), pct(e.wer), e.avgMs == null ? '–' : (e.avgMs / 1000).toFixed(1)].map((t, i) =>
            cell(t, widths[i], { right: i > 0 })
          ),
        })
    ),
  ];

  const image = (item, width = 600) => {
    const d = dims(item.svg);
    return new D.Paragraph({
      spacing: { before: 80, after: 160 },
      children: [
        new D.ImageRun({
          type: 'png',
          data: item.data,
          transformation: { width, height: Math.round((width * d.h) / d.w) },
          altText: { title: 'Chart', description: 'Chart of OCR error rates', name: 'chart' },
        }),
      ],
    });
  };
  for (const k of Object.keys(imgs)) imgs[k].data = await u8(imgs[k].blob);

  const urduRun = (text, size = 30) =>
    new D.TextRun({
      text,
      rightToLeft: true,
      size,
      font: { ascii: 'Arial', hAnsi: 'Arial', cs: 'Urdu Typesetting', eastAsia: 'Arial' },
    });

  const failBlocks = [];
  r.worst.forEach((w, i) => {
    const label = state.run.pages.find((p) => p.id === w.page.id)?.label || w.page.id;
    failBlocks.push(
      new D.Paragraph({
        spacing: { before: 200, after: 60 },
        keepNext: true,
        children: [
          new D.TextRun({
            text: `${engineLabel(w.engine)}, page ${label}, ${condLabel(w.page.cond)}: ${pct(w.cer)} character error`,
            font: FONT,
            size: 20,
            bold: true,
          }),
        ],
      }),
      new D.Paragraph({ children: [new D.TextRun({ text: 'Correct text', font: FONT, size: 18, color: '666666' })], keepNext: true, spacing: { after: 20 } }),
      new D.Paragraph({ bidirectional: true, spacing: { after: 80, line: 420 }, keepNext: true, children: [urduRun(w.page.text)] }),
      new D.Paragraph({ children: [new D.TextRun({ text: 'Engine output', font: FONT, size: 18, color: '666666' })], keepNext: true, spacing: { after: 20 } }),
      new D.Paragraph({ bidirectional: true, spacing: { after: 120, line: 420 }, children: [urduRun(w.text || '(empty)')] })
    );
  });

  const doc = new D.Document({
    creator: 'Urdu OCR benchmark',
    title: TITLE,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1300, bottom: 1200, left: 1440, right: 1440 } } },
        children: [
          new D.Paragraph({
            spacing: { after: 60 },
            children: [new D.TextRun({ text: TITLE, font: FONT, size: 44, bold: true, color: '0B6B57' })],
          }),
          para(`${r.date}  ·  ${r.pagesN} test pages  ·  ${r.engines.length} engine${r.engines.length === 1 ? '' : 's'}`, { color: '666666', size: 20, after: 200 }),
          ...(r.simulated
            ? [para(r.onlySimulated ? 'These results come only from the simulated practice engine. They are not real OCR results.' : 'Rows marked "simulated" come from the practice engine and are not real OCR results.', { bold: true, color: 'A33B1F' })]
            : []),
          para(r.summary, { size: 24 }),
          head('Summary'),
          new D.Table({ width: { size: widths.reduce((a, b) => a + b), type: D.WidthType.DXA }, columnWidths: widths, rows: tableRows }),
          head(r.metricName + ' by engine'),
          image(imgs.bars),
          ...(imgs.cond ? [head('By page condition'), image(imgs.cond)] : []),
          ...(imgs.cat ? [head('By text type'), image(imgs.cat)] : []),
          ...(failBlocks.length ? [head('Pages that went worst'), para('The correct text, then what the engine returned.', { color: '666666', size: 20 }), ...failBlocks] : []),
          head('Method'),
          ...METHOD.flatMap((m) => [para(m.h, { bold: true, after: 40 }), para(m.p)]),
        ],
      },
    ],
  });
  const blob = await D.Packer.toBlob(doc);
  download(blob, fileName('docx'));
}

/* ---------- PDF ---------- */

function pdfPage(inner, n, total) {
  return `<section class="rp-page"><div class="rp-body">${inner}</div><footer class="rp-foot"><span>${esc(TITLE)}</span><span>${n} / ${total}</span></footer></section>`;
}

function pdfTable(r) {
  const rows = r.engines
    .map(
      (e) =>
        `<tr><th scope="row">${esc(engineLabel(e))}</th><td>${e.pages}</td><td>${e.failed}</td><td>${pct(e.cer)}</td><td>${pct(e.wer)}</td><td>${e.avgMs == null ? '–' : (e.avgMs / 1000).toFixed(1)}</td></tr>`
    )
    .join('');
  return `<table class="data"><thead><tr><th></th><th class="num">Pages</th><th class="num">Failed</th><th class="num">Char. error</th><th class="num">Word error</th><th class="num">Sec / page</th></tr></thead><tbody>${rows.replace(/<td>/g, '<td class="num">')}</tbody></table>`;
}

export async function exportPDF(model, onStep = () => {}) {
  await Promise.all([loadScript(abs('vendor/html2canvas.min.js')), loadScript(abs('vendor/jspdf.umd.min.js'))]);
  await Promise.all([
    document.fonts.load('20px "Noto Naskh Arabic"', 'اردو'),
    document.fonts.load('600 14px "IBM Plex Sans"', 'Abc'),
    document.fonts.load('14px "IBM Plex Mono"', '123'),
  ]);
  const r = report(model);
  onStep('Drawing charts');
  const imgs = await chartImages(model);
  const url = async (k) => (imgs[k] ? await blobUrl(imgs[k].blob) : '');
  const urls = { bars: await url('bars'), cond: await url('cond'), cat: await url('cat') };

  const simNote = r.simulated
    ? `<p class="rp-warn">${r.onlySimulated ? 'These results come only from the simulated practice engine. They are not real OCR results.' : 'Rows marked “simulated” come from the practice engine and are not real OCR results.'}</p>`
    : '';

  const pages = [];
  pages.push(
    `<h1>${esc(TITLE)}</h1><p class="rp-sub">${esc(r.date)} · ${r.pagesN} test pages · ${r.engines.length} engine${r.engines.length === 1 ? '' : 's'}</p>${simNote}<p class="rp-lead">${esc(r.summary)}</p><h2>Summary</h2>${pdfTable(r)}<h2>${esc(r.metricName)} by engine</h2><img src="${urls.bars}" alt="">`
  );
  pages.push(
    `${urls.cond ? `<h2>By page condition</h2><img src="${urls.cond}" alt="">` : ''}${urls.cat ? `<h2>By text type</h2><img src="${urls.cat}" alt="">` : ''}`
  );
  if (r.worst.length) {
    const per = 3;
    for (let i = 0; i < r.worst.length; i += per) {
      const chunk = r.worst
        .slice(i, i + per)
        .map((w) => {
          const d = diffHTML(w.ops);
          const label = state.run.pages.find((p) => p.id === w.page.id)?.label || w.page.id;
          return `<div class="rp-fail"><p class="rp-cap"><strong>${esc(engineLabel(w.engine))}</strong>, page ${esc(label)}, ${esc(condLabel(w.page.cond))}: ${pct(w.cer)} character error</p><p class="ur" dir="rtl">${d.ref}</p><p class="ur" dir="rtl">${d.hyp}</p></div>`;
        })
        .join('');
      pages.push(
        `<h2>${i === 0 ? 'Pages that went worst' : 'Pages that went worst (continued)'}</h2>${i === 0 ? '<p class="rp-note">First line: the correct text, with missed letters struck through and wrong letters underlined. Second line: what the engine returned, with extra letters boxed.</p>' : ''}${chunk}`
      );
    }
  }
  pages.push(`<h2>Method</h2>${METHOD.map((m) => `<h3>${esc(m.h)}</h3><p>${esc(m.p)}</p>`).join('')}`);

  const host = document.createElement('div');
  host.className = 'rp-host';
  host.innerHTML = pages.map((p, i) => pdfPage(p, i + 1, pages.length)).join('');
  document.body.appendChild(host);
  try {
    await Promise.all([...host.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const sections = [...host.querySelectorAll('.rp-page')];
    for (let i = 0; i < sections.length; i++) {
      onStep(`Page ${i + 1} of ${sections.length}`);
      const canvas = await window.html2canvas(sections[i], { scale: 2, backgroundColor: '#ffffff', logging: false });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.93), 'JPEG', 0, 0, 595.28, 841.89, undefined, 'FAST');
    }
    pdf.setProperties({ title: TITLE, creator: 'Urdu OCR benchmark' });
    download(pdf.output('blob'), fileName('pdf'));
  } finally {
    host.remove();
    Object.values(urls).forEach((u) => u && URL.revokeObjectURL(u));
  }
}

const blobUrl = async (blob) => URL.createObjectURL(blob);

/* ---------- Share image and JSON ---------- */

export function shareSVG(model) {
  const r = report(model);
  const W = 1200;
  const H = 630;
  const max = niceMax(Math.max(0, ...r.bars.map((b) => b.value ?? 0)));
  const rows = r.bars.slice(0, 5);
  const top = 150;
  const room = H - top - 96;
  const inner = barsSVG({ rows, width: 770, max, axisLabel: r.metricName + ' (lower is better)', label: 'Chart' });
  const d = dims(inner);
  const scale = Math.min(1.4, room / d.h);
  const body = inner.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  const hardest = model.hardest ? ` Hardest: ${condLabel(model.hardest.cond).toLowerCase()} pages.` : '';
  const sub = `${r.pagesN} test pages in ${model.fonts.map((f) => FONTS[f].label).join(' and ') || 'your own images'}.${hardest}`;
  const warnText = r.onlySimulated ? 'SIMULATED PRACTICE DATA, NOT REAL OCR RESULTS' : 'Includes a simulated practice engine';
  const warn = r.simulated
    ? `<rect x="60" y="${H - 80}" width="${r.onlySimulated ? 500 : 330}" height="32" fill="#fbeee9"/><text x="72" y="${H - 59}" font-size="15" font-weight="600" fill="#a33b1f">${warnText}</text>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Urdu OCR benchmark results" font-family='"IBM Plex Sans", system-ui, sans-serif'><rect width="${W}" height="${H}" fill="#ffffff"/><rect x="0" y="0" width="12" height="${H}" fill="#0b6b57"/><text x="60" y="80" font-size="42" font-weight="600" fill="${INK}">Which AI reads Urdu best?</text><text x="60" y="116" font-size="20" fill="${MUTED}">${esc(sub)}</text><g transform="translate(48 ${top}) scale(${scale.toFixed(3)})">${body}</g>${warn}<text x="60" y="${H - 24}" font-size="15" fill="${MUTED}">Urdu OCR benchmark · ${esc(r.date)}</text></svg>`;
}

export async function exportShare(model) {
  const blob = await svgToPngBlob(shareSVG(model), 1);
  download(blob, `urdu-ocr-benchmark-share-${stamp()}.png`);
}

export async function sharePreviewURL(model) {
  const c = await svgToCanvas(shareSVG(model), 1);
  return c.toDataURL('image/png');
}

export function exportJSON(model) {
  const data = {
    tool: TITLE,
    date: new Date().toISOString(),
    scoring: model.scoring,
    models: Object.fromEntries(Object.entries(state.engines).filter(([, v]) => v.on && v.model).map(([k, v]) => [k, v.model])),
    simulatedEngineIncluded: model.hasSimulated,
    pages: state.run.pages.map((p) => ({ id: p.id, label: p.label, category: p.cat, font: p.font, condition: p.cond, text: p.text })),
    results: model.rows.map((x) => ({
      page: x.page.id,
      engine: x.engineId,
      simulated: !!engineById(x.engineId).simulated,
      output: x.error ? null : x.text,
      error: x.error || null,
      seconds: x.ms == null ? null : +(x.ms / 1000).toFixed(2),
      characterErrorRate: x.error ? null : +x.cer.toFixed(5),
      wordErrorRate: x.error ? null : +x.wer.toFixed(5),
    })),
  };
  download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), fileName('json'));
}

