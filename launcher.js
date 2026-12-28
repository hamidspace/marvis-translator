// Marvis Translator launcher: starts Marvis with a local debug port and injects
// an English / Roman Urdu translation layer into every Marvis window.
// Marvis's own files are never modified. Requires Node 22+ (built-in WebSocket/fetch).
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');

const DIR = __dirname;
const cfg = Object.assign({
  port: 9333,
  marvisExe: '',               // auto-detected when empty
  onlineFallback: true,        // unknown text -> Google Translate (zh -> en / Roman Urdu)
  translateChat: false,        // also translate Marvis's chat replies (sends chat text to Google)
}, readJson('config.json', {}));

const dict = readJson('dict.json', {});
const userDict = readJson('dict.user.json', {});   // your own additions, wins over dict.json
Object.assign(dict, userDict);
const online = readJson('cache.json', {});
const onlineUr = readJson('cache.ur.json', {});
const unknown = readJson('unknown.json', {});
const injectSrc = fs.readFileSync(path.join(DIR, 'inject.js'), 'utf8');

function readJson(f, def) {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch { return def; }
}
let saveTimer = null;
function saveLater() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFileSync(path.join(DIR, 'cache.json'), JSON.stringify(online, null, 1), 'utf8');
    fs.writeFileSync(path.join(DIR, 'cache.ur.json'), JSON.stringify(onlineUr, null, 1), 'utf8');
    fs.writeFileSync(path.join(DIR, 'unknown.json'), JSON.stringify(unknown, null, 1), 'utf8');
  }, 1500);
}
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

