import { load, subscribe, state, hasResults } from './state.js';
import { $ } from './util.js';
import * as setup from './ui-setup.js';
import * as testset from './ui-testset.js';
import * as run from './ui-run.js';
import * as results from './ui-results.js';
import * as exportView from './ui-export.js';
import * as method from './ui-method.js';

const ROUTES = [
  { id: 'setup', label: 'Setup', n: 1, view: setup },
  { id: 'testset', label: 'Test set', n: 2, view: testset },
  { id: 'run', label: 'Run', n: 3, view: run },
  { id: 'results', label: 'Results', n: 4, view: results },
  { id: 'export', label: 'Export', n: 5, view: exportView },
  { id: 'method', label: 'Method', n: null, view: method },
];

let current = null;

function renderNav(activeId) {
  const activeIdx = ROUTES.findIndex((r) => r.id === activeId);
  const finished = state.run.status === 'done' || state.run.status === 'cancelled';
  $('#steps').innerHTML = ROUTES.map((r, i) => {
    const sep = r.id === 'method' ? '<span class="sep" aria-hidden="true"></span>' : '';
    const done = r.n && (i < activeIdx || (finished && r.n <= 3 && hasResults()));
    return `${sep}<a href="#/${r.id}" class="${done ? 'done' : ''}"${r.id === activeId ? ' aria-current="page"' : ''}>${r.n ? `<span class="n">${r.n}</span>` : ''}${r.label}</a>`;
  }).join('');
  const cur = $('#steps a[aria-current="page"]');
  if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function route() {
  const id = (location.hash.replace(/^#\/?/, '') || 'setup').split('?')[0];
  const r = ROUTES.find((x) => x.id === id) || ROUTES[0];
  if (current && current.view.unmount) current.view.unmount();
  current = r;
  const main = $('#main');
  main.innerHTML = '';
  r.view.mount(main);
  renderNav(r.id);
  document.title = `${r.label} · Urdu OCR Benchmark`;
  window.scrollTo(0, 0);
}

load();
subscribe((kind) => {
  if (current && current.view.update) current.view.update(kind);
  if (kind === 'run' || kind === 'results') renderNav(current.id);
});
window.addEventListener('hashchange', route);
route();
