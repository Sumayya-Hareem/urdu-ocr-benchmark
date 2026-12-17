import { esc } from './util.js';
import { METHOD } from './export.js';
import { PROMPT, ENGINES } from './engines.js';

export function mount(root) {
  root.innerHTML = `<div class="page-head"><div class="eyebrow">Reference</div><h1>Method</h1><p class="lede">How the pages are made, how the engines are asked, and how a score is worked out.</p></div>
  <div class="prose">
    ${METHOD.map((m) => `<h3>${esc(m.h)}</h3><p>${esc(m.p)}</p>`).join('')}
    <h3>The instruction every hosted engine gets</h3>
    <p><code>${esc(PROMPT)}</code></p>
    <p>Temperature is left at the provider’s default for Claude and set to 0 for Gemini. Cloud Vision is not a language model and takes only the Urdu language hint.</p>
    <h3>The engines</h3>
    <ul>${ENGINES.map((e) => `<li><strong>${esc(e.name)}</strong>: ${esc(e.blurb)}</li>`).join('')}</ul>
    <h3>Your keys and your pages</h3>
    <ul>
      <li>This site is a set of static files. It has no server and no account.</li>
      <li>A key is held in the open tab. If you tick “Remember my keys”, it is kept in this browser’s local storage, in plain text, until you untick the box.</li>
      <li>A key is sent only to the provider it belongs to, and is never put in an export.</li>
      <li>Test pages are drawn on your device. Pages go off the device only when a hosted engine reads them.</li>
    </ul>
    <h3>Limits</h3>
    <ul>
      <li>The passages are short and the page designs are clean. Real scans carry stamps, tables, ruled lines and mixed layouts that are not tested here.</li>
      <li>Hosted models change. The same model name can behave differently next month, so the date in each report matters.</li>
      <li>Ranking by error rate says nothing about price, privacy terms or how an engine copes with a full page layout.</li>
    </ul>
  </div>`;
}
export function update() {}
export function unmount() {}
