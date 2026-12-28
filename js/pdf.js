'use strict';
/* PDF tools. pdf-lib edits files; PDF.js reads and draws them. */

async function openPdf(file, password) { // for editing
  await need('pdflib');
  try { return await PDFLib.PDFDocument.load(await bytes(file), password ? { password } : {}); }
  catch (e) {
    if (/encrypt|password/i.test(e.message)) throw new Problem(password ? 'That password is wrong.' : `${file.name} is locked with a password. Open it with Unlock PDF first.`);
    throw new Problem(`${file.name} is damaged or isn't really a PDF.`);
  }
}
async function readPdf(file, password) { // for reading and drawing
  await need('pdfjs');
  try {
    // isEvalSupported off: a crafted font must never be able to run code
    return await pdfjsLib.getDocument({ data: await bytes(file), password: password || undefined, isEvalSupported: false, useSystemFonts: true, verbosity: 0 }).promise;
  } catch (e) {
    if (e.name === 'PasswordException') throw new Problem(password ? 'That password is wrong.' : 'This PDF is locked. Enter its password and try again.');
    throw new Problem(`${file.name} is damaged or isn't really a PDF.`);
  }
}
async function drawPage(page, scale) {
  const v = page.getViewport({ scale });
  const c = el('canvas', { width: Math.max(1, Math.round(v.width)), height: Math.max(1, Math.round(v.height)) });
  await page.render({ canvasContext: c.getContext('2d'), viewport: v, background: '#fff' }).promise;
  return c;
}
const savePdf = async (doc, name, note) => make(name, await doc.save(), note);
const PASSWORD = { id: 'password', label: 'Password, if locked', type: 'password' };
const PAGES = { id: 'pages', label: 'Pages (empty for all)', type: 'text', hint: '1-3, 5' };

/* Draws an image at a spot given as the reader sees the page (from its top left),
   whatever rotation or crop the page has. */
function stampPage(page, img, x, y, w, h, opacity = 1) {
  const { degrees } = PDFLib, box = page.getCropBox(), r = ((page.getRotation().angle % 360) + 360) % 360;
  const H = r % 180 ? box.width : box.height, W = r % 180 ? box.height : box.width;
  const up = H - y - h;
  const [px, py] = { 0: [x, up], 90: [box.width - up, x], 180: [W - x, H - up], 270: [up, box.height - x] }[r];
  page.drawImage(img, { x: box.x + px, y: box.y + py, width: w, height: h, rotate: degrees(r), opacity });
}
const seenSize = page => { const b = page.getCropBox(); return page.getRotation().angle % 180 ? [b.height, b.width] : [b.width, b.height]; };
/* Text goes in as a picture so any language works. */
async function textPicture(doc, text, px, colour, font = '700 {}px Geist, sans-serif', angle = 0) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), f = font.replace('{}', px);
  g.font = f;
  const w = g.measureText(text).width + px * 0.3, h = px * 1.35, a = angle * Math.PI / 180;
  c.width = Math.ceil(Math.abs(w * Math.cos(a)) + Math.abs(h * Math.sin(a)));
  c.height = Math.ceil(Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a)));
  g.font = f; g.fillStyle = colour; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.translate(c.width / 2, c.height / 2); g.rotate(-a); g.fillText(text, 0, 0);
  return { img: await doc.embedPng(await bytes(await canvasBlob(c, 'png'))), w: c.width, h: c.height };
}

/* ---------- PDF to Word ---------- */
const PUA = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖', '\uf0a8': '◻', '\uf06f': '□', '\uf0e0': '→' };
const realBullets = s => s.replace(/[\uf000-\uf0ff]/g, c => PUA[c] || c);
const isMarker = s => /^([•▪➢✓❖◻□◦○●■‣·–-]|\(?(\d{1,3}|[a-zA-Z])[.)])$/.test(s.trim());

async function pageLines(page) {
  const view = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const ink = await inkOf(page), links = (await page.getAnnotations().catch(() => [])).filter(a => a.url && /^(https?|mailto):/i.test(a.url));
  const names = {};
  const bits = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const t = pdfjsLib.Util.transform(view.transform, it.transform);
    if (!(it.fontName in names)) {
      let n = ''; try { n = page.commonObjs.get(it.fontName)?.name || ''; } catch { /* not loaded */ }
      names[it.fontName] = n.replace(/^[A-Z]{6}\+/, '');
    }
    const n = names[it.fontName];
    bits.push({ text: realBullets(it.str), x: t[4], y: t[5], w: it.width, size: Math.hypot(t[2], t[3]) || 10, bold: /bold|black|heavy|semibold|demi/i.test(n), italic: /ital|obli/i.test(n), font: n, colour: ink(it.transform[4], it.transform[5]), link: links.find(a => within(a.rect, it.transform[4] + it.width / 2, it.transform[5] + 2))?.url });
  }
  return groupLines(bits, view);
}
const within = ([a, b, c, d], x, y) => x >= Math.min(a, c) && x <= Math.max(a, c) && y >= Math.min(b, d) - 1 && y <= Math.max(b, d) + 1;

