import { $, $$, esc, pct, secs, debounce } from './util.js';
import { state, notify, hasResults } from './state.js';
import { buildModel, summaryText } from './model.js';
import { barsSVG, heatmapSVG, tableHTML, niceMax, secondsScale, diffHTML } from './charts.js';
import { condLabel, FONTS, pageUrl } from './render.js';
import { CATEGORIES } from './corpus.js';
import { scorePair } from './score.js';
import { engineById } from './engines.js';

let root;
let model;
let asTable = {};
let sel = { page: null, engine: null };
let lastWidth = 0;
const onResize = debounce(() => {
  if (!model || !$('#charts')) return;
  const w = chartWidth();
  if (Math.abs(w - lastWidth) > 24) refreshCharts();
}, 200);

const label = (e) => (e.simulated ? `${e.name} (simulated)` : e.name);
const metricWord = () => (state.metric === 'wer' ? 'Word error rate' : 'Character error rate');

function chartCard(id, title, sub, svg, table) {
  const t = asTable[id];
  return `<section class="card chart-card" aria-labelledby="h-${id}">
    <header><div><h3 id="h-${id}">${esc(title)}</h3><p>${esc(sub)}</p></div>
    <button type="button" class="btn secondary small" data-table="${id}" aria-pressed="${!!t}">${t ? 'Show chart' : 'Show as table'}</button></header>
    <div class="chart-box${t ? ' table-wrap' : ''}">${t ? table : svg}</div></section>`;
}

function failedCard() {
  const bad = model.rows.filter((r) => r.error);
  if (!bad.length) return '';
  const by = {};
  for (const r of bad) (by[r.engineId] ||= []).push(r.error);
  return `<section class="card" style="margin-top:16px"><h3>Calls that failed</h3>
    <p class="muted small">These readings are left out of every score above.</p>
    ${Object.entries(by)
      .map(([id, errs]) => {
        const uniq = [...new Set(errs)].slice(0, 2);
        return `<p style="margin:10px 0 0"><strong>${esc(engineById(id).name)}</strong>: ${errs.length} failed.<br><span class="muted small">${uniq.map((u) => esc(String(u).slice(0, 220))).join('<br>')}</span></p>`;
      })
      .join('')}</section>`;
}

