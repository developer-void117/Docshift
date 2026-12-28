'use strict';
/* Word to PDF: docx-preview lays out the document, then each page is copied into a PDF. */

const xmlDoc = s => new DOMParser().parseFromString(s, 'application/xml');
const tags = (n, name) => [...n.getElementsByTagName(name)];

/* Tidies the parts docx-preview can't read by itself. Returns the file, the fonts it names and what kind of page breaks it has. */
async function readyWord(file) {
  await need('zip');
  let z; try { z = await JSZip.loadAsync(await file.arrayBuffer()); } catch { throw new Problem(`${file.name} is damaged, locked or isn't really a Word file.`); }
  const main = z.file('word/document.xml') ? 'word/document.xml' : Object.keys(z.files).find(f => /^word\/document\d*\.xml$/.test(f));
  if (!main) throw new Problem(`${file.name} is damaged, locked or isn't really a Word file.`);
  const fonts = new Set(), write = x => new XMLSerializer().serializeToString(x), W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const parts = Object.keys(z.files).filter(f => f === main || /^word\/(styles|numbering|header\d*|footer\d*|footnotes|endnotes|theme\/theme\d*)\.xml$/.test(f)), docs = {};
  await Promise.all(parts.map(async f => {
    let s = await z.file(f).async('string'); const other = /xmlns:(\w+)="http:\/\/schemas\.openxmlformats\.org\/markup-compatibility\/2006"/.exec(s)?.[1];
    if (other && other !== 'mc') s = s.replace(new RegExp(`(</?|xmlns:|\\s)${other}:(?=\\w)|xmlns:${other}=`, 'g'), m => m.replace(other, 'mc')); docs[f] = s;
    for (const m of s.matchAll(/w:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"|typeface="([^"]+)"/g)) if ((m[1] || m[2]) && fonts.size < 60) fonts.add(m[1] || m[2]);
  }));
  // Word's own defaults, when the file leaves them out: Times New Roman, 10 point
  if (docs['word/styles.xml']) {
    const x = xmlDoc(docs['word/styles.xml']), make_ = (n, k, front) => { let c = [...n.children].find(e => e.nodeName === k); if (!c) { c = x.createElementNS(W, k); front ? n.prepend(c) : n.append(c); } return c; };
    if (!tags(x, 'parsererror').length) { const r = make_(make_(make_(x.documentElement, 'w:docDefaults', true), 'w:rPrDefault', true), 'w:rPr'); if (!tags(r, 'w:sz').length) make_(r, 'w:sz').setAttributeNS(W, 'w:val', '20');
      for (const s of tags(x, 'w:style')) if (!s.getAttribute('w:styleId')) s.remove(); // belongs to nothing
      for (const s of tags(x, 'w:style')) if (s.getAttribute('w:type') === 'character' && /^(1|true)$/.test(s.getAttribute('w:default'))) for (const p of tags(s, 'w:rPr')) p.remove(); // Word ignores these
      z.file('word/styles.xml', write(x)); }
  }
  // styles whose paragraphs sit close together when they follow each other
  const tight = new Set();
  if (docs['word/styles.xml']) {
    const all = Object.fromEntries(tags(xmlDoc(docs['word/styles.xml']), 'w:style').map(s => [s.getAttribute('w:styleId'), s]));
    const is = (s, n = 0) => { if (!s || n > 9) return false; const c = tags(s, 'w:contextualSpacing')[0]; return c ? !/^(0|false)$/.test(c.getAttribute('w:val')) : is(all[tags(s, 'w:basedOn')[0]?.getAttribute('w:val')], n + 1); };
    for (const [k, s] of Object.entries(all)) if (is(s)) tight.add(k);
  }
  const shapes = [], starts = []; let ground = null;
  for (const f of parts) {
    if (!/document|header|footer|notes/.test(f)) continue;
    const x = xmlDoc(docs[f]); if (tags(x, 'parsererror').length) continue;
    // drawings: use the older copy Word keeps beside them, which can be read
    if (f === main) { const [body, ...more] = tags(x, 'w:body'); for (const b of more) { body.append(...b.childNodes); b.remove(); } const g = tags(x, 'w:background')[0]?.getAttribute('w:color'); if (/^[0-9a-f]{6}$/i.test(g)) ground = hexRgb(g); }
    // wrappers the preview skips, along with everything inside them
    for (const k of ['w:sdt', 'w:smartTag', 'w:customXml']) for (const s of tags(x, k).reverse()) { const c = k === 'w:sdt' ? [...s.children].find(e => e.nodeName === 'w:sdtContent') : s; s.replaceWith(...[...(c?.childNodes || [])].filter(e => !/Pr$/.test(e.nodeName))); }
    for (const c of tags(x, 'w:checkBox')) { const at = c.parentNode.parentNode, on = tags(c, 'w:checked')[0] || tags(c, 'w:default')[0], t = x.createElementNS(W, 'w:t'); t.textContent = on && !/^(0|false)$/.test(on.getAttribute('w:val')) ? '☒' : '☐'; if (at.nodeName === 'w:fldChar') at.replaceWith(t); }
    if (f === main) { // where Word's own pages ended
      for (const b of tags(x, 'w:lastRenderedPageBreak')) { const t = x.createElementNS(W, 'w:t'); t.textContent = '\ue003'; b.replaceWith(t); }
      for (const a of tags(x, 'mc:AlternateContent')) { // drawn shapes: leave a picture in their place, to be swapped for the real thing
        const pick = tags(a, 'mc:Choice')[0], data = pick && /^wp[sgc]/.test(pick.getAttribute('Requires') || '') && tags(pick, 'a:graphicData')[0], shape = data?.firstElementChild, ext = data && tags(pick, 'wp:extent')[0];
        if (!shape || !ext || !/^w(sp|gp)$/.test(shape.localName)) continue;
        const id = `docshift${shapes.length}`, boxes = tags(shape, 'w:txbxContent').map(b => [...b.childNodes]);
        shapes.push({ id, shape, boxes }); data.replaceChildren(...xmlDoc(`<a xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${ext.getAttribute('cx')}" cy="${ext.getAttribute('cy')}"/></a:xfrm></pic:spPr></pic:pic></a>`).documentElement.childNodes);
        a.replaceWith(tags(pick, 'w:drawing')[0]);
      }
    }
    for (const a of tags(x, 'mc:AlternateContent')) {
      const back = tags(a, 'mc:Fallback')[0], pick = tags(a, 'mc:Choice')[0], src = back || pick;
      const kids = src?.childNodes.length ? [...src.childNodes] : [...(pick?.childNodes || [])]; a.replaceWith(...kids);
    }
    // text boxes with no older copy: keep their words
    for (const t of tags(x, 'wps:txbx')) { const p = t.closest('p'), body = tags(t, 'w:txbxContent')[0]; let host = t.parentNode; while (host && host.nodeName !== 'w:p') host = host.parentNode; if (host && body) host.after(...body.childNodes); }
    for (const p of tags(x, 'pic:pic')) if (!tags(p, 'a:xfrm').length) { // pictures that don't give their size: use the frame's
      let sp = tags(p, 'pic:spPr')[0], box = p.parentNode; if (!sp) p.append(sp = x.createElementNS(p.namespaceURI, 'pic:spPr'));
      while (box && !/^wp:(inline|anchor)$/.test(box.nodeName)) box = box.parentNode;
      const big = box && tags(box, 'wp:extent')[0], A = 'http://schemas.openxmlformats.org/drawingml/2006/main', fr = x.createElementNS(A, 'a:xfrm'), off = x.createElementNS(A, 'a:off'), ext = x.createElementNS(A, 'a:ext');
      off.setAttribute('x', 0); off.setAttribute('y', 0); ext.setAttribute('cx', big?.getAttribute('cx') || 0); ext.setAttribute('cy', big?.getAttribute('cy') || 0); fr.append(off, ext); sp.prepend(fr);
    }
    if (f === main) {
      const body = tags(x, 'w:body')[0], end = [...body.children].findLast(c => c.nodeName === 'w:sectPr');
      const style = p => tags(p, 'w:pStyle')[0]?.getAttribute('w:val') || '', near = (p, side) => {
        let pr = [...p.children].find(c => c.nodeName === 'w:pPr'); if (!pr) p.prepend(pr = x.createElementNS(W, 'w:pPr'));
        let sp = [...pr.children].find(c => c.nodeName === 'w:spacing'); if (!sp) pr.append(sp = x.createElementNS(W, 'w:spacing')); sp.setAttributeNS(W, `w:${side}`, '0');
      };
      for (const p of tags(x, 'w:p')) { const n = p.nextElementSibling; if (n?.nodeName !== 'w:p') continue; const s = style(p); if (s === style(n) && (tight.has(s) || tags(p, 'w:contextualSpacing').length && tags(n, 'w:contextualSpacing').length)) { near(p, 'after'); near(n, 'before'); } }
      // After every section come two spare pages, so later pages can borrow the right header. \ue005 marks them; \ue006 marks lines to drop.
      const line = (...bits) => { const p = x.createElementNS(W, 'w:p'); for (const b of bits) { const r = x.createElementNS(W, 'w:r'); if (b === 'break') { const e = x.createElementNS(W, 'w:br'); e.setAttributeNS(W, 'w:type', 'page'); r.append(e); } else { const e = x.createElementNS(W, 'w:t'); e.textContent = b; r.append(e); } p.append(r); } return p; };
      const all = tags(x, 'w:sectPr').filter(s => !/Change$/.test(s.parentNode.nodeName)), kind = s => tags(s, 'w:type')[0]?.getAttribute('w:val') || 'nextPage'; let fresh = true;
      for (const [i, s] of all.entries()) {
        if (fresh) { const n = tags(s, 'w:pgNumType')[0]?.getAttribute('w:start'); const first = tags(s, 'w:titlePg').some(t => !/^(0|false)$/.test(t.getAttribute('w:val'))), has = k => tags(s, `w:${k}Reference`).some(r => r.getAttribute('w:type') === 'first'); starts.push({ n: n ? +n : null, header: first && !has('header'), footer: first && !has('footer') }); fresh = false; }
        const p = s.parentNode.parentNode; if (s.parentNode.nodeName !== 'w:pPr' || !all[i + 1] || /continuous|nextColumn/.test(kind(all[i + 1]))) continue;
        fresh = true; const last = line('\ue005', 'break', '\ue006'), pr = x.createElementNS(W, 'w:pPr'); pr.append(s); last.prepend(pr); p.after(line('\ue006', 'break'), line('\ue005', 'break'), last);
        if (!p.textContent.trim() && !tags(p, 'w:drawing').length && !tags(p, 'w:pict').length) p.remove();
      }
      for (const p of [line('\ue006', 'break'), line('\ue005', 'break'), line('\ue005')]) body.insertBefore(p, end || null);
      // the words in shapes wait on the last spare page until they are laid out
      for (const s of shapes) for (const [i, b] of s.boxes.entries()) { const p = x.createElementNS(W, 'w:p'), r = x.createElementNS(W, 'w:r'), t = x.createElementNS(W, 'w:t'); t.textContent = `\ue004${s.id}-${i}`; r.append(t); p.append(r); for (const n of [p, ...b]) body.insertBefore(n, end || null); }
    } else if (/header|footer/.test(f)) {
      const mark = code => /\bNUMPAGES\b/i.test(code) ? '\ue002' : /\bPAGE\b/i.test(code) ? '\ue001' : '';
      for (const s of tags(x, 'w:fldSimple')) { const k = mark(s.getAttribute('w:instr') || ''), t = tags(s, 'w:t')[0]; if (k && t) { t.textContent = k; s.replaceWith(...s.childNodes); } }
      let code = '', stage = 0, done = false, holder = null;
      for (const r of tags(x, 'w:r')) for (const c of [...r.children]) {
        if (c.nodeName === 'w:fldChar') { const k = c.getAttribute('w:fldCharType'); if (k === 'begin') { code = ''; stage = 1; done = false; } else if (k === 'separate') stage = 2; else { if (stage && !done && mark(code)) { const t = x.createElementNS(W, 'w:t'); t.textContent = mark(code); c.replaceWith(t); done = true; continue; } stage = 0; } if (mark(code) || k === 'begin') holder = c; }
        else if (c.nodeName === 'w:instrText' && stage === 1) code += c.textContent;
        else if (c.nodeName === 'w:t' && stage === 2 && mark(code)) { c.textContent = done ? '' : mark(code); done = true; }
      }
      if (/\ue001|\ue002/.test(x.documentElement.textContent)) for (const c of [...tags(x, 'w:fldChar'), ...tags(x, 'w:instrText')]) c.remove();
    }
    z.file(f, write(x));
  }
  if (shapes.length) {
    const at = main.replace('word/', 'word/_rels/') + '.rels', x = xmlDoc(await z.file(at).async('string'));
    for (const s of shapes) { const r = x.createElementNS(x.documentElement.namespaceURI, 'Relationship'); r.setAttribute('Id', s.id); r.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'); r.setAttribute('Target', `media/${s.id}.png`); x.documentElement.append(r); z.file(`word/media/${s.id}.png`, s.id); }
    z.file(at, write(x));
  }
  const theme = Object.keys(docs).find(f => /theme/.test(f)), office = officeParts(z), rel = await office.rels(main), pics = {};
  if (shapes.length) await Promise.all(Object.entries(rel).filter(([k, v]) => !k.startsWith('docshift') && /\.(png|jpe?g|gif|bmp)$/i.test(v.path)).map(async ([k, v]) => { pics[k] = await office.picture(v.path); }));
  return { ground, shapes, look: { theme: themeOf(theme && xmlDoc(docs[theme])), map: PLAIN_MAP, rel: id => pics[id] || null, holders: () => [], lost() {}, xml: office.xml, diagram() {} }, data: await z.generateAsync({ type: 'arraybuffer' }), fonts, starts };
}

/* Turns list numbers, which CSS counters draw, into real text. */
function listMarks(root, w) {
  const count = {}, at = (s, fn) => { for (const m of (s || '').matchAll(/([\w-]+)\s+(-?\d+)/g)) if (m[1] !== 'none') fn(m[1], +m[2]); };
  at(w.getComputedStyle(root).counterReset, (k, n) => { count[k] = n; });
  const roman = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, t]) => { while (n >= v) { s += t; n -= v; } return s; }, '');
  const letters = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + (n - 1) % 26) + s; return s; };
  const as = (n, how) => ({ 'lower-roman': () => roman(n), 'upper-roman': () => roman(n).toUpperCase(), 'lower-alpha': () => letters(n), 'lower-latin': () => letters(n), 'upper-alpha': () => letters(n).toUpperCase(), 'upper-latin': () => letters(n).toUpperCase(), 'decimal-leading-zero': () => String(n).padStart(2, '0'), none: () => '' })[how]?.() ?? String(n);
  const todo = [];
  for (const p of root.querySelectorAll('p[class*="-num-"]')) {
    const own = w.getComputedStyle(p), b = w.getComputedStyle(p, '::before');
    at(own.counterSet, (k, n) => { count[k] = n; }); at(own.counterReset, (k, n) => { count[k] = n; });
    if (b.content === 'none' || b.content === 'normal') continue;
    at(b.counterIncrement, (k, n) => { count[k] = (count[k] || 0) + n; });
    let text = ''; for (const m of b.content.matchAll(/"((?:[^"\\]|\\.)*)"|counter\(([\w-]+)(?:,\s*([\w-]+))?\)/g)) text += m[2] ? as(count[m[2]] || 0, m[3] || 'decimal') : m[1].replace(/\\([0-9a-f]{1,6}) ?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1');
    todo.push({ p, text, font: b.fontFamily, size: b.fontSize, weight: b.fontWeight, style: b.fontStyle, colour: b.color, hang: -parseFloat(own.textIndent) });
  }
  for (const t of todo) {
    t.p.classList.add('marked'); t.p.style.listStyle = 'none'; t.p.style.display = 'block';
    const plain = plainSymbols(t.text.replace(/[\t\s]+$/, ''), t.font), sym = plain !== t.text.trimEnd() && /[^\x20-\x7e]/.test(plain);
    const m = el('span', { class: 'mark' }, plain || ' ');
    Object.assign(m.style, { display: 'inline-block', textIndent: '0', minWidth: t.hang > 1 ? `${t.hang}px` : '', paddingRight: t.hang > 1 ? '' : '0.5em', whiteSpace: 'pre', fontFamily: sym ? 'Arial, "Docshift Symbols"' : t.font, fontSize: t.size, fontWeight: t.weight, fontStyle: t.style, color: t.colour });
    t.p.prepend(m);
  }
}