/* Follows the page's drawing steps to learn the colour of the text at each spot. */
async function inkOf(page) {
  const { OPS, Util } = pdfjsLib, spots = [];
  let ops; try { ops = await page.getOperatorList(); } catch { return () => undefined; }
  const start = () => ({ m: [1, 0, 0, 1, 0, 0], colour: [0, 0, 0], size: 1, way: 1, gap: 0, space: 0, squeeze: 1, lead: 0, rise: 0 });
  let s = start(), t = [1, 0, 0, 1, 0, 0], row = t; const stack = [];
  const down = (x, y) => { row = Util.transform(row, [1, 0, 0, 1, x, y]); t = row; };
  for (let i = 0; i < ops.fnArray.length; i++) {
    const a = ops.argsArray[i];
    switch (ops.fnArray[i]) {
      case OPS.save: stack.push({ ...s }); break;
      case OPS.restore: case OPS.paintFormXObjectEnd: s = stack.pop() || start(); break;
      case OPS.transform: s.m = Util.transform(s.m, a); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...s }); if (a[0]) s.m = Util.transform(s.m, a[0]); break;
      case OPS.setFillRGBColor: s.colour = [a[0], a[1], a[2]]; break;
      case OPS.setFillColorN: s.colour = null; break;
      case OPS.beginText: t = row = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setTextMatrix: t = row = [...(a.length === 1 ? a[0] : a)]; break;
      case OPS.moveText: down(a[0], a[1]); break;
      case OPS.setLeadingMoveText: s.lead = -a[1]; down(a[0], a[1]); break;
      case OPS.nextLine: down(0, -s.lead); break;
      case OPS.setLeading: s.lead = a[0]; break;
      case OPS.setFont: s.size = Math.abs(a[1]); s.way = a[1] < 0 ? -1 : 1; break;
      case OPS.setCharSpacing: s.gap = a[0]; break;
      case OPS.setWordSpacing: s.space = a[0]; break;
      case OPS.setHScale: s.squeeze = a[0] / 100; break;
      case OPS.setTextRise: s.rise = a[0]; break;
      case OPS.showText: {
        const m = Util.transform(s.m, t); let wide = 0;
        for (const g of a[0]) wide += typeof g === 'number' ? -g * s.size / 1000 : g ? (g.width || 0) * s.size / 1000 + s.gap + (g.isSpace ? s.space : 0) : 0;
        spots.push({ x: m[4], y: m[5], colour: s.colour }); t = Util.transform(t, [1, 0, 0, 1, wide * s.squeeze * s.way, 0]); break;
      }
    }
  }
  return (x, y) => {
    let best = null, far = Infinity;
    for (const p of spots) { if (Math.abs(p.y - y) > 2.5 || p.x > x + 1.5) continue; const d = x - p.x; if (d <= far) { far = d; best = p; } }
    const c = best?.colour; if (!c) return undefined;
    const light = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    // Near-white text sat on a dark box that Word won't have, and near-black is just black.
    return light > 205 || Math.max(...c) < 40 ? undefined : c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
  };
}

function groupLines(bits, view) {
  bits.sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const b of bits) {
    const l = lines.findLast(l => Math.abs(l.y - b.y) < Math.min(l.size, b.size) * 0.45);
    if (l) { l.bits.push(b); l.size = Math.max(l.size, b.size); } else lines.push({ y: b.y, size: b.size, bits: [b] });
  }
  for (const l of lines) {
    l.bits.sort((a, b) => a.x - b.x);
    l.segs = [];
    for (const b of l.bits) {
      const s = l.segs.at(-1), gap = s ? b.x - s.x1 : 0;
      if (s && (gap < l.size * 1.7 || isMarker(s.runs.map(r => r.text).join('')))) {
        const last = s.runs.at(-1);
        const space = gap > l.size * 0.14 && !/\s$/.test(last.text) && !/^\s/.test(b.text) ? ' ' : '';
        if (last.bold === b.bold && last.italic === b.italic && last.colour === b.colour && last.link === b.link && Math.abs(last.size - b.size) < 0.5) last.text += space + b.text;
        else s.runs.push({ ...b, text: space + b.text });
        s.x1 = Math.max(s.x1, b.x + b.w);
      } else l.segs.push({ x0: b.x, x1: b.x + b.w, runs: [{ ...b }] });
    }
  }
  return { lines: lines.sort((a, b) => a.y - b.y), width: view.width, height: view.height };
}

/* Splits a page into full-width bands and pairs of columns, in reading order. */
function readingOrder({ lines, width }) {
  const cut = (() => {
    let best = null;
    for (let x = width * 0.35; x < width * 0.65; x += 4) {
      const both = lines.filter(l => l.segs.some(s => s.x1 < x) && l.segs.some(s => s.x0 > x) && !l.segs.some(s => s.x0 < x && s.x1 > x));
      if (both.length < 8 || both.length < lines.length * 0.45) continue;
      const wide = both.flatMap(l => l.segs).reduce((n, s) => n + s.x1 - s.x0, 0) / both.flatMap(l => l.segs).length;
      if (wide > width * 0.27 && (!best || both.length > best.n)) best = { x, n: both.length };
    }
    return best?.x;
  })();
  if (!cut) return [lines];
  const bands = []; let left = [], right = [];
  const flush = () => { if (left.length) bands.push(left); if (right.length) bands.push(right); left = []; right = []; };
  for (const l of lines) {
    if (l.segs.some(s => s.x0 < cut - 2 && s.x1 > cut + 2)) { flush(); if (bands.at(-1)?.full) bands.at(-1).push(l); else { const b = [l]; b.full = true; bands.push(b); } continue; }
    const a = l.segs.filter(s => s.x1 <= cut + 2), b = l.segs.filter(s => s.x0 >= cut - 2);
    if (a.length) left.push({ ...l, segs: a });
    if (b.length) right.push({ ...l, segs: b });
  }
  flush();
  return bands;
}

