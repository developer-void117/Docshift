'use strict';
/* Writes PDFs whose pages look like what the browser laid out.
   Paper holds the PDF being made, Sheet is one page (measured in CSS pixels from the top left),
   and tracePage() copies laid-out page elements onto sheets. */

/* ---------- fonts ---------- */
const FAMILY = [ // which built-in font stands in for a named one; widths match for the Office fonts
  [/arial narrow|liberation sans narrow/i, 'narrow'], [/courier|mono|monl|cmtt|consol|menlo|lucida console|typewriter/i, 'mono'],
  [/calibri|carlito|aptos|candara|corbel/i, 'carlito'], [/cambria|caladea/i, 'caladea'],
  [/sans|arial|helvet|segoe|verdana|tahoma|trebuchet|gothic|grotesk|univers|frutiger|roboto|inter|ubuntu|lato/i, 'sans'],
  [/times|roman|serif|garamond|georgia|palatino|book|minion|century|baskerville|bodoni|didot|caslon|cmr|cmmi|cmsy|cmb|cmti|nimbus|charter|utopia|constantia|song|ming/i, 'serif'],
];
const familyOf = name => FAMILY.find(([r]) => r.test(name))?.[1] || 'sans';
const LINE = { sans: 1.149, serif: 1.149, mono: 1.133, narrow: 1.147, carlito: 1.2207, caladea: 1.172, symbols: 1.164 };
const unpack = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

class Face {
  constructor(data, key) {
    this.key = key; this.data = data; const v = this.v = new DataView(data.buffer); this.t = {};
    for (let i = 0, n = v.getUint16(4); i < n; i++) { const p = 12 + i * 16; this.t[String.fromCharCode(...data.subarray(p, p + 4))] = [v.getUint32(p + 8), v.getUint32(p + 12)]; }
    const at = k => this.t[k][0];
    this.em = v.getUint16(at('head') + 18); this.long = v.getInt16(at('head') + 50); this.box = [36, 38, 40, 42].map(o => v.getInt16(at('head') + o));
    this.asc = v.getInt16(at('hhea') + 4); this.desc = v.getInt16(at('hhea') + 6); this.metrics = v.getUint16(at('hhea') + 34); this.count = v.getUint16(at('maxp') + 4);
    this.map = new Map();
    const c = at('cmap'); let best = 0, kind = 0;
    for (let i = 0, n = v.getUint16(c + 2); i < n; i++) { const o = c + v.getUint32(c + 8 + i * 8), f = v.getUint16(o); if ((f === 4 || f === 12) && f > kind) { best = o; kind = f; } }
    if (kind === 12) for (let i = 0, n = v.getUint32(best + 12); i < n; i++) { const p = best + 16 + i * 12, a = v.getUint32(p), z = v.getUint32(p + 4), g = v.getUint32(p + 8); for (let x = a; x <= z; x++) this.map.set(x, g + x - a); }
    else {
      const n = v.getUint16(best + 6) / 2, end = best + 14, start = end + n * 2 + 2, delta = start + n * 2, range = delta + n * 2;
      for (let i = 0; i < n; i++) for (let x = v.getUint16(start + i * 2), z = v.getUint16(end + i * 2); x <= z && x < 0xffff; x++) {
        const r = v.getUint16(range + i * 2); let g = r ? v.getUint16(range + i * 2 + r + (x - v.getUint16(start + i * 2)) * 2) : x;
        if (g || !r) g = (g + v.getUint16(delta + i * 2)) & 0xffff; if (g) this.map.set(x, g);
      }
    }
  }
  wide(g) { return this.v.getUint16(this.t.hmtx[0] + Math.min(g, this.metrics - 1) * 4) / this.em; }
  glyphAt(g) { const l = this.t.loca[0], o = i => this.long ? this.v.getUint32(l + i * 4) : this.v.getUint16(l + i * 2) * 2; return [this.t.glyf[0] + o(g), o(g + 1) - o(g)]; }
  /* The same font with only the letters used, keeping their numbers. */
  subset(used) {
    const all = new Set([0, ...used]), v = this.v;
    for (const g of all) { const [p, n] = this.glyphAt(g); if (n && v.getInt16(p) < 0) for (let q = p + 10, more = true; more;) { const f = v.getUint16(q); all.add(v.getUint16(q + 2)); q += 4 + (f & 1 ? 4 : 2) + (f & 8 ? 2 : f & 64 ? 4 : f & 128 ? 8 : 0); more = !!(f & 32); } }
    const last = Math.max(...all) + 1, loca = new DataView(new ArrayBuffer((last + 1) * 4)), parts = []; let size_ = 0;
    for (let g = 0; g < last; g++) { loca.setUint32(g * 4, size_); if (!all.has(g)) continue; const [p, n] = this.glyphAt(g); if (n) { parts.push([size_, this.data.subarray(p, p + n)]); size_ += n + 3 & ~3; } }
    loca.setUint32(last * 4, size_);
    const glyf = new Uint8Array(size_); for (const [o, d] of parts) glyf.set(d, o);
    const copy = k => this.data.slice(this.t[k][0], this.t[k][0] + this.t[k][1]);
    const head = copy('head'); new DataView(head.buffer).setInt16(50, 1);
    const maxp = copy('maxp'); new DataView(maxp.buffer).setUint16(4, last);
    const hhea = copy('hhea'), m = Math.min(this.metrics, last); new DataView(hhea.buffer).setUint16(34, m);
    const hmtx = this.data.slice(this.t.hmtx[0], this.t.hmtx[0] + m * 4 + (last - m) * 2);
    const tables = { glyf, head, hhea, hmtx, loca: new Uint8Array(loca.buffer), maxp }, names = Object.keys(tables);
    let at = 12 + names.length * 16; const out = new Uint8Array(names.reduce((n, k) => n + (tables[k].length + 3 & ~3), at)), o = new DataView(out.buffer);
    o.setUint32(0, 0x10000); o.setUint16(4, names.length); o.setUint16(6, 64); o.setUint16(8, 2); o.setUint16(10, names.length * 16 - 64);
    names.forEach((k, i) => { const p = 12 + i * 16; for (let j = 0; j < 4; j++) out[p + j] = k.charCodeAt(j); o.setUint32(p + 8, at); o.setUint32(p + 12, tables[k].length); out.set(tables[k], at); at += tables[k].length + 3 & ~3; });
    return out;
  }
}
const faces = {};
const face = (family, bold, italic) => { const n = family === 'symbols' ? 0 : (bold ? 1 : 0) + (italic ? 2 : 0), k = family + n; return faces[k] ||= new Face(unpack(OFFICE_FONTS[family][n]), k); };

