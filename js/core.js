'use strict';
/* Shared helpers, saved data and the tool list. Everything runs on this device. */

const $ = (s, root = document) => root.querySelector(s);

/* Builds elements from text, so file names and contents are never treated as HTML. */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'aria' || k === 'data') for (const [a, b] of Object.entries(v)) n.setAttribute(`${k}-${a}`, b);
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(k => k != null && k !== false));
  return n;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || ICONS.file;
  return s;
}
/* A sheet of paper with its format on a coloured band. */
const SHEET = {
  PDF: ['#ff6a5e', '#d92f25'], DOC: ['#5b93ff', '#2458e0'], XLS: ['#34c587', '#0c8050'], CSV: ['#34c587', '#0c8050'], ODS: ['#34c587', '#0c8050'], JSON: ['#3fb7a0', '#13796a'],
  JPG: ['#b48bff', '#7a45e6'], PNG: ['#ff8fc0', '#cf3d7f'], WEBP: ['#7f9bff', '#4a5fe0'], TXT: ['#8d97aa', '#5b6579'], MD: ['#69748a', '#363f52'], ZIP: ['#f5ad2f', '#b96f04'],
  HTML: ['#ff9d57', '#d6590f'], PPT: ['#ff9468', '#d14a1c'], CODE: ['#3fa9d6', '#136f9a'], KEY: ['#f07aa8', '#b92f68'], QR: ['#4cc3d6', '#12798d'], CALC: ['#4cc3d6', '#12798d'],
};
const SAME = { DOCX: 'DOC', XLSX: 'XLS', TSV: 'CSV', PPTX: 'PPT', YAML: 'CODE', GIF: 'PNG', SVG: 'WEBP', ICO: 'WEBP', AVIF: 'WEBP', BMP: 'JPG', LOCKED: 'KEY' };
let sheets = 0;
function sheet(kind, sign) {
  const label = (kind || 'file').toUpperCase().slice(0, 6), short = label === 'LOCKED' ? 'LOCK' : SAME[label] && ['DOC', 'XLS', 'PPT'].includes(SAME[label]) ? SAME[label] : label.slice(0, 5);
  const [a, b] = SHEET[SAME[label] || label] || SHEET.TXT, id = `sheet${sheets++}`;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 40 50'); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path class="paper-fill" d="M6 1h20l13 13v30a5 5 0 0 1-5 5H6a5 5 0 0 1-5-5V6a5 5 0 0 1 5-5z"/><path d="M26 1l13 13H30a4 4 0 0 1-4-4z" fill="${a}" opacity=".4"/><path class="paper-line" d="M8 11h11M8 17h16"/><rect x="1" y="25" width="38" height="17" fill="url(#${id})"/><text x="20" y="37.4" text-anchor="middle"></text>`;
  const t = s.lastChild; t.textContent = short; t.setAttribute('font-size', short.length > 4 ? 9 : short.length > 3 ? 11 : 13);
  return el('span', { class: 'sheet-icon' }, s, sign && el('i', {}, icon(sign)));
}
const button = (label, onclick, props = {}, ic) => el('button', { type: 'button', onclick, ...props }, ic && icon(ic), label);
const iconButton = (label, ic, onclick, props = {}) => el('button', { type: 'button', class: 'icon', title: label, onclick, ...props, aria: { label } }, icon(ic));