function toBlocks(lines, body) {
  const blocks = [];
  const right = Math.max(...lines.flatMap(l => l.segs.map(s => s.x1))), left = Math.min(...lines.flatMap(l => l.segs.map(s => s.x0)));
  for (let i = 0; i < lines.length;) {
    // table: neighbouring lines that each hold several separate pieces
    let j = i, multi = 0;
    while (j < lines.length) {
      const near = j === i || lines[j].y - lines[j - 1].y < Math.max(lines[j].size, body) * 3.2;
      if (!near) break;
      if (lines[j].segs.length > 1) { multi++; j++; } else if (j > i && lines[j + 1]?.segs.length > 1 && lines[j].y - lines[j - 1].y < lines[j].size * 1.5) j++; else break;
    }
    if (multi >= 2) {
      const part = lines.slice(i, j), cols = [];
      for (const s of part.flatMap(l => l.segs).sort((a, b) => a.x0 - b.x0)) {
        const c = cols.at(-1);
        if (c && s.x0 < c.x1 - 1) c.x1 = Math.max(c.x1, s.x1); else cols.push({ x0: s.x0, x1: s.x1 });
      }
      if (cols.length > 1) {
        const rows = [];
        for (const l of part) {
          const row = l.segs.length === 1 && rows.length ? rows.at(-1) : (rows.push(cols.map(() => [])), rows.at(-1));
          for (const s of l.segs) {
            const cell = row[cols.findIndex(c => s.x0 >= c.x0 - 1 && s.x0 <= c.x1 + 1)] || row[0];
            if (cell.length) cell.push({ ...s.runs[0], text: ' ' });
            cell.push(...s.runs);
          }
        }
        blocks.push({ type: 'table', y: part[0].y, rows, widths: cols.map((c, n) => (cols[n + 1]?.x0 ?? Math.max(right, c.x1)) - c.x0) });
        i = j; continue;
      }
    }
    // paragraph
    const l = lines[i], runs = l.segs.flatMap((s, n) => n ? [{ ...s.runs[0], text: '\t' }, ...s.runs] : s.runs);
    const x0 = l.segs[0].x0, x1 = l.segs.at(-1).x1, prev = lines[i - 1], p = blocks.at(-1);
    const first = runs[0].text.trimStart(), mark = /^([•▪➢✓❖◻□◦○●■‣])\s*/.exec(first);
    const numbered = /^\(?(\d{1,3}|[a-z])[.)]\s/.test(first);
    const gap = prev ? l.y - prev.y : 0;
    if (p?.type === 'text' && !mark && !numbered && l.segs.length === 1 && Math.abs(p.size - l.size) < 0.8 && gap > 0 && gap < l.size * 1.75 && (!p.gap || gap < p.gap * 1.25)
      && p.x1 > right - (right - left) * 0.2 && (Math.abs(x0 - p.next) < 3 || (p.lines === 1 && Math.abs(x0 - p.x0) < 40)) && p.bold === runs.every(r => r.bold)) {
      const last = p.runs.at(-1);
      if (/[A-Za-z]\u00ad$/.test(last.text)) last.text = last.text.slice(0, -1);
      else if (!/[\s-]$/.test(last.text)) last.text += ' ';
      p.runs.push(...runs); p.x1 = x1; p.lines++; p.next = x0; p.gap = gap;
    } else {
      if (mark) runs[0] = { ...runs[0], text: first.slice(mark[0].length) };
      const centred = Math.abs((x0 - left) - (right - x1)) < 6 && x0 - left > (right - left) * 0.08;
      blocks.push({ type: 'text', y: l.y, runs, size: l.size, x0, next: x0, x1, lines: 1, bullet: !!mark, indent: x0 - left, centred, bold: runs.every(r => r.bold), space: prev ? Math.max(0, gap - l.size * 1.35) : 0 });
    }
    i++;
  }
  return blocks;
}

/* JPG for photos; PNG when there is transparency or it is smaller. */
async function compact(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, png = await canvasBlob(c, 'png');
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return { blob: png, kind: 'png' };
  const jpg = await canvasBlob(c, 'jpg', 0.9);
  return jpg.size < png.size ? { blob: jpg, kind: 'jpg' } : { blob: png, kind: 'png' };
}

async function pagePictures(page) {
  const { OPS, Util } = pdfjsLib, ops = await page.getOperatorList(), view = page.getViewport({ scale: 1 });
  const out = [], stack = [];
  let m = view.transform;
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i], a = ops.argsArray[i];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) m = stack.pop() || view.transform;
    else if (fn === OPS.transform) m = Util.transform(m, a);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(m); if (a[0]) m = Util.transform(m, a[0]); }
    else if (fn === OPS.paintImageXObject) {
      const box = Util.getAxialAlignedBoundingBox([0, 0, 1, 1], m), w = box[2] - box[0], h = box[3] - box[1];
      if (w < 8 || h < 8) continue;
      const store_ = a[0].startsWith('g_') ? page.commonObjs : page.objs;
      const o = await Promise.race([new Promise(r => store_.get(a[0], r)), new Promise(r => setTimeout(r, 4000))]);
      if (!o) continue;
      const c = el('canvas', { width: o.width, height: o.height }), g = c.getContext('2d');
      if (o.bitmap) g.drawImage(o.bitmap, 0, 0);
      else if (o.data) {
        const d = g.createImageData(o.width, o.height), s = o.data;
        if (o.kind === 3) d.data.set(s);
        else if (o.kind === 2) for (let p = 0, q = 0; q < d.data.length; p += 3, q += 4) { d.data[q] = s[p]; d.data[q + 1] = s[p + 1]; d.data[q + 2] = s[p + 2]; d.data[q + 3] = 255; }
        else { const row = (o.width + 7) >> 3; for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) { const v = s[y * row + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; d.data.set([v, v, v, 255], (y * o.width + x) * 4); } }
        g.putImageData(d, 0, 0);
      } else continue;
      out.push({ type: 'image', y: box[1], x: box[0], w, h, ...await compact(c) });
    }
  }
  return out;
}