/* Letters from Word's picture fonts, as ordinary symbols. */
const WINGDINGS = { 0x28: '☎', 0x2a: '✉', 0x3a: '▣', 0x4a: '☺', 0x4c: '☹', 0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '□', 0x70: '◻', 0x71: '❑', 0x72: '❒', 0x73: '⬧', 0x74: '⧫', 0x75: '◆', 0x76: '❖', 0x77: '⬥', 0x9f: '•', 0xa1: '○', 0xa4: '◉', 0xa7: '▪', 0xa8: '◻', 0xb2: '✧', 0xd8: '➢', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓', 0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑' };
const SYMBOLS = { 0xb7: '•', 0xae: '→', 0xac: '←', 0xde: '⇒', 0xb0: '°', 0xb1: '±', 0xb3: '≥', 0xa3: '≤', 0xb9: '≠', 0xbb: '≈', 0xa5: '∞', 0xb4: '×', 0xb8: '÷', 0xd6: '√', 0xe5: '∑', 0xa7: '♣', 0xa8: '♦', 0xa9: '♥', 0xaa: '♠', 0xce: '∈', 0xc7: '∩', 0xc8: '∪', 0x61: 'α', 0x62: 'β', 0x63: 'χ', 0x64: 'δ', 0x65: 'ε', 0x66: 'φ', 0x67: 'γ', 0x68: 'η', 0x6b: 'κ', 0x6c: 'λ', 0x6d: 'μ', 0x6e: 'ν', 0x70: 'π', 0x71: 'θ', 0x72: 'ρ', 0x73: 'σ', 0x74: 'τ', 0x77: 'ω', 0x78: 'ξ', 0x79: 'ψ', 0x7a: 'ζ', 0x44: 'Δ', 0x53: 'Σ', 0x57: 'Ω', 0x46: 'Φ', 0x47: 'Γ', 0x4c: 'Λ', 0x50: 'Π', 0x51: 'Θ' };
const plainSymbols = (s, font = '') => {
  const wing = /wingding|webding|monotype sorts/i.test(font), sym = /^['"]?symbol/i.test(font);
  if (wing || sym) return [...s].map(c => { const p = c.codePointAt(0), k = p >= 0xf000 && p < 0xf100 ? p - 0xf000 : p; return k <= 0x20 ? c : (wing ? WINGDINGS : SYMBOLS)[k] || (p >= 0xf000 ? wing ? '▪' : String.fromCharCode(k) : c); }).join('');
  return s.replace(/[\uf020-\uf0ff]/g, c => SYMBOLS[c.charCodeAt(0) - 0xf000] || WINGDINGS[c.charCodeAt(0) - 0xf000] || '•');
};

/* ---------- the PDF ---------- */
const N3 = v => Number.isFinite(v) ? +v.toFixed(3) : 0;
const paint3 = c => `${N3(c[0] / 255)} ${N3(c[1] / 255)} ${N3(c[2] / 255)}`;
class Paper {
  static async start(title) {
    await need('pdflib', 'office');
    const p = new Paper(); p.doc = await PDFLib.PDFDocument.create(); p.doc.setTitle(title); p.used = new Map(); p.pics = new Map(); p.pictured = 0; p.sheets = []; return p;
  }
  sheet(w, h) { const s = new Sheet(this, w, h); this.sheets.push(s); return s; }
  font(f) { let u = this.used.get(f.key); if (!u) this.used.set(f.key, u = { face: f, name: `F${this.used.size}`, glyphs: new Map(), ref: this.doc.context.nextRef() }); return u; }
  /* Any picture the browser can show, once each. */
  async picture(src) {
    if (!this.pics.has(src)) this.pics.set(src, (async () => {
      try {
        const data = typeof src === 'string' ? await bytes(await (await fetch(src)).blob()) : src;
        if (data[0] === 0xff && data[1] === 0xd8) try { return await this.doc.embedJpg(data); } catch { /* redrawn below */ }
        const i = await loadImage(URL.createObjectURL(new Blob([data], { type: data[0] === 60 ? 'image/svg+xml' : '' })));
        const k = Math.min(1, 2600 / Math.max(i.width, i.height)), c = el('canvas', { width: Math.max(1, Math.round(i.width * k)), height: Math.max(1, Math.round(i.height * k)) });
        c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
        const small = await compact(c); return small.kind === 'png' ? await this.doc.embedPng(await bytes(small.blob)) : await this.doc.embedJpg(await bytes(small.blob));
      } catch { return null; }
    })());
    return this.pics.get(src);
  }
  async finish() {
    const c = this.doc.context;
    for (const s of this.sheets) await s.finish();
    for (const { face: f, glyphs, ref } of this.used.values()) {
      const k = 1000 / f.em, name = `DOCSFT+${f.key}`, ids = [...glyphs.keys()].sort((a, b) => a - b), file = c.register(c.flateStream(f.subset(ids)));
      const hex = (n, w = 4) => n.toString(16).padStart(w, '0');
      const utf = s => [...Array(s.length).keys()].map(i => hex(s.charCodeAt(i))).join('');
      const maps = []; for (let i = 0; i < ids.length; i += 100) { const g = ids.slice(i, i + 100); maps.push(`${g.length} beginbfchar\n${g.map(x => `<${hex(x)}> <${utf(glyphs.get(x))}>`).join('\n')}\nendbfchar`); }
      const uni = c.register(c.flateStream(`/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${maps.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`));
      const about = c.register(c.obj({ Type: 'FontDescriptor', FontName: name, Flags: 4, FontBBox: f.box.map(x => Math.round(x * k)), ItalicAngle: 0, Ascent: Math.round(f.asc * k), Descent: Math.round(f.desc * k), CapHeight: 700, StemV: 80, FontFile2: file }));
      const kid = c.register(c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: name, CIDSystemInfo: { Registry: PDFLib.PDFString.of('Adobe'), Ordering: PDFLib.PDFString.of('Identity'), Supplement: 0 }, FontDescriptor: about, DW: 0, W: ids.flatMap(g => [g, [Math.round(f.wide(g) * 1000)]]), CIDToGIDMap: 'Identity' }));
      c.assign(ref, c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: name, Encoding: 'Identity-H', DescendantFonts: [kid], ToUnicode: uni }));
    }
    return this.doc.save();
  }
}

