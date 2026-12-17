// Scoring: normalise both texts, then count edits (substitutions, deletions,
// insertions) with a standard Levenshtein alignment.

const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u0640]/g;
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF\u00AD]/g;

// Arabic-script letters that look the same or are typed interchangeably.
const LETTERS = {
  '\u064A': '\u06CC', // ي -> ی
  '\u0649': '\u06CC', // ى -> ی
  '\u0643': '\u06A9', // ك -> ک
  '\u0647': '\u06C1', // ه -> ہ
  '\u0629': '\u06C3', // ة -> ۃ
};

export const DEFAULT_OPTIONS = { letters: true, digits: true, punct: false };

export function normalize(input, opts = DEFAULT_OPTIONS) {
  let s = String(input ?? '').normalize('NFKC');
  s = s.replace(INVISIBLE, '').replace(MARKS, '');
  if (opts.letters) s = s.replace(/[\u064A\u0649\u0643\u0647\u0629]/g, (c) => LETTERS[c]);
  if (opts.digits) {
    s = s.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660));
    s = s.replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
  }
  if (opts.punct) s = s.replace(/[\p{P}\p{S}]/gu, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// Edit distance with a back-trace. Works on any two arrays.
export function align(a, b) {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const dir = new Uint8Array((n + 1) * w); // 0 diagonal, 1 delete, 2 insert
  let prev = new Int32Array(w);
  let cur = new Int32Array(w);
  for (let j = 0; j <= m; j++) {
    prev[j] = j;
    dir[j] = 2;
  }
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    dir[i * w] = 1;
    const ai = a[i - 1];
    for (let j = 1; j <= m; j++) {
      let best = prev[j - 1] + (ai === b[j - 1] ? 0 : 1);
      let d = 0;
      const del = prev[j] + 1;
      if (del < best) {
        best = del;
        d = 1;
      }
      const ins = cur[j - 1] + 1;
      if (ins < best) {
        best = ins;
        d = 2;
      }
      cur[j] = best;
      dir[i * w + j] = d;
    }
    const t = prev;
    prev = cur;
    cur = t;
  }
  let i = n;
  let j = m;
  let S = 0;
  let D = 0;
  let I = 0;
  const ops = [];
  while (i > 0 || j > 0) {
    const d = dir[i * w + j];
    if (i > 0 && j > 0 && d === 0) {
      if (a[i - 1] === b[j - 1]) ops.push({ t: 'eq', r: a[i - 1], h: b[j - 1] });
      else {
        S++;
        ops.push({ t: 'sub', r: a[i - 1], h: b[j - 1] });
      }
      i--;
      j--;
    } else if (i > 0 && (d === 1 || j === 0)) {
      D++;
      ops.push({ t: 'del', r: a[i - 1] });
      i--;
    } else {
      I++;
      ops.push({ t: 'ins', h: b[j - 1] });
      j--;
    }
  }
  ops.reverse();
  return { dist: S + D + I, S, D, I, ops };
}

// Score one OCR output against its known text.
export function scorePair(reference, output, opts = DEFAULT_OPTIONS, withOps = false) {
  const ref = normalize(reference, opts);
  let hyp = normalize(output, opts);
  const refChars = Array.from(ref);
  let hypChars = Array.from(hyp);
  const cap = refChars.length * 4 + 60; // a runaway output should not stall the page
  if (hypChars.length > cap) {
    hypChars = hypChars.slice(0, cap);
    hyp = hypChars.join('');
  }
  const c = align(refChars, hypChars);
  const refWords = ref ? ref.split(' ') : [];
  const hypWords = hyp ? hyp.split(' ') : [];
  const wc = align(refWords, hypWords);
  const out = {
    n: refChars.length,
    edits: c.dist,
    S: c.S,
    D: c.D,
    I: c.I,
    cer: refChars.length ? c.dist / refChars.length : 0,
    wn: refWords.length,
    wedits: wc.dist,
    wer: refWords.length ? wc.dist / refWords.length : 0,
  };
  if (withOps) {
    out.ops = c.ops;
    out.ref = ref;
    out.hyp = hyp;
  }
  return out;
}

// Pool many scored rows: total edits divided by total reference length, so a
// long page counts for more than a short one.
export function pool(rows) {
  const t = { pages: rows.length, n: 0, edits: 0, S: 0, D: 0, I: 0, wn: 0, wedits: 0, ms: 0, msCount: 0 };
  for (const r of rows) {
    t.n += r.n;
    t.edits += r.edits;
    t.S += r.S;
    t.D += r.D;
    t.I += r.I;
    t.wn += r.wn;
    t.wedits += r.wedits;
    if (r.ms != null) {
      t.ms += r.ms;
      t.msCount++;
    }
  }
  t.cer = t.n ? t.edits / t.n : null;
  t.wer = t.wn ? t.wedits / t.wn : null;
  t.avgMs = t.msCount ? t.ms / t.msCount : null;
  return t;
}