function findMarvis() {
  if (cfg.marvisExe && fs.existsSync(cfg.marvisExe)) return cfg.marvisExe;
  const base = 'C:\\Program Files\\Tencent\\Marvis\\Application';
  try {
    const vers = fs.readdirSync(base).filter(v => fs.existsSync(path.join(base, v, 'Marvis.exe')))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (vers.length) return path.join(base, vers[0], 'Marvis.exe');
  } catch {}
  return null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function portUp() {
  try { const r = await fetch(`http://127.0.0.1:${cfg.port}/json/version`); return await r.json(); } catch { return null; }
}

function marvisRunning() {
  return new Promise(res => execFile('tasklist', ['/FI', 'IMAGENAME eq Marvis.exe', '/NH'], (e, out) => res(/Marvis\.exe/i.test(out || ''))));
}

async function launchMarvis() {
  const exe = findMarvis();
  if (!exe) { log('Marvis.exe not found. Set "marvisExe" in config.json.'); process.exit(1); }
  const args = [`--remote-debugging-port=${cfg.port}`, '--remote-debugging-address=127.0.0.1'];
  log('Starting Marvis:', exe);
  try {
    const p = spawn(exe, args, { detached: true, stdio: 'ignore' });
    p.on('error', e => { if (/740|EACCES|elevation/i.test(String(e.errno || e.code || e.message))) elevated(exe, args); else log('Launch error:', e.message); });
    p.unref();
  } catch (e) { elevated(exe, args); }
}
function elevated(exe, args) {
  log('Marvis needs admin rights - approve the Windows (UAC) prompt.');
  const list = args.map(a => `'${a}'`).join(',');
  spawn('powershell', ['-NoProfile', '-Command', `Start-Process -FilePath '${exe}' -ArgumentList ${list} -Verb RunAs`], { stdio: 'ignore' });
}

// Marvis is started by an elevated helper, so a normal process can't close it.
// One UAC prompt: close the running Marvis window process and reopen it with the debug port.
function restartElevated() {
  const exe = findMarvis();
  if (!exe) { log('Marvis.exe not found. Set "marvisExe" in config.json.'); process.exit(1); }
  // Full stop: the window, its agents, and Marvis's own bundled node/python helpers (e.g. the Gateway),
  // otherwise a leftover Gateway keeps the new Marvis stuck on the splash screen.
  const inner = `Stop-Process -Name Marvis,MarvisAgent,MarvisMCP -Force -ErrorAction SilentlyContinue; ` +
    `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*\\Tencent\\Marvis\\*' -and $_.Name -match '^(node|python|pythonw)\\.exe$' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; ` +
    `Start-Sleep -Seconds 3; ` +
    `Start-Process -FilePath '${exe}' -ArgumentList '--remote-debugging-port=${cfg.port}','--remote-debugging-address=127.0.0.1'`;
  const enc = Buffer.from(inner, 'utf16le').toString('base64');
  spawn('powershell', ['-NoProfile', '-Command',
    `Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${enc}'`], { stdio: 'ignore' });
}

// ---------- online fallback (Google Translate, zh -> en) ----------
async function translateBatch(list) {
  const result = {};
  let chunk = [];
  let size = 0;
  const flush = async () => {
    if (!chunk.length) return;
    const q = chunk.join('\n');
    try {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=' + encodeURIComponent(q);
      const j = await (await fetch(url)).json();
      const lines = j[0].map(x => x[0]).join('').split('\n');
      chunk.forEach((s, i) => { if (lines[i]) result[s] = lines[i].trim(); });
    } catch (e) { log('Online translate failed:', e.message); }
    chunk = []; size = 0;
  };
  // long / multi-line text: one request each so line breaks are kept
  for (const s of list.filter(s => s.includes('\n') || s.length > 120)) {
    try {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=' + encodeURIComponent(s);
      const j = await (await fetch(url)).json();
      result[s] = j[0].map(x => x[0]).join('').trim();
    } catch (e) { log('Online translate failed:', e.message); }
  }
  list = list.filter(s => !(s.includes('\n') || s.length > 120));
  for (const s of list) {
    if (size + s.length > 1200) await flush();
    chunk.push(s.replace(/\n/g, ' ')); size += s.length + 1;
  }
  await flush();
  return result;
}

// ---------- Roman Urdu (Google zh -> Urdu, then Google's Latin transliteration + cleanup) ----------
const ROMAN_FIX = [
  // English loanwords that come back phonetically mangled
  [/\bsastim\b/g, 'system'], [/\bsistam\b/g, 'system'], [/\beplication\b/g, 'application'], [/\beplikeshan\b/g, 'application'],
  [/\boperitions\b/g, 'operations'], [/\baarganization\b/g, 'organization'], [/\bsetings\b/g, 'settings'],
  [/\bfael\b/g, 'file'], [/\bfail\b/g, 'file'], [/\bfolder\b/g, 'folder'], [/\bkampyutar\b/g, 'computer'], [/\bcampyutar\b/g, 'computer'],
  [/\bkampiutar\b/g, 'computer'], [/\bwindoz\b/g, 'Windows'], [/\bantarnet\b/g, 'internet'], [/\bintarnet\b/g, 'internet'],
  [/\bdaun ?lod\b/g, 'download'], [/\baplod\b/g, 'upload'], [/\bbraozar\b/g, 'browser'], [/\bvebsait\b/g, 'website'], [/\bwebsait\b/g, 'website'],
  [/\baep\b/g, 'app'], [/\beps\b/g, 'apps'], [/\bdatta\b/g, 'data'], [/\bdaita\b/g, 'data'], [/\btask\b/g, 'task'],
  [/\bmarwes\b/g, 'Marvis'], [/\bmarvis\b/g, 'Marvis'], [/\bmarwis\b/g, 'Marvis'],
  // common Urdu words, written the usual Roman Urdu way
  [/\bmin\b/g, 'main'], [/\bmen\b/g, 'mein'], [/\bhon\b/g, 'hoon'], [/\bhun\b/g, 'hoon'], [/\bhin\b/g, 'hain'], [/\bhen\b/g, 'hain'],
  [/\bkarin\b/g, 'karein'], [/\bkaren\b/g, 'karein'], [/\bkaryn\b/g, 'karein'], [/\bjaen\b/g, 'jayen'], [/\bapani\b/g, 'apni'], [/\bapana\b/g, 'apna'],
  [/\bapane\b/g, 'apne'], [/\bap\b/g, 'aap'], [/\bham\b/g, 'hum'], [/\byh\b/g, 'yeh'], [/\bwh\b/g, 'woh'], [/\bsarf\b/g, 'sirf'],
  [/\bswal\b/g, 'sawal'], [/\bjwab\b/g, 'jawab'], [/\bzaroryat\b/g, 'zaroorat'], [/\bzarorat\b/g, 'zaroorat'], [/\bmalomat\b/g, 'maloomat'],
  [/\bmalomati\b/g, 'maloomati'], [/\bkiya\b/g, 'kya'], [/\bkun\b/g, 'kyun'], [/\bkis tarh\b/g, 'kis tarah'], [/\btarh\b/g, 'tarah'],
  [/\bmadd\b/g, 'madad'], [/\bshkriya\b/g, 'shukriya'], [/\bbht\b/g, 'bohat'], [/\bbhut\b/g, 'bohat'], [/\bbahut\b/g, 'bohat'],
  [/\bhay\b/g, 'hai'], [/\bhe\b/g, 'hai'], [/\bthek\b/g, 'theek'], [/\bmajhe\b/g, 'mujhe'], [/\bmajh\b/g, 'mujh'], [/\bmjhe\b/g, 'mujhe'],
  [/\bor\b/g, 'aur'], [/\bmosm\b/g, 'mausam'], [/\bbarowser\b/g, 'browser'], [/\bbrauzar\b/g, 'browser'], [/\bdaraio\b/g, 'drive'],
  [/\bdraiv\b/g, 'drive'], [/\bsaf\b/g, 'saaf'], [/\bkach\b/g, 'kuch'], [/\bkchh\b/g, 'kuch'], [/\btalash\b/g, 'talaash'],
  [/\bjgah\b/g, 'jagah'], [/\bkhali\b/g, 'khaali'], [/\bhe\b/g, 'hai'], [/\bthy\b/g, 'thay'], [/\bty\b/g, 'thay'],
  [/\bkasi\b/g, 'kisi'], [/\bnaarmal\b/g, 'normal'], [/\bnarmal\b/g, 'normal'], [/\bwaqat\b/g, 'waqt'], [/\bwqt\b/g, 'waqt'],
  [/\bsharo\b/g, 'shuru'], [/\bshro\b/g, 'shuru'], [/\batna\b/g, 'itna'], [/\butna\b/g, 'utna'], [/\bkho\b/g, 'kaho'],
  [/\bkah\b/g, 'keh'], [/\bwah\b/g, 'woh'], [/\bpochh\b/g, 'pooch'], [/\bpochhna\b/g, 'poochna'], [/\bzarort\b/g, 'zaroorat'],
  [/\bchies\b/g, 'cheez'], [/\bchiz\b/g, 'cheez'], [/\bchizen\b/g, 'cheezein'], [/\bkisa\b/g, 'kaisa'], [/\bkasa\b/g, 'kaisa'],
  [/\bab\b/g, 'ab'], [/\babhi\b/g, 'abhi'], [/\bjldi\b/g, 'jaldi'], [/\bdekhen\b/g, 'dekhein'], [/\bbtaen\b/g, 'batayein'],
  [/\bbataen\b/g, 'batayein'], [/\bchahen\b/g, 'chahein'], [/\bsakon\b/g, 'sakoon'], [/\bmshkl\b/g, 'mushkil'], [/\bmasla\b/g, 'masla'],
  [/\bdon ga\b/g, 'dunga'], [/\bdon gi\b/g, 'dungi'], [/\bkaron ga\b/g, 'karunga'], [/\bkaron gi\b/g, 'karungi'],
  [/\bbat ao\b/g, 'batao'], [/\bbta ao\b/g, 'batao'], [/\bkam\b(?= (shuru|hai|karna|kar))/g, 'kaam'],
  [/\bhelo\b/g, 'hello'], [/\bkise\b/g, 'kaise'], [/\bkese\b/g, 'kaise'], [/\bjese\b/g, 'jaise'], [/\bwese\b/g, 'waise'],
  [/\bbas,/g, 'Boss,'], [/\bbas\b(?=\s*[,!])/g, 'Boss'], [/\bgb\b/g, 'GB'], [/\bmb\b/g, 'MB'], [/\bai\b/g, 'AI'], [/\bpc\b/g, 'PC'],
];
function romanFix(s) {
  let out = s.normalize('NFD').replace(/[̀-ͯ]/g, '');   // drop diacritics (case kept, so "C", "12GB" survive)
  out = out.replace(/\b[A-Za-z]+\b/g, w => /^[A-Z0-9]{2,}$|^[A-Z]$/.test(w) ? w : w.toLowerCase());
  for (const [re, to] of ROMAN_FIX) out = out.replace(new RegExp(re.source, 'gi'), to);
  out = out.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());     // sentence case
  return out;
}
async function romanLine(line) {
  if (!/[㐀-鿿]/.test(line)) return line;
  const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=ur&dt=t&dt=rm&q=' + encodeURIComponent(line);
  const j = await (await fetch(url)).json();
  const rm = j[0].filter(x => !x[0] && (x[2] || x[3])).map(x => x[2] || x[3]).join(' ');
  return rm ? romanFix(rm) : line;
}
async function translateUr(list) {
  const result = {};
  const queue = [...list];
  const worker = async () => {
    for (let s; (s = queue.shift()) !== undefined;) {
      try {
        const lines = s.split('\n');
        const out = [];
        for (const l of lines) out.push(await romanLine(l));
        result[s] = out.join('\n').trim();
      } catch (e) { log('Roman Urdu translate failed:', e.message); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return result;
}

// ---------- CDP ----------
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0; this.cb = new Map(); this.handlers = [];
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && this.cb.has(m.id)) { this.cb.get(m.id)(m); this.cb.delete(m.id); }
      else this.handlers.forEach(h => h(m));
    };
    this.closed = new Promise(res => { this.ws.onclose = res; });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise(res => this.cb.set(id, res));
  }
  on(h) { this.handlers.push(h); }
}

