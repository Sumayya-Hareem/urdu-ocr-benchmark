// Turns the saved raw outputs into scored rows and summaries.

import { state } from './state.js';
import { ENGINES, engineById } from './engines.js';
import { CONDITIONS, FONTS, condLabel } from './render.js';
import { CATEGORIES } from './corpus.js';
import { scorePair, pool } from './score.js';

export function scoredRows({ includeSim = true } = {}) {
  const rows = [];
  for (const page of state.run.pages) {
    for (const engineId of state.run.engineIds) {
      const engine = engineById(engineId);
      if (!engine || (!includeSim && engine.simulated)) continue;
      const r = state.results[`${page.id}|${engineId}`];
      if (!r) continue;
      if (r.error) {
        rows.push({ page, engineId, error: r.error });
        continue;
      }
      rows.push({ page, engineId, text: r.text, ms: r.ms, ...scorePair(page.text, r.text, state.scoring) });
    }
  }
  return rows;
}

const ok = (r) => !r.error;

export function buildModel({ includeSim = true } = {}) {
  const rows = scoredRows({ includeSim });
  const engineIds = ENGINES.map((e) => e.id).filter((id) => rows.some((r) => r.engineId === id));
  const pagesUsed = [...new Map(rows.map((r) => [r.page.id, r.page])).values()];

  const engines = engineIds.map((id) => {
    const e = engineById(id);
    const mine = rows.filter((r) => r.engineId === id);
    return {
      id,
      name: e.name,
      color: e.color,
      simulated: !!e.simulated,
      failed: mine.filter((r) => r.error).length,
      attempted: mine.length,
      ...pool(mine.filter(ok)),
    };
  });

  const metric = state.metric;
  const ranked = engines.filter((e) => e.pages > 0).sort((a, b) => a[metric] - b[metric]);

  const conds = [...Object.keys(CONDITIONS), 'custom'].filter((c) => pagesUsed.some((p) => p.cond === c));
  const cats = Object.keys(CATEGORIES).filter((c) => pagesUsed.some((p) => p.cat === c));
  const fonts = Object.keys(FONTS).filter((f) => pagesUsed.some((p) => p.font === f));

  const slice = (id, key, value) => {
    const subset = rows.filter((r) => r.engineId === id && ok(r) && r.page[key] === value);
    return subset.length ? pool(subset) : null;
  };
  const byCond = {};
  const byCat = {};
  const byFont = {};
  for (const id of engineIds) {
    byCond[id] = Object.fromEntries(conds.map((c) => [c, slice(id, 'cond', c)]));
    byCat[id] = Object.fromEntries(cats.map((c) => [c, slice(id, 'cat', c)]));
    byFont[id] = Object.fromEntries(fonts.map((f) => [f, slice(id, 'font', f)]));
  }

  // Hardest condition: pooled over the real engines when there are any.
  const realIds = engines.filter((e) => !e.simulated && e.pages > 0).map((e) => e.id);
  const hardIds = realIds.length ? realIds : engines.filter((e) => e.pages > 0).map((e) => e.id);
  let hardest = null;
  for (const c of conds) {
    const p = pool(rows.filter((r) => ok(r) && hardIds.includes(r.engineId) && r.page.cond === c));
    if (p.cer != null && (!hardest || p.cer > hardest.cer)) hardest = { cond: c, cer: p.cer };
  }

  return {
    generatedAt: new Date(),
    scoring: { ...state.scoring },
    metric,
    rows,
    pages: pagesUsed,
    engines,
    ranked,
    conds,
    cats,
    fonts,
    byCond,
    byCat,
    byFont,
    hardest,
    hasSimulated: engines.some((e) => e.simulated),
    onlySimulated: engines.length > 0 && engines.every((e) => e.simulated),
  };
}

export function summaryText(model) {
  const metricName = model.metric === 'wer' ? 'word error rate' : 'character error rate';
  const ranked = model.ranked.filter((e) => !e.simulated);
  const list = ranked.length ? ranked : model.ranked;
  if (!list.length) return 'No results yet.';
  const pagesN = model.pages.length;
  const parts = list.map((e) => `${e.name} ${(e[model.metric] * 100).toFixed(1)}%`);
  let s = `Urdu OCR benchmark: ${pagesN} test pages, ${list.length} engine${list.length > 1 ? 's' : ''}. Lowest ${metricName}: ${parts[0]}`;
  if (parts.length > 1) s += `, then ${parts.slice(1).join(', ')}`;
  s += '.';
  if (model.hardest) s += ` The hardest pages were the ${condLabel(model.hardest.cond).toLowerCase()} ones.`;
  if (model.hasSimulated && !ranked.length) s += ' (Simulated practice results, not real engines.)';
  return s;
}