class Sheet {
  constructor(paper, w, h) { Object.assign(this, { paper, w, h, ops: [], fonts: new Set(), images: new Map(), clear: new Map(), links: [], waits: [] }); }
  put(s) { this.ops.push(s); }
  save() { this.put('q'); } restore() { this.put('Q'); }
  matrix(...m) { this.put(m.map(N3).join(' ') + ' cm'); }
  /* turn and mirror about the middle of a box */
  turn(x, y, w, h, deg, flipH, flipV) { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), cx = x + w / 2, cy = y + h / 2; this.put(`1 0 0 1 ${N3(cx)} ${N3(cy)} cm ${[c, s, -s, c].map(v => v.toFixed(6)).join(' ')} 0 0 cm ${flipH ? -1 : 1} 0 0 ${flipV ? -1 : 1} ${N3(flipH ? cx : -cx)} ${N3(flipV ? cy : -cy)} cm`); }
  alpha(a) { if (a >= 1) return ''; const k = `A${Math.round(a * 100)}`; this.clear.set(k, a); return `/${k} gs `; }
  /* path: PDF path commands in this sheet's pixels */
  path(d, { fill, line, width = 1, dash, clip } = {}) {
    if (!d) return;
    if (clip) { this.put(`${d} W n`); return; }
    const a = (fill || line)?.[3] ?? 1;
    this.put(`q ${this.alpha(a)}${fill ? paint3(fill) + ' rg ' : ''}${line ? `${paint3(line)} RG ${N3(width)} w ${dash ? `[${dash.map(N3).join(' ')}] 0 d ` : ''}` : ''}${d} ${fill && line ? 'B' : fill ? 'f' : line ? 'S' : 'n'} Q`);
  }
  rect(x, y, w, h, fill) { this.path(`${N3(x)} ${N3(y)} ${N3(w)} ${N3(h)} re`, { fill }); }
  line(x0, y0, x1, y1, line, width, dash) { this.path(`${N3(x0)} ${N3(y0)} m ${N3(x1)} ${N3(y1)} l`, { line, width, dash }); }
  link(x, y, w, h, url) { this.links.push([x * 0.75, (this.h - y - h) * 0.75, (x + w) * 0.75, (this.h - y) * 0.75, url]); }
  image(src, x, y, w, h, crop) { // crop: share cut off the left, top, right and bottom
    const i = this.ops.push('') - 1;
    this.waits.push(this.paper.picture(src).then(p => {
      if (!p) return;
      const name = `I${p.ref.objectNumber}`; this.images.set(name, p.ref);
      let [l, t, r, b] = crop || [0, 0, 0, 0]; const W = w / Math.max(0.01, 1 - l - r), H = h / Math.max(0.01, 1 - t - b);
      this.ops[i] = `q ${crop ? `${N3(x)} ${N3(y)} ${N3(w)} ${N3(h)} re W n ` : ''}${N3(W)} 0 0 ${N3(-H)} ${N3(x - l * W)} ${N3(y - t * H + H)} cm /${name} Do Q`;
    }));
  }
  tiles(src, w, h) { // repeats a small picture over an area
    const i = this.ops.push('') - 1;
    this.waits.push(this.paper.picture(src).then(p => {
      if (!p) return; const name = `I${p.ref.objectNumber}`, out = []; this.images.set(name, p.ref);
      const k = Math.max(1, Math.sqrt(w * h / (p.width * p.height * 1500))), W = p.width * k, H = p.height * k;
      for (let y = 0; y < h; y += H) for (let x = 0; x < w; x += W) out.push(`q ${N3(W)} 0 0 ${N3(-H)} ${N3(x)} ${N3(y + H)} cm /${name} Do Q`);
      this.ops[i] = out.join('\n');
    }));
  }
  /* Draws text with its baseline at y. fit: the width the browser gave it. */
  text(s, x, y, size_, f, colour, { fit, tail = '', gap = 0, css } = {}) {
    const sym = face('symbols'), runs = [];
    for (const ch of s) {
      const p = ch.codePointAt(0); if (p === 0xad || p === 0x200b || p === 0xfeff) continue;
      const use = f.map.has(p) ? f : sym.map.has(p) ? sym : null, g = use ? use.map.get(p) : 0, last = runs.at(-1);
      if (last && last.f === use) { last.g.push([g, ch]); last.s += ch; } else runs.push({ f: use, g: [[g, ch]], s: ch });
    }
    if (!runs.length) return 0;
    if (runs.some(r => !r.f)) { this.drawn(s, x, y, size_, colour, fit, css); return fit || 0; } // a script the fonts don't have
    let total = 0; for (const r of runs) { r.w = r.g.reduce((n, [g]) => n + r.f.wide(g), 0) * size_ + gap * r.g.length; total += r.w; }
    const k = fit && total && Math.abs(fit - total) > 0.3 ? Math.min(3, Math.max(0.3, fit / total)) : 1;
    if (tail && f.map.has(32)) runs.at(-1).f === f && runs.at(-1).g.push([f.map.get(32), ' ']);
    this.put(`BT ${this.alpha(colour[3] ?? 1)}${paint3(colour)} rg${gap ? ` ${N3(gap)} Tc` : ''}`);
    for (const r of runs) {
      const u = this.paper.font(r.f); this.fonts.add(u);
      this.put(`/${u.name} ${N3(size_)} Tf ${N3(k)} 0 0 -1 ${N3(x)} ${N3(y)} Tm <${r.g.map(([g, ch]) => { if (!u.glyphs.has(g)) u.glyphs.set(g, ch); return g.toString(16).padStart(4, '0'); }).join('')}> Tj`);
      x += r.w * k;
    }
    this.put('ET');
    return total * k;
  }
  /* Chinese, Hindi, Arabic and so on: drawn sharply as a picture by the browser, which has the fonts. */
  drawn(s, x, y, size_, colour, fit, css) {
    this.paper.pictured++;
    const key = `${s}|${css}|${colour}`; this.paper.words ||= new Map();
    let hit = this.paper.words.get(key);
    if (!hit) {
      const K = 4, c = document.createElement('canvas'), g = c.getContext('2d'), font = css || `${size_}px sans-serif`;
      g.font = font; const w = Math.ceil(fit || g.measureText(s).width) + 4;
      c.width = Math.min(8000, w * K); c.height = Math.ceil(size_ * 1.9 * K); g.scale(K, K); g.font = font; g.fillStyle = `rgba(${colour.slice(0, 3)},${colour[3] ?? 1})`;
      if (/[\u0590-\u08ff]/.test(s)) g.direction = 'rtl', g.textAlign = 'right', g.fillText(s, w - 2, size_ * 1.35); else g.fillText(s, 2, size_ * 1.35);
      hit = { w, url: c.toDataURL('image/png') }; this.paper.words.set(key, hit);
    }
    this.image(hit.url, x - 2, y - size_ * 1.35, hit.w, size_ * 1.9);
  }
  async finish() {
    await Promise.all(this.waits);
    const { doc } = this.paper, c = doc.context, page = doc.addPage([this.w * 0.75, this.h * 0.75]), dict = (list) => c.obj(Object.fromEntries(list));
    page.node.set(PDFLib.PDFName.of('Resources'), c.obj({ Font: dict([...this.fonts].map(u => [u.name, u.ref])), XObject: dict([...this.images]), ExtGState: dict([...this.clear].map(([k, a]) => [k, { ca: a, CA: a }])) }));
    page.node.set(PDFLib.PDFName.of('Contents'), c.register(c.flateStream(`0.75 0 0 -0.75 0 ${N3(this.h * 0.75)} cm\n${this.ops.join('\n')}`)));
    if (this.links.length) page.node.set(PDFLib.PDFName.of('Annots'), c.obj(this.links.map(([a, b, x, y, url]) => c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [a, b, x, y].map(N3), Border: [0, 0, 0], A: { S: 'URI', URI: PDFLib.PDFString.of(encodeURI(decodeURI_(url))) } })))));
    this.ops = [];
  }
}
const decodeURI_ = u => { try { return decodeURI(u); } catch { return u; } };