function wordFont(n) {
  if (/arial|helvet/i.test(n)) return 'Arial';
  if (/times|roman|serif(?!.*sans)/i.test(n) && !/sans/i.test(n)) return 'Times New Roman';
  if (/calibri|carlito/i.test(n)) return 'Calibri';
  if (/cambria|caladea/i.test(n)) return 'Cambria';
  if (/georgia/i.test(n)) return 'Georgia';
  if (/cour|mono|consol/i.test(n)) return 'Courier New';
  if (/verdana/i.test(n)) return 'Verdana';
  return 'Calibri';
}

async function pdfToWord(file, o, step) {
  await need('docx');
  const D = docx, pdf = await readPdf(file, o.password), sections = [];
  let words = 0, scans = 0;
  const T = v => Math.max(0, Math.round(v * 20)); // points to Word's twentieths
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), v = page.getViewport({ scale: 1 });
    const setup = margin => ({ page: { size: { width: T(v.width), height: T(v.height) }, margin } });
    if (o.mode === 'picture') {
      const c = await drawPage(page, 2);
      sections.push({ properties: setup({ top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 }), children: [new D.Paragraph({ children: [new D.ImageRun({ type: 'jpg', data: await bytes(await canvasBlob(c, 'jpg', 0.88)), transformation: { width: v.width / 0.75, height: v.height / 0.75 },
        floating: { horizontalPosition: { offset: 0 }, verticalPosition: { offset: 0 } } })] })] });
      page.cleanup(); await step(n, pdf.numPages); continue;
    }
    let pics = await pagePictures(page), info = await pageLines(page);
    if (!info.lines.length && pics.length && o.ocr) {
      const read = await scanLines(page, p => step(n - 1 + p, pdf.numPages));
      if (read.lines.length) { info = read; pics = []; scans++; }
    }
    const all = info.lines.flatMap(l => l.segs);
    words += all.length;
    const weight = {}; for (const r of all.flatMap(s => s.runs)) { const k = Math.round(r.size * 2) / 2; weight[k] = (weight[k] || 0) + r.text.length; }
    const body = +(Object.entries(weight).sort((a, b) => b[1] - a[1])[0]?.[0] || 11);
    const blocks = info.lines.length ? readingOrder(info).flatMap(b => toBlocks(b, body)) : [];
    for (const p of pics.sort((a, b) => a.y - b.y)) { const i = blocks.findIndex(b => b.y > p.y); i < 0 ? blocks.push(p) : blocks.splice(i, 0, p); }
    const left = Math.min(90, Math.max(18, Math.min(...all.map(s => s.x0), ...pics.map(p => p.x), 72))), top = Math.min(90, Math.max(18, Math.min(info.lines[0] ? info.lines[0].y - info.lines[0].size : 72, pics[0]?.y ?? 72)));
    const room = v.width - left * 2;
    const run = r => new D.TextRun({ text: r.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''), bold: r.bold, italics: r.italic, size: Math.max(2, Math.round(r.size * 2)), font: wordFont(r.font), color: r.colour, underline: r.link ? {} : undefined });
    const spans = runs => runs.map(r => r.link ? new D.ExternalHyperlink({ link: r.link, children: [run(r)] }) : run(r));
    const children = [];
    for (const b of blocks) {
      if (b.type === 'image') {
        const k = Math.min(1, room / b.w, (v.height - 80) / b.h);
        children.push(new D.Paragraph({ children: [new D.ImageRun({ type: b.kind, data: await bytes(b.blob), transformation: { width: b.w * k / 0.75, height: b.h * k / 0.75 } })] }));
      } else if (b.type === 'table') {
        const total = b.widths.reduce((x, y) => x + y), k = Math.min(1, room / total), w = b.widths.map(x => T(x * k));
        children.push(new D.Table({ columnWidths: w, width: { size: w.reduce((x, y) => x + y), type: D.WidthType.DXA }, rows: b.rows.map(r => new D.TableRow({ children: r.map((c, i) => new D.TableCell({ width: { size: w[i], type: D.WidthType.DXA }, children: [new D.Paragraph({ children: spans(c) })] })) })) }));
        children.push(new D.Paragraph({ spacing: { before: 0, after: 0, line: 120, lineRule: 'exact' }, children: [] }));
      } else {
        const big = b.size / body, short = b.lines <= 2 && !b.bullet;
        children.push(new D.Paragraph({
          children: spans(b.runs), spacing: { before: T(Math.min(b.space, 40)), after: 0 },
          heading: short && big > 1.6 ? 'Heading1' : short && big > 1.12 ? 'Heading2' : undefined,
          alignment: b.centred && b.lines <= 3 ? 'center' : 'left',
          bullet: b.bullet ? { level: Math.min(3, Math.floor(Math.max(0, b.indent - 20) / 30)) } : undefined,
          indent: !b.bullet && !b.centred && b.indent > 8 && b.indent < room / 2 ? { left: T(b.indent) } : undefined,
        }));
      }
    }
    if (!children.length) children.push(new D.Paragraph({}));
    const m = T(left); sections.push({ properties: setup({ top: T(top), bottom: T(36), left: m, right: m }), children });
    page.cleanup(); await step(n, pdf.numPages);
  }
  pdf.destroy();
  const black = { run: { color: '000000' } };
  const doc = new D.Document({ sections, styles: { default: { heading1: black, heading2: black } } });
  return [make(`${stem(file.name)}.docx`, await D.Packer.toBlob(doc), o.mode === 'picture' ? '' : scans ? `Read from ${scans === 1 ? 'a scanned page' : `${scans} scanned pages`}, so check it for mistakes` : !words ? 'This is a scan, so its pages came through as pictures' : '')];
}

/* ---------- the tools ---------- */
const pdfTool = t => tool({ cat: 'pdf', accept: ['pdf'], ...t });

