import { $, esc, toast, canvasToBlob } from './util.js';
import { state, notify, plannedPages, enabledEngines } from './state.js';
import { CONDITIONS, FONTS, pageUrl, registerCustomPage, condLabel } from './render.js';
import { CATEGORIES, TEXTS } from './corpus.js';
import { hashStr } from './util.js';

const CUSTOM_MAX = 12;

function toggle(list, value, on) {
  const i = list.indexOf(value);
  if (on && i < 0) list.push(value);
  if (!on && i >= 0) list.splice(i, 1);
}

function group(name, items, selected, kind) {
  return `<div class="card"><h3>${name}</h3><div class="optlist" style="margin-top:6px">${items
    .map(
      ([id, label, note]) =>
        `<label class="check"><input type="checkbox" data-kind="${kind}" value="${id}" ${selected.includes(id) ? 'checked' : ''}><span><span class="t">${esc(label)}</span><span class="d">${esc(note)}</span></span></label>`
    )
    .join('')}</div></div>`;
}

function estimate(pages, engines) {
  let worst = 0;
  for (const e of engines) {
    const per = e.id === 'tesseract' ? 4.5 : e.id === 'practice' ? 0.2 : 3 / 3 + 0.8;
    worst = Math.max(worst, pages * per);
  }
  if (worst < 20) return 'under a minute';
  if (worst < 90) return 'about a minute';
  return `about ${Math.round(worst / 60)} minutes`;
}

function refreshPlan() {
  const pages = plannedPages();
  const engines = enabledEngines();
  const n = pages.length;
  const m = engines.length;
  $('#plan-n').textContent = n;
  $('#plan-m').textContent = m;
  $('#plan-k').textContent = n * m;
  $('#plan-est').textContent = n && m ? `Roughly ${estimate(n, engines)}.` : '';
  const go = $('#go');
  const ok = n > 0 && m > 0;
  go.setAttribute('aria-disabled', ok ? 'false' : 'true');
  go.tabIndex = ok ? 0 : -1;
  $('#plan-warn').textContent = !m ? 'No engine is selected. Go back to Setup.' : !n ? 'Pick at least one font, condition and text type.' : '';
}

async function refreshThumbs() {
  const box = $('#thumbs');
  const { fonts, conds, cats } = state.testset;
  const text = TEXTS.find((t) => cats.includes(t.cat));
  if (!text || !fonts.length || !conds.length) {
    box.innerHTML = '<p class="muted">Nothing to preview yet.</p>';
    return;
  }
  const tokenKey = JSON.stringify([fonts[0], conds, text.id]);
  box.dataset.key = tokenKey;
  const specs = Object.keys(CONDITIONS)
    .filter((c) => conds.includes(c))
    .map((c) => ({ id: `${text.id}-${fonts[0]}-${c}`, text: text.text, font: fonts[0], cond: c }));
  box.innerHTML = specs.map((s) => `<figure class="thumb"><img alt="Sample page, ${esc(condLabel(s.cond).toLowerCase())}" data-id="${s.id}"><figcaption>${esc(condLabel(s.cond))}</figcaption></figure>`).join('');
  for (const s of specs) {
    const url = await pageUrl(s);
    if (box.dataset.key !== tokenKey) return;
    const img = box.querySelector(`img[data-id="${s.id}"]`);
    if (img) img.src = url;
  }
}

function renderCustoms() {
  const list = $('#customs');
  const cs = state.testset.custom;
  list.innerHTML = cs
    .map(
      (c, i) =>
        `<li><img alt="" data-c="${i}"><span class="txt" lang="ur">${esc(c.text)}</span><button type="button" class="btn secondary small" data-del="${i}">Remove</button></li>`
    )
    .join('');
  cs.forEach(async (c, i) => {
    const url = await pageUrl(c);
    const img = list.querySelector(`img[data-c="${i}"]`);
    if (img) img.src = url;
  });
  $('#cust-count').textContent = cs.length ? `${cs.length} of ${CUSTOM_MAX} added` : '';
}

async function imageToPng(file) {
  const bmp = await createImageBitmap(file);
  const maxW = 2000;
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return canvasToBlob(c, 'image/png');
}