/* ---------- copying a laid-out page ---------- */
const rgba = s => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const c = m[1].split(/[,/ ]+/).filter(Boolean).map(Number); return c[3] === 0 ? null : c; };

/* A hidden page to lay documents out in, with the built-in fonts standing in for the named ones. */
async function layoutFrame(fontNames) {
  await need('office');
  const frame = el('iframe', { title: 'Layout', aria: { hidden: 'true' }, tabindex: -1, style: 'position:fixed;left:-30000px;top:0;width:1400px;height:1400px;border:0;visibility:visible' });
  document.body.append(frame);
  const d = frame.contentDocument, base = familyOf, jobs = [];
  if (!d.doctype) { d.open(); d.write('<!DOCTYPE html><html><head></head><body></body></html>'); d.close(); }
  d.head.append(el('style', {}, 'html,body{margin:0;background:#fff}*{font-kerning:none!important;font-variant-ligatures:none!important;text-rendering:geometricPrecision;hyphens:manual!important}'));
  for (const name of new Set([...fontNames, 'Arial', 'Times New Roman', 'Calibri', 'Docshift Symbols'])) {
    const fam = name === 'Docshift Symbols' ? 'symbols' : base(name);
    for (const n of fam === 'symbols' ? [0] : [0, 1, 2, 3]) {
      const f = new frame.contentWindow.FontFace(name, unpack(OFFICE_FONTS[fam][n]), { weight: n & 1 ? '700' : '400', style: n & 2 ? 'italic' : 'normal' });
      d.fonts.add(f); jobs.push(f.load());
    }
  }
  await Promise.all(jobs);
  return { frame, d, w: frame.contentWindow, close: () => frame.remove() };
}

