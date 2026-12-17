import { $, $$, esc, toast, copyText } from './util.js';
import { hasResults } from './state.js';
import { buildModel, summaryText } from './model.js';
import { exportXLSX, exportDOCX, exportPDF, exportShare, exportJSON, sharePreviewURL } from './export.js';

let busy = false;

const CARDS = [
  { id: 'xlsx', fmt: 'EXCEL', title: 'Workbook', text: 'Summary, results by condition and text type, every page, the raw text each engine returned, and the settings. Scores are real numbers, so you can sort and chart them.', file: 'Excel (.xlsx)', fn: (m) => exportXLSX(m) },
  { id: 'docx', fmt: 'WORD', title: 'Report', text: 'A written report with the summary table, the charts, the pages that went worst with Urdu text shown right to left, and the method.', file: 'Word (.docx)', fn: (m) => exportDOCX(m) },
  { id: 'pdf', fmt: 'PDF', title: 'Printable report', text: 'The same report as fixed pages, ready to attach or print. Pages are images, so the text in it cannot be selected.', file: 'PDF', fn: (m, step) => exportPDF(m, step) },
  { id: 'json', fmt: 'JSON', title: 'Raw data', text: 'Every output, error and timing as one file, for your own scripts. API keys are never included.', file: 'JSON', fn: (m) => exportJSON(m) },
];

export function mount(root) {
  if (!hasResults()) {
    root.innerHTML = `<div class="page-head"><div class="eyebrow">Step 5 of 5</div><h1>Export</h1></div>
      <div class="card empty"><h2>Nothing to export yet</h2><p class="muted">Run the benchmark first.</p><div class="actions"><a class="btn" href="#/run">Go to Run</a></div></div>`;
    return;
  }
  const model = buildModel();
  const summary = summaryText(model);
  root.innerHTML = `<div id="ex">
    <div class="page-head"><div class="eyebrow">Step 5 of 5</div><h1>Export</h1><p class="lede">Take the results with you. Everything is built in this browser tab. Nothing is uploaded.</p></div>
    ${model.hasSimulated ? `<div class="note warn"><p>${model.onlySimulated ? '<strong>These results are simulated.</strong> Every file will say so on its first page.' : 'The practice engine is included. It is marked as simulated in every file.'}</p></div>` : ''}
    <div class="exports">
      ${CARDS.map((c) => `<section class="card" aria-labelledby="x-${c.id}"><span class="fmt">${c.fmt}</span><h3 id="x-${c.id}">${esc(c.title)}</h3><p>${esc(c.text)}</p><div class="row"><button type="button" class="btn" data-x="${c.id}">Download ${esc(c.file)}</button></div></section>`).join('')}
    </div>
    <div class="status" id="x-status" aria-live="polite"></div>

    <section class="section" aria-labelledby="share-h">
      <h2 id="share-h">Image to share</h2>
      <p class="muted">A 1200 × 630 picture of the main result, sized for a post or a link preview.</p>
      <div class="share-preview"><img id="share-img" alt="Preview of the share image" width="1200" height="630"></div>
      <div class="row" style="margin-top:14px"><button type="button" class="btn" data-x="png">Download PNG</button></div>
      <p class="muted small" style="margin-top:18px;margin-bottom:6px">A plain summary you can paste next to it:</p>
      <div class="caption-box" id="caption">${esc(summary)}</div>
      <button type="button" class="btn secondary small" id="copy">Copy text</button>
    </section>
    <div class="actions"><a class="btn secondary" href="#/results">Back to results</a></div>
  </div>`;

  sharePreviewURL(model).then((u) => {
    const img = $('#share-img');
    if (img) img.src = u;
  });

  $('#copy').addEventListener('click', async () => {
    toast((await copyText(summary)) ? 'Copied.' : 'Could not copy. Select the text and copy it.');
  });

  $('#ex').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-x]');
    if (!b || busy) return;
    busy = true;
    const id = b.dataset.x;
    const status = $('#x-status');
    const buttons = $$('[data-x]');
    buttons.forEach((x) => (x.disabled = true));
    const old = b.textContent;
    b.textContent = 'Building…';
    status.className = 'status';
    status.textContent = '';
    try {
      const fresh = buildModel();
      if (id === 'png') await exportShare(fresh);
      else {
        const card = CARDS.find((c) => c.id === id);
        await card.fn(fresh, (t) => (status.textContent = t + '…'));
      }
      status.className = 'status ok';
      status.textContent = 'Done. Look in your downloads.';
    } catch (e) {
      status.className = 'status bad';
      status.textContent = 'That export failed: ' + (e?.message || e);
    } finally {
      busy = false;
      buttons.forEach((x) => (x.disabled = false));
      b.textContent = old;
    }
  });
}

export function update() {}
export function unmount() {}
void esc;
