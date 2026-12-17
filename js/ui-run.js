import { $, esc, secs, toast } from './util.js';
import { state, missingKeys } from './state.js';
import { plan, startRun, cancelRun } from './runner.js';
import { engineById } from './engines.js';

let root;

function elapsed() {
  const end = state.run.endedAt || Date.now();
  return state.run.startedAt ? secs(end - state.run.startedAt) : '–';
}

function progressHTML() {
  const r = state.run;
  const rows = r.engineIds
    .map((id) => {
      const e = engineById(id);
      const p = r.perEngine[id];
      const pctDone = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const msg = p.preparing
        ? id === 'tesseract'
          ? 'Loading the Urdu model. The first time this downloads about 9 MB.'
          : 'Starting…'
        : p.fatal
          ? `Stopped: ${p.fatal}`
          : p.failed
            ? `${p.failed} call${p.failed > 1 ? 's' : ''} failed`
            : '';
      return `<div class="eng-prog" data-id="${id}">
        <div class="name"><span class="dot" style="background:${e.color}"></span>${esc(e.name)}</div>
        <div class="meter" role="progressbar" aria-label="${esc(e.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctDone}"><i style="width:${pctDone}%"></i></div>
        <div class="count">${p.done} / ${p.total}</div>
        <div class="msg${p.fatal || p.failed ? ' bad' : ''}"${msg ? '' : ' hidden'}>${esc(msg)}</div>
      </div>`;
    })
    .join('');
  const log = r.log
    .slice(-8)
    .map((l) => (l.error ? `<div class="e">${esc(l.engine)} · ${esc(l.page)} · ${esc(String(l.error).slice(0, 140))}</div>` : `<div>${esc(l.engine)} · ${esc(l.page)} · ${secs(l.ms)}</div>`))
    .join('');
  return { rows, log };
}

function patchProgress() {
  const r = state.run;
  const total = $('#total');
  if (!total) return;
  const pctAll = r.total ? Math.round((r.done / r.total) * 100) : 0;
  total.querySelector('i').style.width = pctAll + '%';
  total.setAttribute('aria-valuenow', pctAll);
  $('#total-count').textContent = `${r.done} of ${r.total} readings`;
  $('#elapsed').textContent = elapsed();
  const { rows, log } = progressHTML();
  $('#per-engine').innerHTML = rows;
  $('#log').innerHTML = log || '<div>Waiting for the first page…</div>';
}

function render() {
  const r = state.run;
  const p = plan();
  const missing = missingKeys();
  const running = r.status === 'running';
  const finished = r.status === 'done' || r.status === 'cancelled';
  const ready = !!(p.pages.length && p.engines.length) && !missing.length && !running;
  const sim = p.engines.some((e) => e.simulated);

  let head = '';
  if (running) head = `<h2>Reading in progress</h2><p class="muted">You can leave this tab open in the background. Closing it stops the run.</p>`;
  else if (finished) head = `<h2>${r.status === 'done' ? 'Run finished' : 'Run stopped'}</h2><p class="muted">${r.done} of ${r.total} readings in ${elapsed()}${r.failed ? `, ${r.failed} failed` : ''}.</p>`;
  else head = `<h2>Ready to run</h2><p class="muted">${p.pages.length} test pages, read by ${p.engines.length} engine${p.engines.length === 1 ? '' : 's'}: ${p.engines.map((e) => esc(e.name)).join(', ') || 'none selected'}.</p>`;

  const notes = [];
  if (!p.engines.length) notes.push(`<div class="note warn"><p>No engine is selected. <a href="#/setup">Go to Setup</a>.</p></div>`);
  if (!p.pages.length) notes.push(`<div class="note warn"><p>The test set is empty. <a href="#/testset">Go to Test set</a>.</p></div>`);
  if (missing.length) notes.push(`<div class="note warn"><p>${missing.map((e) => esc(e.name)).join(' and ')} ${missing.length > 1 ? 'need' : 'needs'} an API key. <a href="#/setup">Add it in Setup</a> or switch the engine off.</p></div>`);
  if (sim && !running) notes.push(`<div class="note warn"><p>The practice engine is selected. It is simulated, so its numbers are not real OCR results. Every export marks it.</p></div>`);
  const hosted = p.engines.filter((e) => e.needsKey);
  if (hosted.length && !running && !finished) notes.push(`<div class="note"><p>Each page is one request per hosted engine, so this run sends ${p.pages.length * hosted.length} request${p.pages.length * hosted.length > 1 ? 's' : ''} to ${hosted.map((e) => esc(e.name)).join(', ')} using your key. Check your plan’s limits first.</p></div>`);

  const prog = running || finished ? progressHTML() : null;
  const pctAll = r.total ? Math.round((r.done / r.total) * 100) : 0;

  root.innerHTML = `<div id="rn">
    <div class="page-head"><div class="eyebrow">Step 3 of 5</div><h1>Run the benchmark</h1></div>
    <div class="card">${head}
      ${prog ? `<div style="margin-top:16px"><div class="row" style="justify-content:space-between;margin-bottom:6px"><span id="total-count" class="mono small">${r.done} of ${r.total} readings</span><span class="mono small muted">Elapsed <span id="elapsed">${elapsed()}</span></span></div><div class="meter" id="total" role="progressbar" aria-label="All readings" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctAll}"><i style="width:${pctAll}%"></i></div></div>
      <div id="per-engine" style="margin-top:18px">${prog.rows}</div>
      <div class="log" id="log" aria-live="off">${prog.log || '<div>Waiting for the first page…</div>'}</div>` : ''}
      ${notes.length ? `<div style="margin-top:16px;display:grid;gap:10px">${notes.join('')}</div>` : ''}
      <div class="actions" style="margin-top:20px">
        ${running ? '<button type="button" class="btn danger" id="cancel">Stop</button>' : `<button type="button" class="btn" id="start" ${ready ? '' : 'disabled'}>${finished ? 'Run again' : 'Start'}</button>`}
        ${finished && Object.keys(state.results).length ? '<a class="btn secondary" href="#/results">See results</a>' : ''}
        <a class="btn secondary" href="#/testset">Back</a>
      </div>
    </div>
  </div>`;

  const start = $('#start');
  if (start) {
    start.addEventListener('click', async () => {
      if (finished && !confirm('Running again replaces the results you have now. Continue?')) return;
      startRun();
    });
  }
  const cancel = $('#cancel');
  if (cancel) {
    cancel.addEventListener('click', () => {
      cancelRun();
      cancel.disabled = true;
      cancel.textContent = 'Stopping…';
    });
  }
}

let ticker;
export function mount(el) {
  root = el;
  render();
  clearInterval(ticker);
  ticker = setInterval(() => {
    const e = $('#elapsed');
    if (e && state.run.status === 'running') e.textContent = elapsed();
  }, 500);
}

export function update(kind) {
  if (!root || !$('#rn')) return;
  if (kind === 'progress') patchProgress();
  else if (kind === 'run') {
    const was = state.run.status;
    render();
    if (was === 'done') toast('Finished. Open Results to see the comparison.');
  }
}

export function unmount() {
  clearInterval(ticker);
}
