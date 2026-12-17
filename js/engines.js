// The OCR engines. Each one takes a PNG blob and returns plain text.
// API keys live in memory (or, if the visitor asks, in their own browser)
// and are only ever sent to the provider they belong to.

import { abs, loadScript, blobToBase64, sleep, mulberry32, hashStr } from './util.js';

export const PROMPT =
  'Transcribe all the text in this image exactly as written. The text is Urdu and may include English words and numbers. ' +
  'Keep the original script and the original digits. Reply with the transcription only: no translation, no explanation, no markdown.';

export const ENGINES = [
  {
    id: 'tesseract',
    name: 'Tesseract',
    color: '#257de0',
    tag: 'Free, runs in your browser',
    blurb:
      'Open-source OCR (version 5, Urdu model). No key and no upload: the page is read on your own device. The first run downloads about 9 MB.',
    link: null,
  },
  {
    id: 'gemini',
    name: 'Gemini',
    color: '#f47230',
    tag: 'Needs your API key',
    needsKey: true,
    model: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'],
    blurb: 'Google’s multimodal model, asked to transcribe the page. The model name is editable.',
    link: { label: 'Get a Gemini key', href: 'https://aistudio.google.com/apikey' },
  },
  {
    id: 'vision',
    name: 'Google Cloud Vision',
    color: '#00b894',
    tag: 'Needs your API key',
    needsKey: true,
    blurb: 'Google’s document text detection with the Urdu language hint.',
    link: { label: 'Open Cloud credentials', href: 'https://console.cloud.google.com/apis/credentials' },
  },
  {
    id: 'claude',
    name: 'Claude',
    color: '#f2a600',
    tag: 'Needs your API key',
    needsKey: true,
    model: 'claude-sonnet-5-5',
    models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
    blurb: 'Anthropic’s model, asked to transcribe the page. The model name is editable.',
    link: { label: 'Get a Claude key', href: 'https://console.anthropic.com/settings/keys' },
  },
  {
    id: 'practice',
    name: 'Practice engine',
    color: '#8b948f',
    tag: 'Simulated',
    simulated: true,
    blurb:
      'Not a real OCR engine. It copies the correct text and adds errors at a fixed rate, so you can try every screen and export without a key. Its numbers mean nothing.',
    link: null,
  },
];

export const engineById = (id) => ENGINES.find((e) => e.id === id);

export class EngineError extends Error {
  constructor(message, fatal = false) {
    super(message);
    this.fatal = fatal;
  }
}

async function postJSON(url, body, headers = {}) {
  const attempts = 3;
  for (let i = 0; i < attempts; i++) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    } catch {
      throw new EngineError(
        'The request did not go through. Check your connection, and that the key is allowed to be used from a web page.'
      );
    }
    if (res.ok) return res.json();
    const raw = await res.text();
    let message = raw;
    try {
      const j = JSON.parse(raw);
      message = j.error?.message || j.error?.status || j.message || raw;
    } catch {
      /* keep the raw text */
    }
    if ((res.status === 429 || res.status >= 500) && i < attempts - 1) {
      await sleep(1800 * (i + 1));
      continue;
    }
    const bad = [400, 401, 403].includes(res.status) && /key|auth|permission|credential|denied|invalid|unauthor/i.test(message);
    throw new EngineError(`${res.status}: ${String(message).slice(0, 260)}`, bad);
  }
  throw new EngineError('The provider kept refusing the request.');
}

/* ---------- Tesseract (in the browser) ---------- */

let tessWorker = null;
let tessLoading = null;

async function tesseract() {
  if (tessWorker) return tessWorker;
  if (!tessLoading) {
    tessLoading = (async () => {
      await loadScript(abs('vendor/tesseract/tesseract.min.js'));
      // eslint-disable-next-line no-undef
      tessWorker = await Tesseract.createWorker('urd', 1, {
        workerPath: abs('vendor/tesseract/worker.min.js'),
        corePath: abs('vendor/tesseract/core'),
        langPath: abs('vendor/tesseract/lang'),
        logger: () => {},
      });
      return tessWorker;
    })().catch((e) => {
      tessLoading = null;
      throw new EngineError('Tesseract could not start: ' + (e?.message || e), true);
    });
  }
  return tessLoading;
}

