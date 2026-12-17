import { $, $$, esc, toast } from './util.js';
import { state, notify, enabledEngines } from './state.js';
import { ENGINES, recognize } from './engines.js';
import { pageBlob } from './render.js';
import { TEXTS } from './corpus.js';
import { scorePair } from './score.js';

function engineCard(e) {
  const on = state.engines[e.id].on;
  const keyFields = e.needsKey
    ? `<div class="fields">
        ${
          e.models
            ? `<div><label class="field" for="model-${e.id}">Model</label><input type="text" id="model-${e.id}" list="models-${e.id}" value="${esc(state.engines[e.id].model || e.model)}" autocomplete="off" spellcheck="false" autocapitalize="off"><datalist id="models-${e.id}">${e.models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist></div>`
            : '<div></div>'
        }
        <div>
          <label class="field" for="key-${e.id}">Your API key</label>
          <div class="keyrow">
            <input type="password" id="key-${e.id}" value="${esc(state.keys[e.id] || '')}" autocomplete="off" spellcheck="false" autocapitalize="off" data-lpignore="true" data-1p-ignore placeholder="Paste a key">
            <button type="button" class="btn secondary small" data-show="${e.id}" aria-label="Show or hide the key">Show</button>
          </div>
        </div>
      </div>`
    : '';
  const tester =
    e.simulated || e.id === 'tesseract' || e.needsKey
      ? `<div class="row" style="margin-top:14px"><button type="button" class="btn secondary small" data-test="${e.id}">${e.simulated ? 'Try it' : e.id === 'tesseract' ? 'Load and test' : 'Test the key'}</button>${e.link ? `<a class="small" href="${e.link.href}" target="_blank" rel="noopener">${esc(e.link.label)}</a>` : ''}</div><div class="status" id="status-${e.id}" aria-live="polite"></div>`
      : '';
  return `<section class="card${on ? '' : ' off'}" id="card-${e.id}" aria-labelledby="t-${e.id}">
    <div class="card-head">
      <input type="checkbox" class="engine-on" id="on-${e.id}" data-engine="${e.id}" ${on ? 'checked' : ''} style="width:22px;height:22px;margin-top:3px;accent-color:var(--accent)" aria-labelledby="t-${e.id}">
      <div class="grow">
        <div class="card-title"><span class="dot" style="background:${e.color}"></span><h3 id="t-${e.id}">${esc(e.name)}</h3><span class="tag${e.simulated ? ' sim' : ''}">${esc(e.tag)}</span></div>
        <p class="muted" style="margin:6px 0 0">${esc(e.blurb)}</p>
        <div class="engine-extra"${on ? '' : ' hidden'}>${keyFields}${tester}</div>
      </div>
    </div>
  </section>`;
}

function count() {
  const n = enabledEngines().length;
  $('#picked').textContent = n ? `${n} engine${n > 1 ? 's' : ''} selected` : 'Pick at least one engine';
  const next = $('#next');
  next.setAttribute('aria-disabled', n ? 'false' : 'true');
  next.tabIndex = n ? 0 : -1;
}

export function mount(root) {
  root.innerHTML = `
    <div class="page-head">
      <div class="eyebrow">Step 1 of 5</div>
      <h1>Which OCR engine reads Urdu best?</h1>
      <p class="lede">Choose the engines to compare. Next you build a set of test pages, every engine reads the same pages, and the mistakes are counted.</p>
    </div>
    <div class="note">
      <p><strong>About API keys.</strong> The free Tesseract engine needs no key and nothing leaves your device. For Gemini, Cloud Vision or Claude, paste your own key. It is held in this tab only and sent only to that provider. It is never saved in an export. Use a key with a spending limit, and delete it when you are done.</p>
    </div>
    <div id="engines" style="margin-top:20px">${ENGINES.map(engineCard).join('')}</div>
    <label class="check" style="margin-top:18px"><input type="checkbox" id="remember" ${state.rememberKeys ? 'checked' : ''}><span><span class="t">Remember my keys on this device</span><span class="d">Off by default. Leave it off on a shared or borrowed computer.</span></span></label>
    <div class="actions">
      <a class="btn" id="next" href="#/testset">Next: test set</a>
      <span class="muted small" id="picked"></span>
    </div>`;
  count();

  const engines = $('#engines');
  engines.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.matches('.engine-on')) {
      const id = t.dataset.engine;
      state.engines[id].on = t.checked;
      $('#card-' + id).classList.toggle('off', !t.checked);
      $('#card-' + id + ' .engine-extra').hidden = !t.checked;
      count();
      notify('setup');
    }
  });
  engines.addEventListener('input', (ev) => {
    const t = ev.target;
    const m = /^(key|model)-(\w+)$/.exec(t.id || '');
    if (!m) return;
    if (m[1] === 'key') state.keys[m[2]] = t.value.trim();
    else state.engines[m[2]].model = t.value.trim();
    notify('setup');
  });
  engines.addEventListener('click', async (ev) => {
    const show = ev.target.closest('[data-show]');
    if (show) {
      const input = $('#key-' + show.dataset.show);
      const hide = input.type === 'text';
      input.type = hide ? 'password' : 'text';
      show.textContent = hide ? 'Show' : 'Hide';
      return;
    }
    const test = ev.target.closest('[data-test]');
    if (test) runTest(test);
  });
  $('#remember').addEventListener('change', (ev) => {
    state.rememberKeys = ev.target.checked;
    notify('setup');
    toast(state.rememberKeys ? 'Keys will be kept in this browser.' : 'Saved keys removed from this browser.');
  });
  $('#next').addEventListener('click', (ev) => {
    if ($('#next').getAttribute('aria-disabled') === 'true') {
      ev.preventDefault();
      toast('Pick at least one engine first.');
    }
  });
}

async function runTest(btn) {
  const id = btn.dataset.test;
  const e = ENGINES.find((x) => x.id === id);
  const out = $('#status-' + id);
  if (e.needsKey && !state.keys[id]?.trim()) {
    out.className = 'status bad';
    out.textContent = 'Paste a key first.';
    return;
  }
  btn.disabled = true;
  out.className = 'status';
  out.textContent = id === 'tesseract' ? 'Loading the Urdu model (about 9 MB the first time)…' : 'Sending a small test image…';
  try {
    const sample = { id: 'sample', text: TEXTS[0].text, cat: 'prose', font: 'nastaliq', cond: 'clean' };
    const blob = await pageBlob(sample);
    const t0 = performance.now();
    const text = await recognize(id, blob, sample, { key: state.keys[id], model: state.engines[id].model });
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    const s = scorePair(sample.text, text, state.scoring);
    const good = s.cer <= 0.35;
    out.className = 'status ' + (good ? 'ok' : 'bad');
    out.innerHTML = `${good ? 'Working.' : 'Reached the engine, but the reading was poor.'} It read a short sample page in ${sec} s with ${(s.cer * 100).toFixed(0)}% character error.`;
  } catch (err) {
    out.className = 'status bad';
    out.textContent = err?.message || String(err);
  } finally {
    btn.disabled = false;
  }
}

export function update() {}
export function unmount() {}
void $$;