function buildSource() {
  return `window.__MTX_DICT=${JSON.stringify(dict)};window.__MTX_ONLINE=${JSON.stringify(online)};` +
    `window.__MTX_ONLINE_UR=${JSON.stringify(onlineUr)};window.__MTX_CFG=${JSON.stringify({ translateChat: !!cfg.translateChat })};\n${injectSrc}`;
}

async function run() {
  let ver = await portUp();
  if (process.argv.includes('--restart') && await marvisRunning()) {   // force a clean full restart
    log('Restarting Marvis completely - approve the Windows (UAC) prompt.');
    restartElevated();
    await sleep(8000);
    ver = null;
    for (let i = 0; i < 60 && !ver; i++) { await sleep(1000); ver = await portUp(); }
    if (!ver) { log('Marvis did not come back with the debug port.'); process.exit(3); }
  }
  if (!ver) {
    if (await marvisRunning()) {
      log('Marvis is already open without translation support - restarting it.');
      log('Approve the Windows (UAC) prompt so Marvis can be restarted.');
      restartElevated();
    } else {
      await launchMarvis();
    }
    for (let i = 0; i < 60 && !ver; i++) { await sleep(1000); ver = await portUp(); }
    if (!ver) { log('Marvis did not open the debug port. It may block this mode.'); process.exit(3); }
  }
  // Stay attached: if the debug connection drops while Marvis is still open, reconnect.
  for (;;) {
    await session(ver);
    for (let i = 0; i < 20; i++) { await sleep(3000); ver = await portUp(); if (ver) break; }
    if (!ver) { log('Marvis closed.'); return; }
    log('Connection dropped - reconnecting...');
  }
}