/* Swaps the stand-in pictures for the shapes themselves, with their words. */
async function putShapes(d, { shapes, look }) {
  if (!shapes.length) return;
  const words = {}; let now = null;
  for (const n of [...[...d.querySelectorAll('section.docx')].at(-1).querySelectorAll(':scope>article>*')]) { const m = /^\ue004(\S+)$/.exec(n.textContent.trim()); if (m) { words[m[1]] = now = []; n.remove(); } else if (now) now.push(n); }
  for (const s of shapes) {
    const src = btoa(s.id), img = [...d.images].find(i => i.src.endsWith(src)); if (!img) continue;
    const W = img.offsetWidth || parseFloat(img.style.width), H = img.offsetHeight || parseFloat(img.style.height), host = d.createElement('div'); let n = 0;
    host.style.cssText = `position:relative;display:inline-block;width:${img.style.width};height:${img.style.height};text-indent:0;text-align:left`; img.replaceWith(host);
    await drawing(s.shape, host, { ...look, words: k => { const own = kid(k, 'txbx', 'txbxContent'); return own ? words[`${s.id}-${n++}`] : null; } }, b => ({ ...b, x: 0, y: 0, w: W || b.w, h: H || b.h }));
  }
}

async function wordToPdf(file, step = () => {}) {
  await need('preview', 'pdflib', 'office');
  const ready = await readyWord(file), view = await layoutFrame(ready.fonts), { d, w } = view;
  try {
    d.body.style.width = '20000px';
    try { await docx_preview().renderAsync(ready.data, d.body, d.head, { inWrapper: false, useBase64URL: true, ignoreFonts: true, ignoreLastRenderedPageBreak: true, experimental: true }); }
    catch (e) { console.error(e); throw new Problem(`${file.name} is damaged, locked or isn't really a Word file.`); }
    // Word's line spacing multiplies the font's own height, not its size
    const fix = s => s.replace(/line-height:\s*([\d.]+)(?=\s*[;}"]|$)/g, 'line-height:calc($1 * var(--high, 1.17))').replace(/line-height:\s*calc\(100% \+ ([\d.]+(?:pt|px))\)/g, 'line-height:max(1em * var(--high, 1.17), $1)');
    for (const s of d.querySelectorAll('style')) if (/line-height/.test(s.textContent)) s.textContent = fix(s.textContent);
    d.head.append(el('style', {}, 'section.docx{display:block!important;margin:0!important;box-shadow:none!important;position:relative!important;overflow:visible!important}.marked::before{content:none!important}.docx p{orphans:2;widows:2}.docx article{margin:0!important}'));
    for (const r of d.querySelectorAll('tr')) r.style.textAlign = ''; // a row's alignment places the table, not its words
    listMarks(d.body, w);
    await putShapes(d, ready);
    const it = d.createTreeWalker(d.body, 4), marks = []; while (it.nextNode()) if (/[\ue003\ue005\ue006]/.test(it.currentNode.data)) marks.push(it.currentNode);
    for (const t of marks) {
      if (t.data.includes('\ue006')) { t.parentElement.closest('p')?.remove(); continue; }
      if (t.data.includes('\ue005')) { t.parentElement.closest('section').spare = true; t.data = ''; continue; }
      t.data = t.data.replaceAll('\ue003', ''); let e = t.parentElement.closest('tr'); while (e?.parentElement.closest('tr')) e = e.parentElement.closest('tr');
      if (e) { if (!e.rowIndex) e = e.closest('table'); } else { // the start of a paragraph moves whole; the middle of one is cut there
        const p = t.parentElement.closest('p'), r = d.createRange(); r.setStart(p, 0); r.setEndBefore(t);
        if (r.toString().trim()) { e = d.createElement('i'); e.className = 'cut'; t.before(e); } else e = p;
      }
      e.classList.add('page-ends');
    }
    const paras = [...d.querySelectorAll('.docx p')].map(p => { const cs = w.getComputedStyle(p); let f = cs.fontFamily, big = 0;
      for (const s of p.querySelectorAll('span')) if (!s.classList.contains('mark') && !s.firstElementChild && s.textContent.trim()) { const c = w.getComputedStyle(s), n = parseFloat(c.fontSize); if (n > big && !/super|sub/.test(c.verticalAlign)) { big = n; f = c.fontFamily; } }
      return [p, big && `${big}px`, LINE[familyOf(f.split(',')[0])], parseFloat(cs.marginTop), rgba(cs.backgroundColor) || parseFloat(cs.borderTopWidth) || parseFloat(cs.borderBottomWidth), parseFloat(cs.paddingTop)]; });
    for (const [p, big, high, gap, boxed, pad] of paras) {
      p.style.setProperty('--high', high); if (big) p.style.fontSize = big; // lines are as high as the words in them
      const least = /^calc\(100% \+ ([\d.]+p[tx])\)$/.exec(p.style.lineHeight); if (least) p.style.lineHeight = `max(1em * var(--high), ${least[1]})`;
      if (p.style.lineHeight && /^[\d.]+$/.test(p.style.lineHeight)) p.style.lineHeight = `calc(${p.style.lineHeight} * ${high})`;
      if (gap > 0 && !boxed) { p.style.marginTop = '0'; p.style.paddingTop = `${gap + pad}px`; } // Word adds the space after one paragraph to the space before the next
    }
    await Promise.all([...d.images].map(i => i.decode().catch(() => {})));
    if (d.querySelector('.docx-tab-stop')) await new Promise(r => setTimeout(r, 650)); // the preview sets tab stops half a second later

    for (const t of d.querySelectorAll('article>table')) { const over = t.offsetWidth - t.parentElement.clientWidth; if (over > 1 && t.style.marginLeft === 'auto') t.style.marginLeft = `${-over / 2}px`; }
    const pages = []; let group = [], start = 0; // group: which section each page belongs to
    for (const [i, s] of [...d.querySelectorAll('section.docx')].entries()) {
      s.turnOf = i % 2; if (s.spare) { group.push(s); if (group.length === 2) { for (const p of pages.slice(start)) p.spares = group; group = []; start = pages.length; } } else { s.starts = pages.length === start; pages.push(s); }
    }
    const paper = await Paper.start(stem(file.name)), GAP = 900, jobs = [];
    for (const s of pages) {
      const cs = w.getComputedStyle(s), top = s.getBoundingClientRect(), W = parseFloat(cs.width) - (cs.boxSizing === 'border-box' ? parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) : 0), H = parseFloat(cs.minHeight) || 1056;
      const head = s.querySelector(':scope>header'), foot = s.querySelector(':scope>footer'), body = [...s.children].filter(c => c !== head && c !== foot); if (!body.length) continue;
      const full = top.width, from = Math.max(parseFloat(cs.paddingTop), body[0].getBoundingClientRect().top - top.top);
      const away = foot ? parseFloat(cs.paddingBottom) + parseFloat(w.getComputedStyle(foot).marginBottom) : 0, low = foot ? Math.max(parseFloat(cs.paddingBottom), away + foot.offsetHeight) : parseFloat(cs.paddingBottom);
      const high = Math.max(80, H - from - low), flow = el('div'), inner = el('div');
      body[0].before(flow); flow.append(inner); inner.append(...body); s.style.minHeight = '0';
      flow.style.cssText = `width:${W}px;height:${high}px;column-width:${W}px;column-count:auto;column-gap:${GAP}px;column-fill:auto`;
      jobs.push({ s, head, foot, flow, inner, W, H, full, from, away, high });
    }
    const STEP = j => j.W + GAP, count = j => { const l = j.flow.getBoundingClientRect().left; let n = 0, deep = 0; for (const e of [j.inner, ...j.inner.children].flatMap(c => [c, ...c.querySelectorAll('p,table,tr,img,svg,li')])) if (e.localName !== 'p' || e.textContent.trim()) for (const r of e.getClientRects()) { if (!r.width && !r.height) continue; const k = Math.floor((r.left - l + GAP / 2) / STEP(j)); if (k > n) { n = k; deep = 0; } if (k === n) deep = Math.max(deep, r.bottom - j.flow.getBoundingClientRect().top); } return [n + 1, deep]; };
    const placeOf = e => { const r = d.createRange(); r.setStartAfter(e); r.setEndAfter(e.nextSibling || e); return r.getClientRects()[0]; };
    let n = 0, number = 1, section = 0;
    for (const [i, j] of jobs.entries()) {
      // End pages where Word did, unless ours has run well past that point already.
      const y0 = j.flow.getBoundingClientRect().top;
      for (const e of [...j.inner.querySelectorAll('.page-ends')].slice(0, 600)) { const r = e.classList.contains('cut') ? placeOf(e) : e.getClientRects()[0]; if (r && r.top - y0 > j.high * 0.62) { e.style.breakBefore = 'column'; if (e.className.includes('cut')) e.style.display = 'block'; } }
      let [need_, deep] = count(j);
      // A page or two that barely spills over is closed up instead of adding a page.
      if (need_ > 1 && need_ < 4 && deep < j.high * 0.12) { const was = need_; for (const zoom of [0.985, 0.97, 0.955, 0.94]) { j.inner.style.zoom = zoom; need_ = count(j)[0]; if (need_ < was) break; } if (need_ === was) j.inner.style.zoom = ''; }
      if (j.s.starts) { j.about = ready.starts[section++]; number = j.about?.n ?? number; }
      j.pages = need_; j.first = n; j.number = number; n += need_; number += need_; await step(i / 2, jobs.length);
    }
    for (const [i, j] of jobs.entries()) {
      const sheets = Array.from({ length: j.pages }, () => { const s = paper.sheet(j.full, j.H); if (ready.ground) s.rect(0, 0, s.w, s.h, ready.ground); return s; });
      const bits = (which, k) => { // header or footer for page k of this run
        const lend = (k || !j.s.starts) && j.s.spares?.find(s => s.turnOf === (j.first + k) % 2) || j.s;
        return (lend.querySelector(`:scope>${which}`) || j[which === 'header' ? 'head' : 'foot']);
      };
      for (let k = 0; k < j.pages; k++) for (const which of ['header', 'footer']) {
        if (!k && j.about?.[which]) continue; // a first page with nothing at its top or bottom
        const e = bits(which, k); if (!e) continue;
        const marks = []; const it = d.createTreeWalker(e, 4); while (it.nextNode()) if (/[\ue001\ue002]/.test(it.currentNode.data)) marks.push([it.currentNode, it.currentNode.data]);
        for (const [t, s] of marks) t.data = s.replaceAll('\ue001', j.number + k).replaceAll('\ue002', n);
        const host = e.closest('section').getBoundingClientRect(), r = e.getBoundingClientRect(), up = which === 'header' ? -host.top : j.H - j.away - r.height - r.top;
        tracePage(e, w, () => ({ sheet: sheets[k], dx: -host.left, dy: up }));
        for (const [t, s] of marks) t.data = s;
      }
      const f = j.flow.getBoundingClientRect(), side = f.left - j.s.getBoundingClientRect().left;
      tracePage(j.inner, w, r => { const k = Math.max(0, Math.min(j.pages - 1, Math.floor((r.left - f.left + GAP / 2) / STEP(j)))); return { sheet: sheets[k], dx: side - f.left - k * STEP(j), dy: j.from - f.top }; });
      await step(jobs.length / 2 + (i + 1) / 2, jobs.length);
    }
    return make(`${stem(file.name)}.pdf`, await paper.finish(), paper.pictured ? 'Words in some scripts were added as pictures, so they can’t be selected' : '');
  } finally { view.close(); }
}