pdfTool({ id: 'pdf-to-word', name: 'PDF to Word', desc: 'Turn a PDF into a Word file you can edit.', icon: 'file-type', words: 'docx convert', each: true,
  opts: [{ id: 'mode', label: 'Make it', choices: [['text', 'Editable text'], ['picture', 'Look exactly the same (not editable)']] }, { id: 'ocr', label: 'Read scanned pages (English)', type: 'check', value: true, show: o => o.mode === 'text' }, PASSWORD], run: pdfToWord,
  about: 'PDFs don’t store paragraphs or tables, so these are worked out from the layout. Text colours, links and pictures are kept. Complex designs will need touching up.' });

pdfTool({ id: 'pdf-to-image', name: 'PDF to images', desc: 'Save each page as a JPG or PNG.', icon: 'images', words: 'jpg png convert', each: true,
  opts: [{ id: 'type', label: 'Format', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']] }, { id: 'dpi', label: 'Sharpness', value: '150', choices: [['96', 'Screen (96 dpi)'], ['150', 'Good (150 dpi)'], ['300', 'Print (300 dpi)']] }, PAGES, PASSWORD],
  async run(f, o, step) {
    const pdf = await readPdf(f, o.password), list = pageList(o.pages, pdf.numPages), out = [];
    for (const [i, n] of list.entries()) {
      const page = await pdf.getPage(n + 1), v = page.getViewport({ scale: 1 });
      const c = await drawPage(page, Math.min(o.dpi / 72, 8000 / Math.max(v.width, v.height)));
      out.push(make(`${stem(f.name)}${pdf.numPages > 1 ? `-page-${String(n + 1).padStart(String(pdf.numPages).length, '0')}` : ''}.${o.type}`, await canvasBlob(c, o.type, 0.9)));
      page.cleanup(); await step(i + 1, list.length);
    }
    pdf.destroy(); return out;
  } });

pdfTool({ id: 'pdf-to-text', name: 'PDF to text', desc: 'Pull all the text out of a PDF.', icon: 'type', words: 'extract txt', each: true, opts: [PASSWORD],
  async run(f, o, step) {
    const pdf = await readPdf(f, o.password), pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const info = await pageLines(await pdf.getPage(n));
      pages.push(readingOrder(info).flat().map(l => l.segs.map(s => s.runs.map(r => r.text).join('')).join('\t')).join('\n'));
      await step(n, pdf.numPages);
    }
    pdf.destroy();
    if (!pages.join('').trim()) throw new Problem('This PDF is a scan with no text in it. Try Read a scan.');
    return [make(`${stem(f.name)}.txt`, pages.join('\n\n') + '\n')];
  } });

pdfTool({ id: 'merge-pdf', name: 'Merge PDFs', desc: 'Join several PDFs into one, in your order.', icon: 'merge', words: 'combine join', multi: true, order: true, min: 2, verb: 'Merge',
  opts: [{ id: 'even', label: 'Start each file on a new sheet, for two-sided printing', type: 'check' }], about: 'Put the files in order with the arrows. Password-locked files need Unlock PDF first.',
  async run(files, o, step) {
    await need('pdflib');
    const all = await PDFLib.PDFDocument.create();
    for (const [i, f] of files.entries()) {
      const d = await openPdf(f);
      for (const p of await all.copyPages(d, d.getPageIndices())) all.addPage(p);
      if (o.even && i < files.length - 1 && all.getPageCount() % 2) { const s = all.getPage(all.getPageCount() - 1).getSize(); all.addPage([s.width, s.height]); }
      await step(i + 1, files.length);
    }
    return [await savePdf(all, 'merged.pdf', plural(all.getPageCount(), 'page'))];
  } });

pdfTool({ id: 'split-pdf', name: 'Split PDF', desc: 'Pull out pages, or cut a PDF into parts.', icon: 'scissors', words: 'extract pages separate', verb: 'Split',
  opts: [{ id: 'how', label: 'Split into', choices: [['pick', 'One file with chosen pages'], ['each', 'One file per page'], ['every', 'Parts of equal length']] },
    { id: 'pages', label: 'Pages to keep', type: 'text', hint: '1-3, 5', show: o => o.how === 'pick' }, { id: 'n', label: 'Pages in each part', type: 'number', value: 2, min: 1, max: 5000, show: o => o.how === 'every' }],
  async run([f], o, step) {
    const d = await openPdf(f), total = d.getPageCount();
    if (o.how === 'pick' && !o.pages.trim()) throw new Problem('Type which pages to keep, such as 1-3, 5.');
    const n = o.how === 'each' ? 1 : o.n;
    const sets = o.how === 'pick' ? [pageList(o.pages, total)] : Array.from({ length: Math.ceil(total / n) }, (_, i) => [...Array(Math.min(n, total - i * n)).keys()].map(k => i * n + k));
    const out = [];
    for (const [i, s] of sets.entries()) {
      const p = await PDFLib.PDFDocument.create();
      for (const x of await p.copyPages(d, s)) p.addPage(x);
      const label = o.how === 'pick' ? 'pages' : s.length > 1 ? `pages-${s[0] + 1}-${s.at(-1) + 1}` : `page-${s[0] + 1}`;
      out.push(await savePdf(p, `${stem(f.name)}-${label}.pdf`, plural(s.length, 'page')));
      await step(i + 1, sets.length);
    }
    return out;
  } });

pdfTool({ id: 'compress-pdf', name: 'Compress PDF', desc: 'Make a PDF smaller by shrinking its photos.', icon: 'minimize-2', words: 'reduce size smaller', each: true, verb: 'Compress',
  opts: [{ id: 'level', label: 'Strength', value: 'mid', choices: [['low', 'Light: best quality'], ['mid', 'Balanced'], ['high', 'Strong: smallest file']] }],
  about: 'Text stays sharp and selectable. PDFs without photos have little to shrink.',
  async run(f, o, step) {
    const d = await openPdf(f), { PDFName: N, PDFRawStream, PDFArray, PDFDict, PDFNumber } = PDFLib;
    const [side, q] = { low: [2400, 0.82], mid: [1600, 0.68], high: [1000, 0.5] }[o.level];
    const list = d.context.enumerateIndirectObjects(), look = x => d.context.lookup(x);
    for (const [i, [ref, s]] of list.entries()) {
      if (i % 50 === 0) await step(i, list.length);
      if (!(s instanceof PDFRawStream) || s.dict.get(N.of('Subtype')) !== N.of('Image') || s.dict.has(N.of('Decode'))) continue;
      let filter = look(s.dict.get(N.of('Filter')));
      if (filter instanceof PDFArray) filter = filter.size() === 1 ? look(filter.get(0)) : null;
      if (filter !== N.of('DCTDecode')) continue;
      let space = look(s.dict.get(N.of('ColorSpace')));
      if (space instanceof PDFArray) space = look(space.get(0)) === N.of('ICCBased') && [1, 3].includes(look(look(space.get(1)).dict.get(N.of('N')))?.asNumber()) ? N.of('DeviceRGB') : null;
      if (![N.of('DeviceRGB'), N.of('DeviceGray')].includes(space)) continue; // print colours are left alone
      try {
        const pic = await createImageBitmap(new Blob([s.contents], { type: 'image/jpeg' }), { imageOrientation: 'none' });
        const k = Math.min(1, side / Math.max(pic.width, pic.height));
        const c = el('canvas', { width: Math.max(1, Math.round(pic.width * k)), height: Math.max(1, Math.round(pic.height * k)) });
        c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height); pic.close();
        const b = await bytes(await canvasBlob(c, 'jpg', q));
        if (b.length >= s.contents.length * 0.95) continue;
        const dict = PDFDict.withContext(d.context);
        for (const [key, v] of s.dict.entries()) dict.set(key, v);
        dict.set(N.of('Width'), PDFNumber.of(c.width)); dict.set(N.of('Height'), PDFNumber.of(c.height));
        dict.set(N.of('ColorSpace'), N.of('DeviceRGB')); dict.set(N.of('BitsPerComponent'), PDFNumber.of(8)); dict.set(N.of('Length'), PDFNumber.of(b.length)); dict.delete(N.of('DecodeParms'));
        d.context.assign(ref, PDFRawStream.of(dict, b));
      } catch { /* a picture the browser can't read stays as it was */ }
    }
    const b = await d.save({ useObjectStreams: true });
    if (b.length >= f.size * 0.98) return [make(`${stem(f.name)}-small.pdf`, await bytes(f), 'Already compact, so nothing was changed')];
    return [make(`${stem(f.name)}-small.pdf`, b, `${Math.round((1 - b.length / f.size) * 100)}% smaller than ${size(f.size)}`)];
  } });