export async function disposeEngines() {
  if (tessWorker) {
    try {
      await tessWorker.terminate();
    } catch {
      /* ignore */
    }
  }
  tessWorker = null;
  tessLoading = null;
}

async function runTesseract(blob) {
  const w = await tesseract();
  const { data } = await w.recognize(blob);
  return data.text || '';
}

/* ---------- Hosted engines ---------- */

async function runGemini(blob, cfg) {
  const data = await blobToBase64(blob);
  const model = (cfg.model || 'gemini-2.5-flash').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.key)}`;
  const json = await postJSON(url, {
    contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: 'image/png', data } }] }],
    generationConfig: { temperature: 0 },
  });
  const parts = json.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || '').join('');
  if (!text && json.candidates?.[0]?.finishReason) {
    throw new EngineError('No text returned (' + json.candidates[0].finishReason + ').');
  }
  return text;
}

async function runVision(blob, cfg) {
  const content = await blobToBase64(blob);
  const url = `https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(cfg.key)}`;
  const json = await postJSON(url, {
    requests: [
      {
        image: { content },
        features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
        imageContext: { languageHints: ['ur'] },
      },
    ],
  });
  const r = json.responses?.[0] || {};
  if (r.error) throw new EngineError(`${r.error.code || ''} ${r.error.message || 'Vision returned an error.'}`.trim());
  return r.fullTextAnnotation?.text || '';
}

async function runClaude(blob, cfg) {
  const data = await blobToBase64(blob);
  const json = await postJSON(
    'https://api.anthropic.com/v1/messages',
    {
      model: (cfg.model || 'claude-sonnet-5-5').trim(),
      max_tokens: 1500,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    },
    {
      'x-api-key': cfg.key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    }
  );
  return (json.content || []).map((p) => p.text || '').join('');
}

/* ---------- Practice engine (simulated) ---------- */

const LOOKALIKES = [
  'بپتٹثن', 'جچحخ', 'دڈذ', 'رڑزژ', 'سش', 'صض', 'طظ', 'عغ', 'فق', 'کگ', 'لن', 'ہھ', 'یے', 'ءئ', '۱۷', '۳۴', '۵۶', '۰۹',
];
const RATE = { clean: 0.02, scan: 0.06, blur: 0.1, skew: 0.09, lowres: 0.15 };

async function runPractice(blob, cfg, spec) {
  const rnd = mulberry32(hashStr('practice:' + spec.id));
  const rate = RATE[spec.cond] ?? 0.08;
  await sleep(250 + rnd() * 500);
  let out = '';
  for (const ch of spec.text) {
    const r = rnd();
    if (ch === ' ' || r > rate) {
      out += ch;
      continue;
    }
    const group = LOOKALIKES.find((g) => g.includes(ch));
    if (r < rate * 0.55 && group) {
      const others = [...group].filter((c) => c !== ch);
      out += others[Math.floor(rnd() * others.length)];
    } else if (r < rate * 0.8) {
      /* dropped character */
    } else {
      out += ch + 'ا';
    }
  }
  return out;
}

// Called once before a run, so start-up time is not counted against the first page.
export async function prepare(engineId) {
  if (engineId === 'tesseract') await tesseract();
}

export async function recognize(engineId, blob, spec, cfg = {}) {
  switch (engineId) {
    case 'tesseract':
      return runTesseract(blob);
    case 'gemini':
      return runGemini(blob, cfg);
    case 'vision':
      return runVision(blob, cfg);
    case 'claude':
      return runClaude(blob, cfg);
    case 'practice':
      return runPractice(blob, cfg, spec);
    default:
      throw new EngineError('Unknown engine ' + engineId);
  }
}
