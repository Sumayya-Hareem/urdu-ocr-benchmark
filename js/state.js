// One shared state object, saved to the visitor's own browser.
// API keys are saved only if the visitor ticks "Remember keys".

import { TEXTS } from './corpus.js';
import { ENGINES } from './engines.js';
import { CONDITIONS, FONTS } from './render.js';
import { debounce } from './util.js';

const STORE = 'uob.state.v1';
const KEYSTORE = 'uob.keys.v1';

export const state = {
  engines: {
    tesseract: { on: true },
    gemini: { on: false, model: 'gemini-2.5-flash' },
    vision: { on: false },
    claude: { on: false, model: 'claude-sonnet-5-5' },
    practice: { on: false },
  },
  keys: { gemini: '', vision: '', claude: '' },
  rememberKeys: false,
  testset: { fonts: ['nastaliq'], conds: ['clean', 'scan'], cats: ['prose', 'numbers', 'mixed'], custom: [] },
  scoring: { letters: true, digits: true, punct: false },
  metric: 'cer',
  run: { status: 'idle', pages: [], engineIds: [], total: 0, done: 0, failed: 0, startedAt: 0, endedAt: 0, perEngine: {}, log: [] },
  results: {},
};

const listeners = new Set();
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const saveSoon = debounce(save, 400);
export function notify(kind = 'change') {
  listeners.forEach((fn) => fn(kind));
  saveSoon();
}

function save() {
  try {
    const keepRun = { ...state.run, log: state.run.log.slice(-20) };
    localStorage.setItem(
      STORE,
      JSON.stringify({
        engines: state.engines,
        rememberKeys: state.rememberKeys,
        testset: { ...state.testset, custom: [] },
        scoring: state.scoring,
        metric: state.metric,
        run: keepRun,
        results: state.results,
      })
    );
    if (state.rememberKeys) localStorage.setItem(KEYSTORE, JSON.stringify(state.keys));
    else localStorage.removeItem(KEYSTORE);
  } catch {
    /* storage can be full or blocked; the app still works */
  }
}

export function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved) {
      for (const id of Object.keys(state.engines)) Object.assign(state.engines[id], saved.engines?.[id] || {});
      state.rememberKeys = !!saved.rememberKeys;
      Object.assign(state.testset, saved.testset || {}, { custom: [] });
      Object.assign(state.scoring, saved.scoring || {});
      if (saved.metric === 'wer' || saved.metric === 'cer') state.metric = saved.metric;
      if (saved.run && Array.isArray(saved.run.pages)) {
        Object.assign(state.run, saved.run);
        if (state.run.status === 'running') state.run.status = 'cancelled';
        state.results = saved.results || {};
      }
    }
    const keys = JSON.parse(localStorage.getItem(KEYSTORE) || 'null');
    if (keys) {
      Object.assign(state.keys, keys);
      state.rememberKeys = true;
    }
  } catch {
    /* start fresh */
  }
}

export const enabledEngines = () => ENGINES.filter((e) => state.engines[e.id]?.on);

export function plannedPages() {
  const { fonts, conds, cats, custom } = state.testset;
  const pages = [];
  for (const t of TEXTS) {
    if (!cats.includes(t.cat)) continue;
    for (const f of Object.keys(FONTS)) {
      if (!fonts.includes(f)) continue;
      for (const c of Object.keys(CONDITIONS)) {
        if (!conds.includes(c)) continue;
        pages.push({ id: `${t.id}-${f}-${c}`, textId: t.id, text: t.text, cat: t.cat, font: f, cond: c });
      }
    }
  }
  for (const c of custom) pages.push({ ...c });
  return pages;
}

export function missingKeys() {
  return enabledEngines().filter((e) => e.needsKey && !state.keys[e.id]?.trim());
}

export const hasResults = () => Object.keys(state.results).length > 0;