pdfTool({ id: 'watermark-pdf', name: 'Watermark PDF', desc: 'Put text such as DRAFT across the pages.', icon: 'stamp', words: 'stamp', each: true, verb: 'Add watermark',
  opts: [{ id: 'text', label: 'Text', type: 'text', value: 'DRAFT' }, { id: 'where', label: 'Position', choices: [['slant', 'Diagonal, centre'], ['centre', 'Straight, centre'], ['top', 'Top'], ['bottom', 'Bottom']] },
    { id: 'colour', label: 'Colour', type: 'color', value: '#d23b2f' }, { id: 'fade', label: 'Strength', type: 'range', min: 5, max: 100, value: 20, unit: '%' }, PAGES],
  async run(f, o, step) {
    if (!o.text.trim()) throw new Problem('Type the watermark text first.');
    const d = await openPdf(f), pic = await textPicture(d, o.text, 160, o.colour, undefined, o.where === 'slant' ? 45 : 0), list = pageList(o.pages, d.getPageCount());
    for (const n of list) {
      const p = d.getPage(n), [W, H] = seenSize(p), k = (['slant', 'centre'].includes(o.where) ? Math.min(W * 0.8 / pic.w, H * 0.8 / pic.h, 1) : Math.min(W * 0.5 / pic.w, 28 / pic.h));
      const w = pic.w * k, h = pic.h * k;
      stampPage(p, pic.img, (W - w) / 2, o.where === 'top' ? 16 : o.where === 'bottom' ? H - h - 16 : (H - h) / 2, w, h, o.fade / 100);
    }
    await step(1, 1);
    return [await savePdf(d, `${stem(f.name)}-watermarked.pdf`)];
  } });

pdfTool({ id: 'number-pdf', name: 'Page numbers', desc: 'Add page numbers to a PDF.', icon: 'hash', words: 'numbering footer', each: true, verb: 'Add numbers',
  opts: [{ id: 'style', label: 'Style', choices: [['n', '1'], ['of', '1 of 10'], ['page', 'Page 1']] }, { id: 'where', label: 'Position', choices: [['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right']] },
    { id: 'start', label: 'First number', type: 'number', value: 1, min: 0, max: 99999 }, { id: 'skip', label: 'Skip the first page', type: 'check' }],
  async run(f, o, step) {
    const d = await openPdf(f), pages = d.getPages().slice(o.skip ? 1 : 0), last = o.last ?? o.start + pages.length - 1;
    for (const [i, p] of pages.entries()) {
      const n = o.start + i, pic = await textPicture(d, { n: `${n}`, of: `${n} of ${last}`, page: `Page ${n}` }[o.style], 44, '#333', '500 {}px Geist, sans-serif');
      const [W, H] = seenSize(p), h = 15, w = pic.w * h / pic.h;
      stampPage(p, pic.img, { l: 36, c: (W - w) / 2, r: W - w - 36 }[o.where[1]], o.where[0] === 't' ? 20 : H - 20 - h, w, h);
      await step(i + 1, pages.length);
    }
    return [await savePdf(d, `${stem(f.name)}-numbered.pdf`)];
  } });