/* ---------- names, sizes, files ---------- */
const ALIAS = { jpeg: 'jpg', htm: 'html', markdown: 'md', yml: 'yaml' };
const extOf = name => { const e = name.includes('.') ? name.split('.').pop().toLowerCase() : ''; return ALIAS[e] || e; };
const stem = name => name.replace(/\.[^.]+$/, '') || 'file';
const size = n => n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`;
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const MIME = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', ico: 'image/x-icon',
  txt: 'text/plain', md: 'text/markdown', html: 'text/html', csv: 'text/csv', json: 'application/json', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ods: 'application/vnd.oasis.opendocument.spreadsheet',
};
const make = (name, data, note) => ({ name, note, blob: data instanceof Blob ? data : new Blob([data], { type: MIME[extOf(name)] || 'application/octet-stream' }) });
const bytes = async f => new Uint8Array(await f.arrayBuffer());

async function readText(f) {
  const b = await bytes(f);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function uniqueNames(list) {
  const used = new Set();
  return list.map(f => {
    let name = f.name;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${stem(f.name)} (${i})${/\.[^.]+$/.exec(f.name)?.[0] || ''}`;
    used.add(name.toLowerCase());
    return { ...f, name };
  });
}
async function zipOf(list) {
  await need('zip');
  const z = new JSZip();
  for (const f of uniqueNames(list)) z.file(f.name, f.blob);
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

let toastTimer;
function toast(text, ms = 2400) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), ms);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const t = el('textarea', { value: text, style: 'position:fixed;opacity:0' });
    (document.querySelector('dialog[open]') || document.body).append(t); t.select(); document.execCommand('copy'); t.remove();
  }
  toast('Copied');
}
/* A yes or no question. */
function ask(question, yes) {
  return new Promise(ok => {
    let answer = false;
    const d = el('dialog', { onclose: () => { d.remove(); ok(answer); }, aria: { label: question } }, el('h2', {}, question),
      el('div', { class: 'bar choices' }, button('Cancel', () => d.close()), button(yes, () => { answer = true; d.close(); }, { class: 'solid' })));
    document.body.append(d); d.showModal();
  });
}
/* Lets the page repaint during long work. */
const breathe = () => new Promise(r => setTimeout(r));

/* A failure whose message is meant for the person. */
class Problem extends Error {}
const explain = e => {
  if (e instanceof Problem) return e.message;
  console.error(e);
  return "This file couldn't be processed. It may be damaged or use a feature this tool doesn't support.";
};

/* ---------- libraries, loaded the first time a tool needs them ---------- */
const LIBS = {
  pdflib: ['pdf-lib.min.js'], pdfjs: ['pdf.min.js', 'pdf.worker.min.js'], docx: ['docx.js'], mammoth: ['mammoth.browser.min.js'],
  preview: ['jszip.min.js', 'docx-preview.min.js'], pdfmake: ['pdfmake.min.js', 'vfs_fonts.js', 'html-to-pdfmake.js'], zip: ['jszip.min.js'],
  marked: ['marked.umd.js'], turndown: ['turndown.js', 'turndown-plugin-gfm.js'], purify: ['purify.min.js'], xlsx: ['xlsx.full.min.js'],
  upng: ['pako.min.js', 'UPNG.js'], diff: ['diff.min.js'], yaml: ['js-yaml.min.js'], qr: ['qrcode.js'],
};
const loaded = {};
const script = file => loaded[file] ||= new Promise((ok, bad) => {
  const s = el('script', { src: `vendor/${file}`, onload: ok });
  s.onerror = () => { delete loaded[file]; bad(new Problem(`Part of the app is missing (vendor/${file}). Copy the whole folder, not just the page.`)); };
  document.head.append(s);
});
let need = async (...names) => { for (const n of names) for (const f of LIBS[n]) await script(f); };

