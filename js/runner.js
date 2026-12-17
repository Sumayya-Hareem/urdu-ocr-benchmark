// Runs every page through every chosen engine and records the raw output.

import { state, notify, plannedPages, enabledEngines } from './state.js';
import { recognize, prepare, disposeEngines } from './engines.js';
import { pageBlob } from './render.js';

let token = null;

export function plan() {
  const pages = plannedPages();
  const engines = enabledEngines();
  return { pages, engines, requests: pages.length * engines.length };
}

export function cancelRun() {
  if (token) token.cancelled = true;
}

function log(line) {
  state.run.log.push(line);
  if (state.run.log.length > 60) state.run.log.shift();
}

export async function startRun() {
  if (state.run.status === 'running') return;
  const { pages, engines } = plan();
  if (!pages.length || !engines.length) return;

  state.results = {};
  state.run = {
    status: 'running',
    pages: pages.map((p, i) => ({ ...p, label: 'P' + String(i + 1).padStart(2, '0') })),
    engineIds: engines.map((e) => e.id),
    total: pages.length * engines.length,
    done: 0,
    failed: 0,
    startedAt: Date.now(),
    endedAt: 0,
    perEngine: Object.fromEntries(engines.map((e) => [e.id, { done: 0, failed: 0, total: pages.length, fatal: null, preparing: false }])),
    log: [],
  };
  const mine = { cancelled: false };
  token = mine;
  notify('run');

  await Promise.all(engines.map((e) => work(e, mine)));
  await disposeEngines();

  state.run.status = mine.cancelled ? 'cancelled' : 'done';
  state.run.endedAt = Date.now();
  notify('run');
  notify('results');
}

async function work(engine, mine) {
  const pe = state.run.perEngine[engine.id];
  const cfg = { key: state.keys[engine.id], model: state.engines[engine.id].model };
  const queue = [...state.run.pages];

  pe.preparing = true;
  notify('progress');
  try {
    await prepare(engine.id);
  } catch (e) {
    pe.fatal = e.message || String(e);
  }
  pe.preparing = false;

  const lanes = engine.id === 'tesseract' ? 1 : engine.id === 'practice' ? 4 : 3;

  async function lane() {
    while (queue.length && !mine.cancelled) {
      const page = queue.shift();
      const key = `${page.id}|${engine.id}`;
      let line;
      if (pe.fatal) {
        state.results[key] = { error: 'Skipped: ' + pe.fatal, ms: null };
        pe.failed++;
        state.run.failed++;
        line = { engine: engine.name, page: page.label, error: 'skipped' };
      } else {
        const t0 = performance.now();
        try {
          const blob = await pageBlob(page);
          const text = await recognize(engine.id, blob, page, cfg);
          const ms = performance.now() - t0;
          state.results[key] = { text, ms };
          line = { engine: engine.name, page: page.label, ms };
        } catch (e) {
          const message = e?.message || String(e);
          state.results[key] = { error: message, ms: null };
          pe.failed++;
          state.run.failed++;
          if (e?.fatal) pe.fatal = message;
          line = { engine: engine.name, page: page.label, error: message };
        }
      }
      pe.done++;
      state.run.done++;
      log(line);
      notify('progress');
    }
  }
  await Promise.all(Array.from({ length: lanes }, lane));
}