pdfTool({ id: 'pdf-details', name: 'PDF details', desc: 'Change or remove a PDF’s title and author.', icon: 'tags', words: 'metadata properties privacy', verb: 'Save details',
  opts: [{ id: 'how', label: 'Do what', choices: [['remove', 'Remove all details'], ['set', 'Set new details']] }, { id: 'title', label: 'Title', type: 'text', show: o => o.how === 'set' }, { id: 'author', label: 'Author', type: 'text', show: o => o.how === 'set' }, { id: 'subject', label: 'Subject', type: 'text', show: o => o.how === 'set' }],
  async run([f], o) {
    const d = await openPdf(f), N = PDFLib.PDFName;
    if (d.context.trailerInfo.Info) { d.context.delete(d.context.trailerInfo.Info); d.context.trailerInfo.Info = undefined; }
    const meta = d.catalog.get(N.of('Metadata')); if (meta) { d.context.delete(meta); d.catalog.delete(N.of('Metadata')); }
    if (o.how === 'set') { d.setTitle(o.title); d.setAuthor(o.author); d.setSubject(o.subject); }
    return [make(`${stem(f.name)}-details.pdf`, await d.save({ updateFieldAppearances: false }), o.how === 'set' ? 'New details saved' : 'Details removed')];
  } });

/* Draws small pages for the two visual tools. */
async function thumbs(file, width, each, password) {
  const pdf = await readPdf(file, password);
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n), c = await drawPage(page, width / page.getViewport({ scale: 1 }).width);
    if (each(c, n - 1) === false) break;
    page.cleanup(); await breathe();
  }
  pdf.destroy();
}
/* A drop area for tools that draw their own page. */
function startWith(root, first, { accept, title, onfile }) {
  const input = el('input', { type: 'file', id: 'picker', accept: accept.map(e => '.' + e).join(','), hidden: true, onchange: () => { if (input.files[0]) take([...input.files]); input.value = ''; } });
  const stage = el('div', { class: 'stage' });
  const drop = el('div', { class: 'drop' }, el('div', { class: 'fan n1' }, sheet(accept[0])), el('div', { class: 'say' }, el('h2', {}, title || 'Drop a file here'), el('p', {}, accept.map(e => e.toUpperCase()).join(', '))), button('Choose file', () => input.click(), { class: 'solid' }), input);
  async function take(files) {
    const f = files.find(f => accept.includes(extOf(f.name)));
    if (!f) return toast(`This tool takes ${accept.map(e => e.toUpperCase()).join(', ')}`);
    stage.replaceChildren(el('p', { class: 'status' }, 'Opening…'));
    try { await onfile(f, stage); } catch (e) { stage.replaceChildren(el('ul', { class: 'errors' }, el('li', {}, explain(e)))); }
  }
  root.append(drop, stage); root.addFiles = take;
  if (first) take(first);
}

pdfTool({ id: 'organise-pdf', name: 'Organise pages', desc: 'Reorder, rotate or delete pages by eye.', icon: 'square-stack', words: 'organize rotate delete reorder rearrange', accept: null, takes: ['pdf'],
  view(root, first) {
    let alive = true;
    startWith(root, first, { accept: ['pdf'], async onfile(f, stage) {
      const d = await openPdf(f), out = el('div', { class: 'results' });
      let pages = d.getPageIndices().map(n => ({ n, turn: 0, pic: el('div', { class: 'sheet' }) })), drag = null;
      const grid = el('ul', { class: 'pages' });
      const draw = () => grid.replaceChildren(...pages.map((p, i) => {
        const go = by => { pages.splice(i, 1); pages.splice(i + by, 0, p); draw(); };
        const li = el('li', { draggable: true }, p.pic, el('b', {}, `Page ${p.n + 1}`), el('div', {},
          iconButton('Move earlier', 'arrow-left', () => go(-1), { disabled: !i }), iconButton('Rotate', 'rotate-cw', () => { p.turn = (p.turn + 90) % 360; draw(); }),
          iconButton('Delete', 'trash-2', () => { pages.splice(i, 1); draw(); }), iconButton('Move later', 'arrow-right', () => go(1), { disabled: i === pages.length - 1 })));
        p.pic.style.setProperty('--turn', p.turn + 'deg');
        li.ondragstart = e => { drag = p; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); };
        li.ondragover = e => { if (drag) e.preventDefault(); };
        li.ondrop = e => { if (!drag) return; e.preventDefault(); const from = pages.indexOf(drag); pages.splice(from, 1); pages.splice(i, 0, drag); drag = null; draw(); };
        li.ondragend = () => { drag = null; };
        return li;
      }));
      const save = button('Save PDF', async () => {
        if (!pages.length) return toast('Every page is deleted. Keep at least one.');
        const r = await PDFLib.PDFDocument.create();
        (await r.copyPages(d, pages.map(p => p.n))).forEach((p, i) => { p.setRotation(PDFLib.degrees((p.getRotation().angle + pages[i].turn) % 360)); r.addPage(p); });
        const list = [await savePdf(r, `${stem(f.name)}-organised.pdf`, plural(pages.length, 'page'))];
        await saved.add(list, 'organise-pdf'); showResults(out, list); out.scrollIntoView({ block: 'nearest' });
      }, { class: 'solid' });
      stage.replaceChildren(el('div', { class: 'bar' }, el('span', {}, f.name), button('Rotate all', () => { for (const p of pages) p.turn = (p.turn + 90) % 360; draw(); }, {}, 'rotate-cw'), button('Reverse', () => { pages.reverse(); draw(); }, {}, 'shuffle'), button('Undo all', () => { for (const p of all) p.turn = 0; pages = [...all]; draw(); }, {}, 'rotate-ccw'), save), out, grid);
      const all = [...pages];
      draw();
      await thumbs(f, 200, (c, n) => { all[n].pic.append(c); return alive; });
    } });
    return () => { alive = false; };
  } });