/* ---------- saved on this device ---------- */
const store = {
  get(k, or) { try { return JSON.parse(localStorage.getItem('docshift.' + k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem('docshift.' + k, JSON.stringify(v)); } catch { /* storage off or full */ } },
};
const KEEP_COUNT = 60, KEEP_BYTES = 400e6, KEEP_ONE = 100e6;
let dbOpen;
const db = () => dbOpen ||= new Promise((ok, bad) => {
  const r = indexedDB.open('docshift', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => bad(r.error);
});
const inStore = async (mode, fn) => {
  const t = (await db()).transaction('files', mode);
  const r = fn(t.objectStore('files'));
  return new Promise((ok, bad) => { t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => bad(t.error); });
};
const saved = {
  async all() { try { return (await inStore('readonly', s => s.getAll())).reverse(); } catch { return []; } },
  async add(list, toolId) {
    if (!store.get('keep', true)) return;
    try {
      for (const f of list) if (f.blob.size <= KEEP_ONE) await inStore('readwrite', s => s.add({ name: f.name, tool: toolId, at: Date.now(), size: f.blob.size, blob: f.blob }));
      let total = 0;
      for (const [i, f] of (await saved.all()).entries()) if ((total += f.size) > KEEP_BYTES || i >= KEEP_COUNT) await saved.remove(f.id);
    } catch (e) { console.warn('Not saved', e); }
  },
  remove: id => inStore('readwrite', s => s.delete(id)),
  clear: () => inStore('readwrite', s => s.clear()),
};

/* ---------- tools ---------- */
const CATS = {
  pdf: ['PDF', 'file-text'], docs: ['Documents', 'file-type'], images: ['Images', 'image'], data: ['Data', 'table'],
  text: ['Text', 'type'], dev: ['Developer', 'braces'], security: ['Security', 'shield-check'], utils: ['Utilities', 'ruler'],
};
/* A tool is one of:
   run(files, options, step)  files in, files out. `each` handles files one by one.
   fn(text, options)          text in, text out, updated while typing.
   view(root)                 draws its own page. */
const TOOLS = [];
const tool = t => TOOLS.push(t);
const byId = id => TOOLS.find(t => t.id === id);
const favourites = () => store.get('favourites', []);
const isFavourite = id => favourites().includes(id);
function toggleFavourite(id) { store.set('favourites', isFavourite(id) ? favourites().filter(x => x !== id) : [id, ...favourites()]); }

/* Option rows used by every tool. Returns the element and a function that reads the values. */
function optionFields(opts, onchange, key) {
  const before = key ? store.get('opts.' + key, {}) : {};
  const fields = {}, wraps = {};
  const read = () => Object.fromEntries(opts.map(o => {
    const f = fields[o.id];
    return [o.id, o.type === 'check' ? f.checked : ['number', 'range'].includes(o.type) ? Number(f.value) : f.value];
  }));
  const update = (tell = true) => {
    const v = read();
    for (const o of opts) wraps[o.id].hidden = !!o.show && !o.show(v);
    if (key) store.set('opts.' + key, Object.fromEntries(opts.filter(o => o.type !== 'password').map(o => [o.id, v[o.id]])));
    if (tell) onchange?.(v);
  };
  const box = el('div', { class: 'options' }, opts.map(o => {
    const type = o.type || 'select', id = `o-${o.id}`;
    const f = type === 'select' ? el('select', { id }, o.choices.map(c => { const [v, t] = Array.isArray(c) ? c : [c, c]; return el('option', { value: v }, t); }))
      : el('input', { id, type: type === 'check' ? 'checkbox' : type, placeholder: o.hint, autocomplete: type === 'password' ? 'new-password' : 'off' });
    for (const a of ['min', 'max', 'step']) if (o[a] != null) f[a] = o[a];
    let v = before[o.id] ?? o.value ?? '';
    if (type === 'select' && ![...f.options].some(x => x.value === String(v))) v = o.value ?? f.options[0].value;
    if (type === 'check') f.checked = !!v; else f.value = v;
    if (type === 'select' && f.selectedIndex < 0) f.selectedIndex = 0;
    const shown = type === 'range' ? el('output', {}, f.value + (o.unit || '')) : null;
    f.addEventListener('input', () => { if (shown) shown.textContent = f.value + (o.unit || ''); update(); });
    fields[o.id] = f;
    return wraps[o.id] = el('label', { class: `field ${type}`, htmlFor: id }, el('span', {}, o.label, shown), f);
  }));
  update(false);
  const valid = () => opts.every(o => wraps[o.id].hidden || fields[o.id].reportValidity());
  return { box, read, valid, fields };
}

/* "1-3, 5, 8-" to page indexes. Empty means every page. */
function pageList(text, total) {
  if (!text.trim()) return [...Array(total).keys()];
  const out = [];
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)?(-)?(\d+)?$/.exec(part);
    if (!m || (!m[1] && !m[3])) throw new Problem(`"${part}" isn't a page range. Try something like 1-3, 5.`);
    const a = m[1] ? +m[1] : 1, b = m[3] ? +m[3] : m[2] ? total : a;
    if (a < 1 || b > total || a > b) throw new Problem(`"${part}" is outside this file, which has ${plural(total, 'page')}.`);
    for (let i = a; i <= b; i++) out.push(i - 1);
  }
  return out;
}