function facts() {
  const real = model.ranked.filter((e) => !e.simulated);
  const pool = real.length ? real : model.ranked;
  const best = pool[0];
  const fast = [...pool].filter((e) => e.avgMs != null).sort((a, b) => a.avgMs - b.avgMs)[0];
  const out = [];
  if (best) out.push(['Lowest ' + (state.metric === 'wer' ? 'word' : 'character') + ' error', label(best), pct(best[state.metric]) + (pool.length > 1 ? ` · next ${pct(pool[1][state.metric])}` : '')]);
  if (model.hardest) out.push(['Hardest condition', condLabel(model.hardest.cond), pct(model.hardest.cer) + ' character error, all engines']);
  if (fast) out.push(['Fastest', label(fast), secs(fast.avgMs) + ' per page']);
  out.push(['Pages scored', String(model.pages.length), `${model.engines.length} engine${model.engines.length === 1 ? '' : 's'}`]);
  return `<div class="facts">${out.map(([k, v, s]) => `<div class="fact"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join('')}</div>`;
}

function chartWidth() {
  const box = $('#charts');
  const w = box ? box.clientWidth - 42 : 720;
  return Math.round(Math.max(300, Math.min(720, w || 720)));
}

function chartsHTML() {
  const W = chartWidth();
  const m = state.metric;
  const e = model.engines;
  const name = (x) => label(x);

  // Overall
  const bars = [
    ...model.ranked.map((x) => ({ label: name(x), value: x[m], color: x.color })),
    ...e.filter((x) => x.pages === 0).map((x) => ({ label: name(x), value: null, color: x.color, note: 'every call failed' })),
  ];
  const max = niceMax(Math.max(0, ...bars.map((b) => b.value ?? 0)));
  const overallSvg = barsSVG({ rows: bars, max, width: W, axisLabel: metricWord() + ' (lower is better)', label: metricWord() + ' by engine' });
  const overallTable = tableHTML({
    firstColHead: 'Engine',
    head: ['Pages', 'Failed', 'Char. error', 'Word error', 'Sec / page'],
    rows: e.map((x) => [name(x), x.pages, x.failed, pct(x.cer), pct(x.wer), x.avgMs == null ? '–' : (x.avgMs / 1000).toFixed(1)]),
  });

  // Condition and category heat maps
  const condVals = e.map((x) => model.conds.map((c) => model.byCond[x.id][c]?.[m] ?? null));
  const catVals = e.map((x) => model.cats.map((c) => model.byCat[x.id][c]?.[m] ?? null));
  const condLabels = model.conds.map(condLabel);
  const catLabels = model.cats.map((c) => CATEGORIES[c].label);
  const grid = (cols, vals) => tableHTML({ firstColHead: 'Engine', head: cols, rows: e.map((x, i) => [name(x), ...vals[i].map((v) => pct(v))]) });
  const condSvg = model.conds.length ? heatmapSVG({ rows: e.map(name), cols: condLabels, values: condVals, width: W, label: metricWord() + ' by page condition' }) : '';
  const catSvg = model.cats.length ? heatmapSVG({ rows: e.map(name), cols: catLabels, values: catVals, width: W, label: metricWord() + ' by text type' }) : '';

  // Speed
  const speedRows = e.filter((x) => x.avgMs != null).map((x) => ({ label: name(x), value: x.avgMs / 1000, color: x.color }));
  const sc = secondsScale(Math.max(0.5, ...speedRows.map((r) => r.value)));
  const speedSvg = speedRows.length ? barsSVG({ rows: speedRows, width: W, max: sc.max, tickStep: sc.step, format: (v, tick) => (tick ? String(v) : v.toFixed(v < 10 ? 1 : 0) + ' s'), axisLabel: 'Seconds per page', label: 'Seconds per page by engine' }) : '';
  const speedTable = tableHTML({ firstColHead: 'Engine', head: ['Sec / page'], rows: e.map((x) => [name(x), x.avgMs == null ? '–' : (x.avgMs / 1000).toFixed(1)]) });

  return [
    chartCard('overall', metricWord() + ' by engine', `Across all ${model.pages.length} pages. Lower is better.`, overallSvg, overallTable),
    condSvg && chartCard('cond', 'By page condition', 'Where each engine starts to struggle. Darker means more errors.', condSvg, grid(condLabels, condVals)),
    catSvg && chartCard('cat', 'By text type', 'Prose, numbers and dates, and Urdu mixed with English.', catSvg, grid(catLabels, catVals)),
    speedSvg && chartCard('speed', 'Speed', 'Average time for one page, including network time for hosted engines. Tesseract runs on your own device, so its time depends on it.', speedSvg, speedTable),
    failedCard(),
  ].join('');
}

function worstList() {
  const ok = model.rows.filter((r) => !r.error);
  const real = ok.filter((r) => !engineById(r.engineId).simulated);
  const pool = (real.length ? real : ok).filter((r) => r.edits > 0).sort((a, b) => b.cer - a.cer).slice(0, 8);
  return pool;
}

function pageOptions() {
  return model.pages.map((p) => `<option value="${p.id}"${p.id === sel.page ? ' selected' : ''}>${esc(state.run.pages.find((x) => x.id === p.id)?.label || p.id)} · ${esc(condLabel(p.cond))}${p.font ? ' · ' + esc(FONTS[p.font].label) : ''}</option>`).join('');
}

async function renderViewer() {
  const box = $('#viewer');
  if (!box) return;
  const row = model.rows.find((r) => r.page.id === sel.page && r.engineId === sel.engine);
  if (!row) {
    box.innerHTML = '<p class="muted">No reading for that combination.</p>';
    return;
  }
  const page = model.pages.find((p) => p.id === sel.page);
  let right;
  if (row.error) {
    right = `<div class="note warn"><p><strong>This call failed.</strong></p><p>${esc(row.error)}</p></div>`;
  } else {
    const s = scorePair(page.text, row.text, state.scoring, true);
    const d = diffHTML(s.ops);
    right = `<div class="cmp"><div class="lab">Correct text</div><p class="ur" dir="rtl" lang="ur">${d.ref}</p></div>
      <div class="cmp"><div class="lab">What ${esc(label(engineById(sel.engine)))} returned</div><p class="ur" dir="rtl" lang="ur">${d.hyp || '<span class="muted">(nothing)</span>'}</p></div>
      <p class="mono small" style="margin:0">${pct(s.cer)} character error · ${s.S} wrong, ${s.D} missed, ${s.I} extra · ${pct(s.wer)} word error</p>
      <div class="key-line"><span><mark class="sub">ab</mark> wrong letter</span><span><mark class="del">ab</mark> missed</span><span><mark class="ins">ab</mark> extra</span></div>`;
  }
  box.innerHTML = `<div class="viewer"><div class="viewer-img" id="vimg"><p class="muted small" style="padding:16px;margin:0">Drawing the page…</p></div><div>${right}</div></div>`;
  try {
    const url = await pageUrl(page);
    if (sel.page === page.id) $('#vimg').innerHTML = `<img src="${url}" alt="The test page that was read">`;
  } catch (e) {
    $('#vimg').innerHTML = `<p class="muted small" style="padding:16px;margin:0">${esc(e.message)}</p>`;
  }
}

function refreshCharts() {
  model = buildModel();
  lastWidth = chartWidth();
  $('#charts').innerHTML = chartsHTML();
  $('#facts').innerHTML = facts();
  $('#summary').textContent = summaryText(model);
  const w = worstList();
  $('#worst').innerHTML = w
    .map((r) => `<li><button type="button" data-p="${r.page.id}" data-e="${r.engineId}" ${r.page.id === sel.page && r.engineId === sel.engine ? 'aria-current="true"' : ''}><span>${esc(label(engineById(r.engineId)))} · ${esc(state.run.pages.find((x) => x.id === r.page.id)?.label || '')} · ${esc(condLabel(r.page.cond))}</span><span class="m">${pct(r.cer)}</span></button></li>`)
    .join('');
  $('#worst-h').hidden = !w.length;
}

export function mount(el) {
  root = el;
  asTable = {};
  if (!hasResults()) {
    root.innerHTML = `<div class="page-head"><div class="eyebrow">Step 4 of 5</div><h1>Results</h1></div>
      <div class="card empty"><h2>Nothing to show yet</h2><p class="muted">Run the benchmark first. The comparison appears here when it finishes.</p><div class="actions"><a class="btn" href="#/run">Go to Run</a></div></div>`;
    model = null;
    return;
  }
  model = buildModel();
  const first = model.rows.find((r) => !r.error) || model.rows[0];
  const w = worstList()[0];
  sel = { page: (w || first).page.id, engine: (w || first).engineId };

  root.innerHTML = `<div id="rs">
    <div class="page-head"><div class="eyebrow">Step 4 of 5</div><h1>Results</h1><p class="lede" id="summary"></p></div>
    ${model.onlySimulated ? '<div class="note warn"><p><strong>These results are simulated.</strong> They come from the practice engine, which copies the correct text and adds random errors. Run a real engine to get real numbers.</p></div>' : model.hasSimulated ? '<div class="note warn"><p>The practice engine is included. It is simulated, and every chart, export and shared image marks it as such.</p></div>' : ''}
    <div id="facts"></div>
    <div class="toolbar">
      <div class="seg" role="group" aria-label="Main measure"><button type="button" data-metric="cer" aria-pressed="${state.metric === 'cer'}">Character error</button><button type="button" data-metric="wer" aria-pressed="${state.metric === 'wer'}">Word error</button></div>
      <div class="checks" role="group" aria-label="Scoring rules">
        <label class="check"><input type="checkbox" data-rule="letters" ${state.scoring.letters ? 'checked' : ''}><span>Unify look-alike letters</span></label>
        <label class="check"><input type="checkbox" data-rule="digits" ${state.scoring.digits ? 'checked' : ''}><span>Treat all digit styles as equal</span></label>
        <label class="check"><input type="checkbox" data-rule="punct" ${state.scoring.punct ? 'checked' : ''}><span>Ignore punctuation</span></label>
      </div>
    </div>
    <p class="muted small" style="margin:0">Changing a rule re-scores the stored outputs instantly. Nothing is sent again.</p>
    <div id="charts"></div>

    <section class="section" aria-labelledby="look-h">
      <h2 id="look-h">Look at a page</h2>
      <p class="muted">See exactly what an engine got wrong.</p>
      <div class="row" style="margin-top:14px">
        <div style="min-width:220px"><label class="field" for="pick-page">Page</label><select id="pick-page">${pageOptions()}</select></div>
        <div style="min-width:220px"><label class="field" for="pick-engine">Engine</label><select id="pick-engine">${model.engines.map((e) => `<option value="${e.id}"${e.id === sel.engine ? ' selected' : ''}>${esc(label(e))}</option>`).join('')}</select></div>
      </div>
      <div id="viewer" class="card" style="margin-top:14px"></div>
      <h3 id="worst-h" style="margin-top:24px">Worst readings</h3>
      <ul class="worst" id="worst"></ul>
    </section>
    <div class="actions"><a class="btn" href="#/export">Next: export</a><a class="btn secondary" href="#/run">Back</a></div>
  </div>`;

  refreshCharts();
  renderViewer();
  window.addEventListener('resize', onResize);

  $('#rs').addEventListener('click', (ev) => {
    const mBtn = ev.target.closest('[data-metric]');
    if (mBtn) {
      state.metric = mBtn.dataset.metric;
      $$('[data-metric]').forEach((b) => b.setAttribute('aria-pressed', String(b === mBtn)));
      notify('settings');
      refreshCharts();
      return;
    }
    const tBtn = ev.target.closest('[data-table]');
    if (tBtn) {
      const id = tBtn.dataset.table;
      asTable[id] = !asTable[id];
      refreshCharts();
      const again = $(`[data-table="${id}"]`);
      if (again) again.focus();
      return;
    }
    const w = ev.target.closest('[data-p]');
    if (w) {
      sel = { page: w.dataset.p, engine: w.dataset.e };
      $('#pick-page').value = sel.page;
      $('#pick-engine').value = sel.engine;
      refreshCharts();
      renderViewer();
      $('#viewer').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });
  $('#rs').addEventListener('change', (ev) => {
    const rule = ev.target.dataset?.rule;
    if (rule) {
      state.scoring[rule] = ev.target.checked;
      notify('settings');
      refreshCharts();
      renderViewer();
      return;
    }
    if (ev.target.id === 'pick-page' || ev.target.id === 'pick-engine') {
      sel = { page: $('#pick-page').value, engine: $('#pick-engine').value };
      refreshCharts();
      renderViewer();
    }
  });
}

export function update() {}
export function unmount() {
  window.removeEventListener('resize', onResize);
  model = null;
}