async function session(ver) {
  log('Connected to Marvis', ver.Browser || '');
  const cdp = new CDP(ver.webSocketDebuggerUrl);
  await cdp.ready;
  const sessions = new Map();   // sessionId -> targetId
  const attached = new Set();

  cdp.on(async m => {
    if (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') {
      maybeAttach(m.params.targetInfo);
    } else if (m.method === 'Target.attachedToTarget') {
      const sid = m.params.sessionId;
      sessions.set(sid, m.params.targetInfo.targetId);
      await setup(sid, m.params.targetInfo);
    } else if (m.method === 'Target.detachedFromTarget') {
      attached.delete(sessions.get(m.params.sessionId));
      sessions.delete(m.params.sessionId);
    } else if (m.method === 'Runtime.bindingCalled' && m.params.name === '__mtxReport') {
      onReport(JSON.parse(m.params.payload));
    }
  });

  function maybeAttach(t) {
    if (!['page', 'webview'].includes(t.type)) return;
    if (/^devtools:|^chrome-extension:/.test(t.url) || attached.has(t.targetId)) return;
    // never touch login / OAuth windows (WeChat, QQ) - only Marvis's own pages
    if (/weixin\.qq\.com|graph\.qq\.com|ptlogin|xui\.ptlogin2|wx\.qq\.com/.test(t.url)) return;
    attached.add(t.targetId);
    cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  }

  async function setup(sid, info) {
    const src = buildSource();
    await cdp.send('Runtime.enable', {}, sid);
    await cdp.send('Runtime.addBinding', { name: '__mtxReport' }, sid);
    await cdp.send('Page.enable', {}, sid);
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: src }, sid);
    await cdp.send('Runtime.evaluate', { expression: src }, sid);
    await cdp.send('Runtime.runIfWaitingForDebugger', {}, sid);
    log('Translating window:', (info.title || info.url || '').slice(0, 70));
  }

  let busy = Promise.resolve();
  function onReport(payload) {
    const { lang, items } = Array.isArray(payload) ? { lang: 'en', items: payload } : payload;
    const store = lang === 'ur' ? onlineUr : online;
    const fresh = items.filter(s => !store[s] && !dict[s]);
    for (const s of fresh) if (s.length <= 40) unknown[s] = (unknown[s] || 0) + 1;
    saveLater();
    if (!cfg.onlineFallback || !fresh.length) return;
    busy = busy.then(async () => {
      const todo = fresh.filter(s => !store[s]);
      if (!todo.length) return;
      const got = lang === 'ur' ? await translateUr(todo) : await translateBatch(todo);
      Object.assign(store, got);
      saveLater();
      const expr = `window.__mtx && window.__mtx.addOnline(${JSON.stringify(got)}, ${JSON.stringify(lang)})`;
      for (const sid of sessions.keys()) cdp.send('Runtime.evaluate', { expression: expr }, sid);
    }).catch(e => log('Translate error:', e.message));
  }

  await cdp.send('Target.setDiscoverTargets', { discover: true });
  const { result } = await cdp.send('Target.getTargets');
  (result?.targetInfos || []).forEach(maybeAttach);
  log('Running. Use the EN / UR / 中 switch at the bottom-right of Marvis. Keep this window open.');
  // heartbeat keeps the socket alive and detects a silent drop
  const hb = setInterval(async () => {
    const r = await Promise.race([cdp.send('Browser.getVersion'), sleep(10000).then(() => null)]);
    if (!r) { try { cdp.ws.close(); } catch {} }
  }, 15000);
  await cdp.closed;
  clearInterval(hb);
}

run().catch(e => { log('Error:', e.message); process.exit(1); });