pdfTool({ id: 'sign-pdf', name: 'Sign PDF', desc: 'Draw or type your signature and place it.', icon: 'pen-line', words: 'signature esign', accept: null, takes: ['pdf'],
  about: 'This adds a picture of your signature. It isn’t a certificate-based digital signature.',
  view(root, first) {
    startWith(root, first, { accept: ['pdf'], async onfile(f, stage) {
      const d = await openPdf(f), pdf = await readPdf(f), out = el('div', { class: 'results' });
      let ink = null, n = 0; const marks = [];
      const pad = el('canvas', { width: 900, height: 300, class: 'pad', aria: { label: 'Draw your signature here' } }), g = pad.getContext('2d');
      Object.assign(g, { lineWidth: 6, lineCap: 'round', lineJoin: 'round' });
      const typed = el('input', { id: 'typed', type: 'text', placeholder: 'Or type your name' }), colour = el('select', { id: 'ink' }, el('option', { value: '#10131a' }, 'Black'), el('option', { value: '#1740a8' }, 'Blue'));
      let at = null;
      const spot = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
      const keep = () => { // trims the empty space around the signature
        const px = g.getImageData(0, 0, pad.width, pad.height).data; let [x0, y0, x1, y1] = [pad.width, pad.height, 0, 0];
        for (let y = 0; y < pad.height; y++) for (let x = 0; x < pad.width; x++) if (px[(y * pad.width + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        if (x1 <= x0) { ink = null; return; }
        ink = el('canvas', { width: x1 - x0 + 9, height: y1 - y0 + 9 }); ink.getContext('2d').drawImage(pad, 4 - x0, 4 - y0);
      };
      pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); at = spot(e); g.strokeStyle = colour.value; g.beginPath(); g.moveTo(...at); g.lineTo(at[0] + 0.1, at[1]); g.stroke(); };
      pad.onpointermove = e => { if (!at) return; const p = spot(e); g.beginPath(); g.moveTo(...at); g.lineTo(...p); g.stroke(); at = p; };
      pad.onpointerup = pad.onpointercancel = () => { at = null; keep(); };
      const wipe = () => g.clearRect(0, 0, pad.width, pad.height);
      typed.oninput = () => { wipe(); g.fillStyle = colour.value; let s = 150; do g.font = `italic ${s -= 6}px "Segoe Script","Brush Script MT","Snell Roundhand",cursive`; while (g.measureText(typed.value).width > 840 && s > 30); g.textBaseline = 'middle'; g.fillText(typed.value, 30, 150); keep(); };
      const wide = el('input', { type: 'range', id: 'wide', min: 5, max: 70, value: 28 });
      const paper = el('div', { class: 'paper' }), where = el('span', {});
      async function show() {
        const page = await pdf.getPage(n + 1), c = await drawPage(page, 1100 / page.getViewport({ scale: 1 }).width);
        paper.replaceChildren(c, ...marks.filter(m => m.n === n).map(m => { const i = el('img', { alt: 'Signature', src: m.url, style: `left:${m.x * 100}%;top:${m.y * 100}%;width:${m.w * 100}%` }); return i; }));
        where.textContent = `Page ${n + 1} of ${pdf.numPages}`; back.disabled = !n; next.disabled = n === pdf.numPages - 1; undo.disabled = !marks.length;
      }
      const back = iconButton('Previous page', 'arrow-left', () => { n--; show(); }), next = iconButton('Next page', 'arrow-right', () => { n++; show(); });
      const undo = button('Undo', () => { n = marks.pop().n; show(); }, {}, 'rotate-ccw');
      paper.onclick = e => {
        if (!ink) return toast('Draw or type your signature first');
        const r = paper.getBoundingClientRect(), w = wide.value / 100, h = w * ink.height / ink.width * r.width / r.height;
        marks.push({ n, url: ink.toDataURL('image/png'), w, h, x: Math.max(0, Math.min(1 - w, (e.clientX - r.left) / r.width - w / 2)), y: Math.max(0, Math.min(1 - h, (e.clientY - r.top) / r.height - h / 2)) }); show();
      };
      const save = button('Save signed PDF', async () => {
        if (!marks.length) return toast('Click the page to place your signature');
        const copy_ = await openPdf(f), pics = {};
        for (const m of marks) { const p = copy_.getPage(m.n), [W, H] = seenSize(p); pics[m.url] ||= await copy_.embedPng(m.url); stampPage(p, pics[m.url], m.x * W, m.y * H, m.w * W, m.h * H); }
        const list = [await savePdf(copy_, `${stem(f.name)}-signed.pdf`)]; await saved.add(list, 'sign-pdf'); showResults(out, list);
      }, { class: 'solid' });
      stage.replaceChildren(el('div', { class: 'split' }, el('div', {}, el('div', { class: 'bar' }, back, where, next, undo), paper),
        el('div', { class: 'side' }, el('h2', {}, 'Your signature'), pad, el('div', { class: 'bar' }, typed, colour, button('Clear', () => { wipe(); typed.value = ''; ink = null; })),
          el('label', { class: 'field range', htmlFor: 'wide' }, el('span', {}, 'Size on page'), wide), el('p', { class: 'status' }, 'Then click the page where it should go.'), save, out)));
      await show();
    } });
  } });