/* Copies everything under `root` onto sheets. place(rect) says which sheet, and how far to move it. */
function tracePage(root, w, place) {
  const d = root.ownerDocument, range = d.createRange(), pen = d.createElement('canvas').getContext('2d'), rises = new Map(), looks = new Map();
  const rise = (font, size_) => { const k = font; if (!rises.has(k)) { pen.font = font.replace('{}', '100px'); const m = pen.measureText('x'); rises.set(k, m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)); } return rises.get(k); };
  const look = e => {
    let l = looks.get(e); if (l) return l;
    const cs = w.getComputedStyle(e), zoom = e.currentCSSZoom || 1, bold = +cs.fontWeight >= 600, italic = cs.fontStyle !== 'normal', first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    const family = first === 'Docshift Symbols' ? 'symbols' : familyOf(first), size_ = parseFloat(cs.fontSize) * zoom, css = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}{} ${cs.fontFamily}`;
    l = { cs, zoom, face: face(family, bold, italic), size: size_, css, colour: rgba(cs.color), gap: parseFloat(cs.letterSpacing) * zoom || 0, caps: cs.fontVariantCaps === 'small-caps', upper: cs.textTransform, first };
    looks.set(e, l); return l;
  };
  const words = (node, s) => {
    const l = look(node.parentElement); if (!l.colour || l.cs.visibility === 'hidden') return;
    const text = node.data, up = rise(l.css, l.size);
    const show = (str, r, tail) => {
      const at = place(r); if (!at || r.width <= 0 && !str.trim()) return;
      let t = l.upper === 'uppercase' ? str.toUpperCase() : l.upper === 'lowercase' ? str.toLowerCase() : str; t = plainSymbols(t, l.first);
      const x = r.left + at.dx, y = r.top + at.dy + r.height * up, o = { fit: r.width - l.gap * 0, tail, gap: l.gap, css: l.css.replace('{}', `${l.size}px`) };
      if (l.caps && /\p{Ll}/u.test(t)) { let p = x; for (const part of t.match(/\p{Ll}+|[^\p{Ll}]+/gu)) p += at.sheet.text(part.toUpperCase(), p, y, /\p{Ll}/u.test(part) ? l.size * 0.7 : l.size, l.face, l.colour, { gap: l.gap }); }
      else at.sheet.text(t, x, y, l.size, l.face, l.colour, o);
      const width = Math.max(0.6, l.size / 16);
      for (const c of s.under) at.sheet.line(x, y + l.size * 0.12, x + r.width + (tail ? l.size * 0.28 : 0), y + l.size * 0.12, c || l.colour, width);
      for (const c of s.strike) at.sheet.line(x, y - l.size * 0.26, x + r.width, y - l.size * 0.26, c || l.colour, width);
      if (s.link) at.sheet.link(x, r.top + at.dy, r.width, r.height, s.link);
    };
    const each = /(?:[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]|[^\s\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]+)(\s?)/g;
    for (let m; (m = each.exec(text));) {
      const word = m[0].trimEnd(), a = m.index, z = a + word.length;
      range.setStart(node, a); range.setEnd(node, z);
      const rects = [...range.getClientRects()].filter(r => r.width || r.height);
      if (!rects.length) continue;
      if (rects.length === 1 || rects.every(r => Math.abs(r.top - rects[0].top) < 1 && Math.abs(r.left - rects[0].left) < 4000 && r.left < rects[0].left + 2000)) {
        const r = rects.length === 1 ? rects[0] : { left: Math.min(...rects.map(x => x.left)), top: rects[0].top, height: rects[0].height, width: Math.max(...rects.map(x => x.right)) - Math.min(...rects.map(x => x.left)) };
        show(word, r, m[1]); continue;
      }
      let from = a, now = null; // broken over lines: follow it letter by letter
      const add = to => { if (now && to > from) show(text.slice(from, to), now, ''); };
      for (let i = a; i < z; i++) {
        range.setStart(node, i); range.setEnd(node, i + 1); const r = range.getClientRects()[0]; if (!r) continue;
        if (now && Math.abs(r.top - now.top) < 1 && r.left >= now.left && r.left - now.left < 2000) now.width = r.right - now.left; else { add(i); from = i; now = { left: r.left, top: r.top, width: r.width, height: r.height }; }
      }
      add(z);
    }
  };
  const blanks = node => { // underlined spaces, as forms use
    const l = look(node.parentElement); range.selectNodeContents(node);
    for (const r of range.getClientRects()) { const at = place(r); if (at && r.width > 2) at.sheet.line(r.left + at.dx, r.bottom + at.dy - r.height * 0.12, r.right + at.dx, r.bottom + at.dy - r.height * 0.12, l.colour || [0, 0, 0], 0.7); }
  };
  const box = (e, l) => {
    const cs = l.cs, fill = rgba(cs.backgroundColor), sides = ['Top', 'Right', 'Bottom', 'Left'].map(k => { const n = parseFloat(cs[`border${k}Width`]) * l.zoom, st = cs[`border${k}Style`]; return n && st !== 'none' && st !== 'hidden' ? { n, st, c: rgba(cs[`border${k}Color`]) } : null; });
    if (!fill && !sides.some(b => b?.c)) return;
    const cell = /^t[dh]$/.test(e.localName) && cs.borderCollapse === 'collapse', rects = [...e.getClientRects()];
    for (const [i, r] of rects.entries()) {
      const at = place(r); if (!at || !r.width || r.height < 0.5) continue;
      const x = r.left + at.dx, y = r.top + at.dy, s = at.sheet, inline = cs.display === 'inline';
      if (fill) s.rect(x, y, r.width, r.height, fill);
      sides.forEach((b, k) => {
        if (!b?.c || inline && (k === 3 && i || k === 1 && i < rects.length - 1)) return;
        const o = cell ? 0 : b.n / 2, n = b.st === 'double' ? b.n / 3 : b.n, dash = b.st === 'dashed' ? [b.n * 3, b.n * 2] : b.st === 'dotted' ? [b.n, b.n] : null;
        const draw = q => k === 0 ? s.line(x, y + q, x + r.width, y + q, b.c, n, dash) : k === 2 ? s.line(x, y + r.height - q, x + r.width, y + r.height - q, b.c, n, dash) : k === 1 ? s.line(x + r.width - q, y, x + r.width - q, y + r.height, b.c, n, dash) : s.line(x + q, y, x + q, y + r.height, b.c, n, dash);
        if (b.st === 'double') { draw(o - n); draw(o + n); } else draw(o);
      });
    }
  };
  const svgShape = (e, cs) => {
    const m = e.getScreenCTM?.(); if (!m) return;
    const P = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f], V = k => e[k]?.baseVal?.value ?? 0;
    let pts;
    if (e.localName === 'rect') { const [x, y, W, H] = ['x', 'y', 'width', 'height'].map(V); pts = [[x, y], [x + W, y], [x + W, y + H], [x, y + H]]; }
    else if (e.localName === 'line') pts = [[V('x1'), V('y1')], [V('x2'), V('y2')]];
    else if (e.localName === 'ellipse') pts = Array.from({ length: 40 }, (_, i) => [V('cx') + V('rx') * Math.cos(i * Math.PI / 20), V('cy') + V('ry') * Math.sin(i * Math.PI / 20)]);
    else if (/^poly/.test(e.localName)) pts = [...e.points].map(p => [p.x, p.y]);
    if (!pts?.length) return;
    pts = pts.map(p => P(...p)); const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), r = { left: Math.min(...xs), top: Math.min(...ys), width: 1, height: 1 }, at = place(r); if (!at) return;
    const width = parseFloat(cs.strokeWidth) || 1, line = e.getAttribute('stroke') === 'none' ? null : rgba(cs.stroke), fill = e.localName === 'line' ? null : rgba(cs.fill);
    at.sheet.path(pts.map((p, i) => `${N3(p[0] + at.dx)} ${N3(p[1] + at.dy)} ${i ? 'l' : 'm'}`).join(' ') + (e.localName === 'line' ? '' : ' h'), { fill, line, width });
  };
  const walk = (n, s) => {
    if (n.nodeType === 3) { if (n.data.trim()) words(n, s); else if (s.under.length && n.data.length > 1 && !n.data.includes('\n')) blanks(n); return; }
    if (n.nodeType !== 1 || /^(style|script|title|wbr)$/.test(n.localName)) return;
    const l = look(n), cs = l.cs;
    if (cs.display === 'none') return;
    if (n.className === 'docx-tab-stop' && (s.under.length || cs.textDecorationLine.includes('underline'))) { const r = n.getBoundingClientRect(), at = place(r); if (at && r.width > 1) at.sheet.line(r.left + at.dx, r.bottom + at.dy - 2, r.right + at.dx, r.bottom + at.dy - 2, l.colour || [0, 0, 0], 0.7, /dotted/.test(cs.textDecorationStyle) ? [1, 2.4] : null); return; }
    const deco = cs.textDecorationLine;
    if (deco !== 'none') { const c = rgba(cs.textDecorationColor); s = { ...s, under: deco.includes('underline') ? [c] : s.under, strike: deco.includes('line-through') ? [c] : s.strike }; }
    if (n.localName === 'a') { const h = n.getAttribute('href') || ''; if (/^(https?|mailto):/i.test(h)) s = { ...s, link: h }; }
    const r = n._turn || n._draw || n._clip || n.localName === 'img' ? n.getBoundingClientRect() : null, at = r && place(r);
    if (n._turn && at) { at.sheet.save(); at.sheet.turn(r.left + at.dx, r.top + at.dy, r.width, r.height, ...n._turn); }
    if (cs.visibility !== 'hidden') {
      if (n.namespaceURI.endsWith('svg')) {
        if (n.localName === 'image') { const b = n.getBoundingClientRect(), p = place(b), h = n.href.baseVal; if (p && h && b.width) p.sheet.image(h, b.left + p.dx, b.top + p.dy, b.width, b.height); }
        else svgShape(n, cs);
      } else box(n, l);
      if (at && n._draw) n._draw(at.sheet, r.left + at.dx, r.top + at.dy, r.width, r.height);
      if (at && n.localName === 'img' && n.src && r.width > 0.5 && r.height > 0.5) at.sheet.image(n.src, r.left + at.dx, r.top + at.dy, r.width, r.height);
    }
    for (const c of n.childNodes) walk(c, s);
    if (n._turn && at) at.sheet.restore();
  };
  walk(root, { under: [], strike: [] });
}