export function mount(root) {
  const t = state.testset;
  root.innerHTML = `<div id="ts">
    <div class="page-head">
      <div class="eyebrow">Step 2 of 5</div>
      <h1>Build the test set</h1>
      <p class="lede">Test pages are drawn here from short Urdu passages written for this project, so the correct text is known exactly. Each choice below multiplies the number of pages.</p>
    </div>
    <div class="grid2">
      ${group('Fonts', Object.entries(FONTS).map(([id, f]) => [id, f.label, id === 'nastaliq' ? 'The hand-written look used for most Urdu print.' : 'A plainer, more regular style.']), t.fonts, 'fonts')}
      ${group('Page condition', Object.entries(CONDITIONS).map(([id, c]) => [id, c.label, c.note]), t.conds, 'conds')}
    </div>
    <div style="margin-top:14px">${group('Text type', Object.entries(CATEGORIES).filter(([id]) => id !== 'custom').map(([id, c]) => [id, `${c.label} (${TEXTS.filter((x) => x.cat === id).length} passages)`, c.note]), t.cats, 'cats')}</div>

    <section class="section" aria-labelledby="prev-h">
      <h2 id="prev-h">Preview</h2>
      <p class="muted">The first selected passage in each chosen condition, as the engines will see it.</p>
      <div class="thumbs" id="thumbs"></div>
    </section>

    <section class="section" aria-labelledby="cust-h">
      <h2 id="cust-h">Your own pages <span class="muted small" id="cust-count" style="font-weight:400"></span></h2>
      <p class="muted">Optional. Add a picture of Urdu text together with the correct text, typed or pasted. Only use material you may share with the engines you chose. These images stay in this tab and are not saved.</p>
      <div class="card" style="margin-top:14px">
        <div class="fields" style="margin-top:0">
          <div><label class="field" for="cust-file">Image (photo, scan or screenshot)</label><input type="file" id="cust-file" accept="image/*" style="width:100%;min-height:44px;padding-top:9px"></div>
          <div><label class="field" for="cust-text">Correct text</label><textarea id="cust-text" class="ur" dir="rtl" lang="ur" placeholder="درست متن یہاں لکھیں"></textarea></div>
        </div>
        <div class="row" style="margin-top:14px"><button type="button" class="btn secondary" id="cust-add">Add page</button><span class="status" id="cust-status" style="margin:0"></span></div>
        <ul class="customs" id="customs"></ul>
      </div>
    </section>

    <div class="plan" role="status">
      <div><span class="big"><span id="plan-n">0</span> pages × <span id="plan-m">0</span> engines = <span id="plan-k">0</span> readings</span><div class="muted small"><span id="plan-est"></span> <span id="plan-warn" style="color:var(--warn)"></span></div></div>
      <div class="row"><a class="btn secondary" href="#/setup">Back</a><a class="btn" id="go" href="#/run">Next: run</a></div>
    </div></div>`;

  $('#ts').addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.matches('input[data-kind]')) {
      toggle(state.testset[el.dataset.kind], el.value, el.checked);
      notify('testset');
      refreshPlan();
      if (el.dataset.kind !== 'cats') refreshThumbs();
      else refreshThumbs();
    }
  });
  $('#go').addEventListener('click', (ev) => {
    if ($('#go').getAttribute('aria-disabled') === 'true') {
      ev.preventDefault();
      toast('Choose at least one font, one condition and one text type.');
    }
  });

  $('#cust-add').addEventListener('click', async () => {
    const file = $('#cust-file').files[0];
    const text = $('#cust-text').value.trim();
    const out = $('#cust-status');
    out.className = 'status';
    if (state.testset.custom.length >= CUSTOM_MAX) {
      out.className = 'status bad';
      out.textContent = `Up to ${CUSTOM_MAX} pages.`;
      return;
    }
    if (!file || !text) {
      out.className = 'status bad';
      out.textContent = 'Add both an image and the correct text.';
      return;
    }
    try {
      const blob = await imageToPng(file);
      const id = 'custom-' + hashStr(text + file.name + file.size + state.testset.custom.length).toString(36);
      registerCustomPage(id, blob);
      state.testset.custom.push({ id, textId: id, text, cat: 'custom', font: null, cond: 'custom', custom: true });
      $('#cust-file').value = '';
      $('#cust-text').value = '';
      renderCustoms();
      refreshPlan();
      notify('testset');
    } catch {
      out.className = 'status bad';
      out.textContent = 'That image could not be opened. Try a PNG or JPEG.';
    }
  });
  $('#customs').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-del]');
    if (!b) return;
    state.testset.custom.splice(+b.dataset.del, 1);
    renderCustoms();
    refreshPlan();
    notify('testset');
  });

  renderCustoms();
  refreshPlan();
  refreshThumbs();
}

export function update() {}
export function unmount() {}
