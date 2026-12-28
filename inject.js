// Runs inside Marvis pages. The launcher prepends:  window.__MTX_DICT = {...}; window.__MTX_ONLINE = {...};
(function () {
  // Only the Marvis app page itself: never inside iframes or WeChat/QQ login pages.
  try { if (window !== window.top) return; } catch (e) { return; }
  if (!/^(marvis-client\.yyb\.qq\.com|localhost|127\.0\.0\.1)$/.test(location.hostname) && !/^(file|app):$/.test(location.protocol)) return;
  if (window.__mtx) {   // launcher re-attached: push the newest dictionary into the running page
    window.__mtx.addOnline(window.__MTX_ONLINE || {});
    window.__mtx.addOnline(window.__MTX_ONLINE_UR || {}, 'ur');
    window.__mtx.addDict(window.__MTX_DICT || {});
    return;
  }

  const CJK = /[㐀-鿿！-～　-〿]/;
  const HAS_HAN = /[㐀-鿿]/;
  const LONG = 40;            // longer text = chat/content: exact match only, never sent online
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  const WATCH_ATTRS = [...ATTRS, 'data-placeholder'];   // data-placeholder is handled by CSS, never rewritten
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'svg']);

  const dict = window.__MTX_DICT || {};
  const online = window.__MTX_ONLINE || {};       // zh -> English, filled by launcher
  const onlineUr = window.__MTX_ONLINE_UR || {};  // zh -> Roman Urdu, filled by launcher
  const cfg = Object.assign({ translateChat: false }, window.__MTX_CFG || {});
  let lang = 'en';
  try { lang = localStorage.getItem('mtx-lang') || 'en'; } catch (e) {}

  // substring regex over multi-char keys, longest first
  let subRe = null;
  function buildRe() {
    const keys = Object.keys(dict).filter(k => k.length >= 2 && HAS_HAN.test(k)).sort((a, b) => b.length - a.length);
    subRe = keys.length ? new RegExp(keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
  }
  buildRe();

  // Long text is translated only inside the app's own built-in content (cards, tips, empty states),
  // never inside chat messages or anything the user typed.
  const LONG_OK = '[class*="hotWord"],[class*="Card"],[class*="card"],[class*="escription"],[class*="ip_"],[class*="Tip"],[class*="guide"],[class*="Guide"],[class*="empty"],[class*="Empty"],[class*="banner"],[class*="Banner"],[class*="intro"],[class*="Intro"],[class*="skill"],[class*="Skill"],[class*="case"],[class*="Case"]';
  const LONG_NO = '[class*="essage"],[class*="arkdown"],[class*="ubble"],[class*="onversation"],[class*="answer"],[class*="Answer"],[class*="question"],[class*="Question"],[class*="chat-content"],[contenteditable]';
  function longAllowed(el) {
    try {
      if (!el || el.closest('[contenteditable]')) return false;      // never what the user is typing
      if (cfg.translateChat) return true;                             // chat replies too (config.json)
      return !!(el.closest(LONG_OK) && !el.closest(LONG_NO));
    } catch (e) { return false; }
  }

  // queue unknown text for the launcher, per language
  const pending = { en: new Set(), ur: new Set() };
  let reportTimer = null;
  function report(s, long) {
    const l = lang === 'ur' ? 'ur' : 'en';
    const have = l === 'ur' ? onlineUr : online;
    if ((s.length > LONG && !long) || pending[l].has(s) || have[s]) return;
    pending[l].add(s);
    clearTimeout(reportTimer);
    reportTimer = setTimeout(() => {
      for (const k of ['en', 'ur']) {
        if (!pending[k].size) continue;
        const items = [...pending[k]]; pending[k].clear();
        try { window.__mtxReport && window.__mtxReport(JSON.stringify({ lang: k, items })); } catch (e) {}
      }
    }, 400);
  }
  // streaming chat replies change every few ms: only send text that stayed the same for a moment
  function reportWhenStable(s, node) {
    if (!node) return report(s, true);
    clearTimeout(node.__mtxT);
    node.__mtxT = setTimeout(() => {
      const o = origText.get(node);
      if (node.isConnected && o && o.src.trim() === s) report(s, true);
    }, 1200);
  }

  function pick(entry) { return lang === 'ur' ? entry[1] : entry[0]; }

  function tr(raw, el, node) {
    if (lang === 'zh' || !raw || !HAS_HAN.test(raw)) return raw;
    const lead = raw.match(/^\s*/)[0], tail = raw.match(/\s*$/)[0];
    const s = raw.trim();
    if (dict[s]) return lead + pick(dict[s]) + tail;
    const want = lang === 'ur' ? onlineUr : online;
    if (want[s]) return lead + want[s] + tail;
    const fallback = lang === 'ur' ? online[s] : null;   // show English until Roman Urdu arrives
    if (s.length > LONG) {
      if (longAllowed(el)) reportWhenStable(s, node);
      return fallback ? lead + fallback + tail : raw;
    }
    if (fallback) { report(s); return lead + fallback + tail; }
    let out = subRe ? s.replace(subRe, m => ' ' + pick(dict[m]) + ' ') : s;
    out = out.replace(/\s{2,}/g, ' ').replace(/\s+([,.:;!?，。：；！？」”)])/g, '$1').trim();
    if (HAS_HAN.test(out)) report(s);
    return lead + out + tail;
  }

  // original text per node / attribute so we can switch languages back and forth
  const origText = new WeakMap();
  const origAttr = new WeakMap();
  let selfEdit = false;

  function skip(el) {
    for (let n = el; n; n = n.parentElement) {
      if (SKIP_TAGS.has(n.tagName) || n.isContentEditable || n.id === 'mtx-host') return true;
    }
    return false;
  }

  // Placeholders inside editors: never touch the attribute (the editor fights back);
  // instead override the ::before text with a CSS rule keyed on the original value.
  const placeholders = new Set();
  function notePlaceholder(el) {
    const v = el.getAttribute('data-placeholder');
    if (v && HAS_HAN.test(v) && !placeholders.has(v)) { placeholders.add(v); paintCss(); }
  }
  function paintCss() {
    let st = document.getElementById('mtx-style');
    if (!st) { st = document.createElement('style'); st.id = 'mtx-style'; (document.head || document.documentElement).appendChild(st); }
    const esc = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
    // fixed CSS-generated labels (text that lives in ::before/::after, not in the DOM)
    const PSEUDO = [['.xiaobao-ai-chat-input::after', '以上内容由AI生成']];
    st.textContent = lang === 'zh' ? '' : [...placeholders].map(v => {
      const t = tr(v);
      return t === v ? '' : `[data-placeholder="${esc(v)}"]::before{content:"${esc(t.trim())}" !important}`;
    }).concat(PSEUDO.map(([sel, zh]) => dict[zh] ? `${sel}{content:"${esc(pick(dict[zh]))}" !important}` : '')).join('\n');
  }

  // Safety valve: if the app keeps rewriting the same node, stop touching it.
  const hits = new WeakMap();
  function tooHot(node) {
    const now = Date.now();
    let h = hits.get(node);
    if (!h || now - h.t > 3000) { h = { t: now, n: 0 }; hits.set(node, h); }
    return ++h.n > 15;
  }

  function doText(node) {
    if (tooHot(node)) {   // e.g. a streaming reply: try again once it calms down
      if (!node.__mtxRetry) node.__mtxRetry = setTimeout(() => { node.__mtxRetry = null; if (node.isConnected) doText(node); }, 3200);
      return;
    }
    let o = origText.get(node);
    const cur = node.nodeValue;
    if (o === undefined || (cur !== o.out && cur !== o.src)) {
      if (!HAS_HAN.test(cur)) return;
      o = { src: cur, out: cur };
      origText.set(node, o);
    }
    if (node.parentElement && skip(node.parentElement)) return;
    const next = tr(o.src, node.parentElement, node);
    if (next !== node.nodeValue) { selfEdit = true; node.nodeValue = next; selfEdit = false; }
    o.out = next;
  }

  function doAttrs(el) {
    if (!el.getAttribute || tooHot(el)) return;
    let map = origAttr.get(el);
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v == null) continue;
      if (!map) { map = {}; origAttr.set(el, map); }
      let o = map[a];
      if (!o || (v !== o.out && v !== o.src)) {
        if (!HAS_HAN.test(v)) continue;
        o = map[a] = { src: v, out: v };
      }
      const next = tr(o.src);
      if (next !== v) { selfEdit = true; el.setAttribute(a, next); selfEdit = false; }
      o.out = next;
    }
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (skip(root)) { if (root.querySelectorAll) root.querySelectorAll('[data-placeholder]').forEach(notePlaceholder); return; }
      doAttrs(root);
    }
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.nodeType === 1 && (SKIP_TAGS.has(n.tagName) || n.id === 'mtx-host' || n.isContentEditable)
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    // editors (contenteditable) are never modified; their placeholders are swapped via CSS only
    if (root.querySelectorAll) root.querySelectorAll('[data-placeholder]').forEach(notePlaceholder);
    let n;
    while ((n = tw.nextNode())) {
      if (n.nodeType === 3) doText(n);
      else {
        doAttrs(n);
        if (n.shadowRoot) walk(n.shadowRoot);
      }
    }
  }

  function doTitle() {
    if (!window.__mtxTitle || !HAS_HAN.test(window.__mtxTitle)) {
      if (HAS_HAN.test(document.title)) window.__mtxTitle = document.title;
    }
    if (window.__mtxTitle) document.title = tr(window.__mtxTitle);
  }

  const queue = new Set();
  let scheduled = false;
  function flush() {
    scheduled = false;
    for (const n of queue) walk(n);
    queue.clear();
    doTitle();
  }
  const mo = new MutationObserver(muts => {
    if (selfEdit) return;
    for (const m of muts) {
      if (m.type === 'characterData') queue.add(m.target);
      else if (m.type === 'attributes') queue.add(m.target);
      else m.addedNodes.forEach(n => queue.add(n));
    }
    if (!scheduled) { scheduled = true; requestAnimationFrame(flush); setTimeout(flush, 120); }
  });

  // --- language switch pill (shadow DOM so the app's CSS can't touch it) ---
  function buildPill() {
    if (document.getElementById('mtx-host')) return;
    const host = document.createElement('div');
    host.id = 'mtx-host';
    host.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;';
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = `<style>
      .p{display:flex;gap:2px;padding:3px;border-radius:999px;background:rgba(20,20,28,.78);backdrop-filter:blur(6px);
         font:600 11px/1 system-ui,sans-serif;opacity:.55;transition:opacity .15s;box-shadow:0 2px 8px rgba(0,0,0,.25)}
      .p:hover{opacity:1}
      button{all:unset;cursor:pointer;color:#ccd;padding:5px 9px;border-radius:999px}
      button.on{background:#4f7cff;color:#fff}
    </style><div class="p">
      <button data-l="en" title="English">EN</button>
      <button data-l="ur" title="Roman Urdu">UR</button>
      <button data-l="zh" title="Original (Chinese)">中</button></div>`;
    sh.querySelectorAll('button').forEach(b => b.addEventListener('click', () => setLang(b.dataset.l)));
    (document.body || document.documentElement).appendChild(host);
    paintPill();
  }
  function paintPill() {
    const h = document.getElementById('mtx-host');
    if (h) h.shadowRoot.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.l === lang));
  }

  function setLang(l) {
    lang = l;
    try { localStorage.setItem('mtx-lang', l); } catch (e) {}
    paintPill();
    walk(document.body);
    paintCss();
  }

  function start() {
    buildPill();
    walk(document.body);
    doTitle();
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: WATCH_ATTRS });
    setInterval(() => { if (!document.getElementById('mtx-host')) buildPill(); }, 2000);
  }

  window.__mtx = {
    addOnline(map, l) { Object.assign(l === 'ur' ? onlineUr : online, map); walk(document.body); paintCss(); },
    addDict(map) { Object.assign(dict, map); buildRe(); walk(document.body); paintCss(); },
    refresh() { walk(document.body); },
    setLang,
  };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
