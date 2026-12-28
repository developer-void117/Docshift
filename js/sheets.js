'use strict';
/* Excel to PDF. SheetJS reads the values; the look (fonts, fills, borders, sizes) comes from the workbook's own XML.
   Pages are drawn straight onto Paper, so big sheets stay light. */

const INDEXED = '000000ffffffff000000ff000000ffffff00ff00ff00ffff000000ffffffff000000ff000000ffffff00ff00ff00ffff8000000080000000808080008000800080 80c0c0c08080809999ff993366ffffccccffff660066ff80800066ccccccff000080ff00ffffff0000ffff8000808000000080800000ff00ccffccffffccffccffff9999ccffff99cccc99ffffcc993366ff33cccc99cc00ffcc00ff9900ff6600666699969696003366339966003300333300993300993366333399333333'.replace(/ /g, '').match(/.{6}/g);
const MOST_ROWS = 100000;

/* Looks of an .xlsx: styles by number, and per sheet the style of each cell, sizes and page setup. */
async function sheetLooks(file) {
  let z; try { z = await JSZip.loadAsync(await file.arrayBuffer()); } catch { return null; }
  const { xml, rels, picture } = officeParts(z), book = await xml('xl/workbook.xml'), st = await xml('xl/styles.xml'); if (!book) return null;
  const top = await rels('xl/workbook.xml'), tp = Object.values(top).find(r => r.type === 'theme')?.path, theme = themeOf(tp && await xml(tp)), order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const on = n => n && !/^(0|false|none)$/.test(n.getAttribute('val') ?? '1');
  const colour = n => {
    if (!n) return null; const t = num(n, 'tint'); let h = n.getAttribute('rgb')?.slice(-6);
    if (!h && n.hasAttribute('theme')) h = theme.colours[order[num(n, 'theme')]] || '000000'; if (!h && n.hasAttribute('indexed')) h = INDEXED[num(n, 'indexed')] || (num(n, 'indexed') === 65 ? 'ffffff' : '000000');
    if (!h || !/^[\da-f]{6}$/i.test(h)) return null; const c = hexRgb(h); return t < 0 ? c.map(v => v * (1 + t)) : t > 0 ? c.map(v => v + (255 - v) * t) : c;
  };
  const list = k => kidsOf(st && kid(st.documentElement, k));
  const fonts = list('fonts').map(f => ({ name: kid(f, 'name')?.getAttribute('val') || 'Calibri', size: num(kid(f, 'sz'), 'val', 11) / 0.75, bold: !!on(kid(f, 'b')), italic: !!on(kid(f, 'i')), under: !!on(kid(f, 'u')), strike: !!on(kid(f, 'strike')), colour: colour(kid(f, 'color')) || [0, 0, 0] }));
  const fills = list('fills').map(f => { const p = kid(f, 'patternFill'), g = kid(f, 'gradientFill'); if (g) return colour(kid(g, 'stop', 'color')); const t = p?.getAttribute('patternType'); return !t || t === 'none' ? null : t === 'solid' ? colour(kid(p, 'fgColor')) : [225, 225, 225]; });
  const borders = list('borders').map(b => Object.fromEntries(['left', 'right', 'top', 'bottom'].map(k => { const e = kid(b, k), s = e?.getAttribute('style'); return [k, s && s !== 'none' ? { c: colour(kid(e, 'color')) || [0, 0, 0], w: /thick|double/.test(s) ? 2.4 : /medium/.test(s) ? 1.7 : s === 'hair' ? 0.4 : 0.9, dash: /dash/i.test(s) ? [4, 2] : /dot|hair/i.test(s) ? [1, 1.5] : undefined } : null]; })));
  const looks = list('cellXfs').map(x => { const a = kid(x, 'alignment'), b = borders[num(x, 'borderId')]; return { font: fonts[num(x, 'fontId')] || fonts[0], fill: fills[num(x, 'fillId')], border: b && Object.values(b).some(Boolean) ? b : null, across: a?.getAttribute('horizontal'), down: a?.getAttribute('vertical'), wrap: /^(1|true)$/.test(a?.getAttribute('wrapText')), indent: num(a, 'indent'), turn: num(a, 'textRotation') }; });
  const titles = {}; for (const d of tags(book, 'definedName')) if (d.getAttribute('name') === '_xlnm.Print_Titles') { const m = /\$(\d+):\$(\d+)/.exec(d.textContent); if (m && m[2] - m[1] < 12) titles[d.getAttribute('localSheetId')] = [m[1] - 1, m[2] - 1]; }
  const sheets = tags(book, 'sheet').map(s => top[s.getAttribute('r:id')]?.path);
  const sheet = async i => {
    const path = sheets[i], text = path && z.file(path) ? await z.file(path).async('string') : ''; if (!text) return null;
    const at = k => { const m = new RegExp(`<(?:\\w+:)?${k}\\b([^>]*)>`).exec(text); return m && Object.fromEntries([...m[1].matchAll(/([\w:]+)="([^"]*)"/g)].map(q => [q[1], q[2]])); };
    const cols = [], rows = new Map(), cells = new Map(), yes = v => v === '1' || v === 'true';
    for (const m of text.matchAll(/<(?:\w+:)?col\b([^>]*)>/g)) { const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map(q => [q[1], q[2]])); cols.push({ from: a.min - 1, to: a.max - 1, w: yes(a.hidden) ? 0 : a.width ? Math.round(a.width * 7) : undefined, s: +a.style || 0 }); }
    for (const m of text.matchAll(/<(?:\w+:)?(row|c)\b([^>]*)>/g)) {
      const a = m[2];
      if (m[1] === 'row') { const r = /\br="(\d+)"/.exec(a), h = /\bht="([\d.]+)"/.exec(a), off = /\bhidden="(1|true)"/.test(a); if (r && (h || off)) rows.set(r[1] - 1, off ? 0 : h[1] / 0.75); }
      else { const s = /\bs="(\d+)"/.exec(a), r = s && s[1] !== '0' && /\br="([A-Z]+)(\d+)"/.exec(a); if (r) { let c = 0; for (const ch of r[1]) c = c * 26 + ch.charCodeAt(0) - 64; cells.set((r[2] - 1) * 16384 + c - 1, +s[1]); } }
    }
    const f = at('sheetFormatPr') || {}, p = at('pageSetup') || {}, pane = at('pane') || {}, draw = at('drawing'), dr = draw && (await rels(path))[draw['r:id']]?.path, frozen = /frozen/.test(pane.state) && +pane.ySplit <= 6 ? [0, pane.ySplit - 1] : null;
    return { cols, rows, cells, wide: f.defaultColWidth ? Math.round(f.defaultColWidth * 7) : 64, high: f.defaultRowHeight ? f.defaultRowHeight / 0.75 : 20, way: p.orientation, letter: p.paperSize === '1', fit: !!at('pageSetUpPr')?.fitToPage && p.fitToWidth !== '0', head: titles[i] || frozen, drawing: dr, grid: !!at('printOptions')?.gridLines };
  };
  return { looks, sheet, xml, rels, picture, theme };
}

const PLAIN = { font: { name: 'Calibri', size: 14.67, bold: false, italic: false, colour: [0, 0, 0] } };
const textWide = (s, f, z) => { let n = 0; for (const ch of s) { const g = f.map.get(ch.codePointAt(0)); n += g ? f.wide(g) : ch.codePointAt(0) > 0x2e80 ? 1 : 0.55; } return n * z; };
function wrapText(s, f, z, room) {
  const out = [];
  for (const part of s.split(/\r?\n/)) {
    let line = '', w = 0;
    for (const word of part.match(/\s+|[^\s]+/g) || ['']) {
      let n = textWide(word, f, z);
      if (w + n > room && line.trim() && word.trim()) { out.push(line.trimEnd()); line = ''; w = 0; }
      if (n > room && word.trim()) { for (const ch of word) { const q = textWide(ch, f, z); if (w + q > room && line) { out.push(line); line = ''; w = 0; } line += ch; w += q; } continue; }
      line += word; w += n;
    }
    out.push(line.trimEnd());
  }
  return out;
}

async function sheetsToPdf(file, step = () => {}) {
  await need('xlsx', 'zip', 'pdflib', 'office');
  const kind = extOf(file.name), book = await readBook(file, true), looks = /^(xlsx|xlsm)$/.test(kind) ? await sheetLooks(file) : null, paper = await Paper.start(stem(file.name)), shown = []; let lost = 0, view;
  const list = book.SheetNames.map((name, i) => ({ name, i })).filter(s => !book.Workbook?.Sheets?.[s.i]?.Hidden);
  try {
    for (const [n, { name, i }] of list.entries()) {
      const ws = book.Sheets[name], data = ws['!data'] || []; let R = -1, C = -1, count = 0;
      const L = looks && await looks.sheet(i).catch(() => null);
      data.forEach((row, r) => row?.forEach((c, k) => { if (c && c.t !== 'z' && String(c.w ?? c.v ?? '').trim()) { R = Math.max(R, r); C = Math.max(C, k); count++; } }));
      const arts = []; let ar;
      if (L?.drawing) { const d = await looks.xml(L.drawing); ar = await looks.rels(L.drawing); for (const a of d ? [...d.documentElement.children] : []) { const body = [...a.children].find(c => /^(pic|sp|graphicFrame|grpSp|cxnSp|AlternateContent)$/.test(c.localName)); if (body) arts.push({ a, body, from: kid(a, 'from'), to: kid(a, 'to'), ext: kid(a, 'ext') }); } }
      const cellAt = p => [+kid(p, 'row').textContent, +kid(p, 'col').textContent, +kid(p, 'rowOff').textContent / EMU, +kid(p, 'colOff').textContent / EMU];
      for (const q of arts) if (q.from) { const [r, c] = cellAt(q.to || q.from); R = Math.max(R, Math.min(r, R + 400)); C = Math.max(C, Math.min(c, C + 60)); }
      if (R < 0) continue;
      if (R >= MOST_ROWS && count) throw new Problem(`“${name}” has ${(R + 1).toLocaleString()} rows. PDF works up to ${MOST_ROWS.toLocaleString()}.`);
      // sizes and looks
      const styled = !!L && (L.cells.size > 0 || L.cols.some(c => c.w !== undefined)), bordered = styled && (() => { for (const s of L.cells.values()) if (looks.looks[s]?.border) return true; return false; })(), auto = !styled && !ws['!cols'];
      const base = looks?.looks[0] || PLAIN, lookOf = (r, c) => { if (!L) return auto && r === 0 ? { ...PLAIN, font: { ...PLAIN.font, bold: true }, fill: [238, 240, 243] } : PLAIN; const s = L.cells.get(r * 16384 + c); return looks.looks[s ?? 0] || base; };
      const wide = Array.from({ length: C + 1 }, (_, c) => { const k = L?.cols.find(k => c >= k.from && c <= k.to); return k?.w ?? (L ? L.wide : ws['!cols']?.[c]?.hidden ? 0 : ws['!cols']?.[c]?.wpx ?? 64); });
      const faceOf = f => face(familyOf(f.name), f.bold, f.italic), covered = new Map(), merged = new Map();
      for (const m of ws['!merges'] || []) { if (m.s.r > R || m.s.c > C) continue; merged.set(m.s.r * 16384 + m.s.c, m); if ((m.e.r - m.s.r + 1) * (m.e.c - m.s.c + 1) < 60000) for (let r = m.s.r; r <= Math.min(R, m.e.r); r++) for (let c = m.s.c; c <= Math.min(C, m.e.c); c++) if (r !== m.s.r || c !== m.s.c) covered.set(r * 16384 + c, m); }
      const say = (r, c) => { const v = data[r]?.[c]; return !v || v.t === 'z' ? '' : String(v.w ?? v.v ?? '').replace(/\t/g, ' ').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''); };
      const isNum = (r, c) => { const v = data[r]?.[c]; return !!v && (v.t === 'n' || v.t === 'd') || auto && /^[-(]?[$€£₹]?\d[\d,.]*%?\)?$/.test(say(r, c)); };
      const PAD = 3;
      data.forEach((row, r) => row?.forEach((v, c) => { if (!v || !wide[c] || r > R) return; const k = lookOf(r, c), t = say(r, c); if (!t || merged.has(r * 16384 + c) || k.turn) return; if (auto || (isNum(r, c) && !k.wrap)) { const w = Math.max(...t.split('\n').map(p => textWide(p, faceOf(k.font), k.font.size))) + PAD * 2 + 2; wide[c] = Math.max(wide[c], auto ? Math.min(300, w) : Math.min(160, w)); } }));
      if (auto) for (let c = 0; c <= C; c++) { let most = 24; for (let r = 0; r <= R; r++) if (data[r]?.[c]) most = Math.max(most, Math.min(300, textWide(say(r, c), faceOf(lookOf(r, c).font), 14.67) + 10)); wide[c] = most; }
      // long text in a sliver of a column gets more room, so it doesn't run down the whole page
      if (!auto) data.forEach((row, r) => row?.forEach((v, c) => { if (!v || v.t !== 's' || !wide[c] || wide[c] > 200 || r > R || merged.has(r * 16384 + c)) return; const k = lookOf(r, c), t = say(r, c); if (k.turn || t.length * k.font.size * 0.4 < wide[c] * 4) return; if (!k.wrap && !say(r, c + 1) && !covered.has(r * 16384 + c + 1)) return; wide[c] = Math.max(wide[c], Math.min(220, textWide(t, faceOf(k.font), k.font.size) / 4)); }));
      const X = [0]; for (const w of wide) X.push(X.at(-1) + w);
      // the text of each cell: how it breaks into lines, and how tall its row must be
      const high = new Float32Array(R + 1), set = new Map(); let spill = 0;
      for (let r = 0; r <= R; r++) {
        const own = L?.rows.get(r) ?? ws['!rows']?.[r]?.hpx; if (own === 0 || ws['!rows']?.[r]?.hidden) continue; let h = own ?? (L ? L.high : 20);
        for (let c = 0; c <= C; c++) {
          const t = say(r, c), key = r * 16384 + c; if (!t || !wide[c] || covered.has(key)) continue;
          const k = lookOf(r, c), f = faceOf(k.font), z = k.font.size, m = merged.get(key), w = m ? X[Math.min(C, m.e.c) + 1] - X[c] : wide[c], room = Math.max(8, w - PAD * 2 - k.indent * 9 || w - PAD * 2), num_ = isNum(r, c), side = k.across && !/general|fill/.test(k.across) ? k.across : num_ ? 'right' : data[r][c].t === 'b' ? 'center' : 'left', n_ = textWide(t, f, z), line = z * (LINE[f.key.replace(/\d$/, '')] || 1.2);
          let lines = [t], over = 0;
          if (k.turn) lines = t.split('\n');
          else if (t.includes('\n') || k.wrap && n_ > room) lines = wrapText(t, f, z, room);
          else if (n_ > room && !num_) {
            let free = w; if (!m && side === 'left') for (let q = c + 1; q <= C && !say(r, q) && !covered.has(r * 16384 + q); q++) free += wide[q];
            const last = !m && side === 'left' && X[c] + free >= X[C + 1] - 1;
            if (n_ + PAD * 2 <= free || (last && n_ + PAD * 2 - free < 260)) { over = n_; if (last) spill = Math.max(spill, n_ + PAD * 2 - free); } else lines = wrapText(t, f, z, room);
          }
          const tall = k.turn ? (k.turn === 90 || k.turn === 180 ? n_ + 6 : n_ * 0.75 + z) : lines.length * line + 2;
          set.set(key, { lines, k, f, z, side, line, w, room, over, tall });
          if (!m || m.e.r === m.s.r) h = Math.max(h, tall);
        }
        high[r] = h;
      }
      const Y = new Float64Array(R + 2); for (let r = 0; r <= R; r++) Y[r + 1] = Y[r] + high[r];
      // pages
      const full = X[C + 1] + spill, A = L?.letter ? [816, 1056] : [794, 1123], M = 38, roomFor = land => (land ? A[1] : A[0]) - M * 2;
      let land = L?.way === 'landscape' || L?.way !== 'portrait' && full > roomFor(false) * 1.12, k = Math.min(1, roomFor(land) / full); if (!L?.fit) k = Math.max(k, 0.6); else k = Math.max(k, 0.3);
      const W = land ? A[1] : A[0], H = land ? A[0] : A[1], groups = []; let start = 0;
      for (let c = 0; c <= C; c++) if (c > start && (X[c + 1] - X[start]) * k > W - M * 2 + 1) { groups.push([start, c - 1]); start = c; } groups.push([start, C]);
      const head = (L?.head && L.head[1] < R ? L.head : null) || (auto && R > 30 ? [0, 0] : null), headH = head ? Y[head[1] + 1] - Y[head[0]] : 0, TOP = M + 22, deep = (H - TOP - M) / k, pages = [];
      let page = { from: 0, rows: [], h: 0 };
      const next = () => { if (page.rows.length) pages.push(page); page = { rows: [], h: head && pages.length ? headH : 0, head: head && pages.length > 0 }; };
      for (let r = 0; r <= R; r++) {
        let h = high[r]; if (!h) continue;
        if (page.h + h > deep && page.rows.length) next();
        if (h > deep - page.h) { // taller than a page: carry on over the next ones
          const unit = Math.max(8, ...Array.from({ length: C + 1 }, (_, c) => set.get(r * 16384 + c)?.line || 0)); let done_ = 0;
          while (h - done_ > 0.5) { const part = Math.min(h - done_, Math.max(unit, Math.floor((deep - page.h) / unit) * unit)); page.rows.push({ r, y: page.h, h: part, skip: done_ }); page.h += part; done_ += part; if (h - done_ > 0.5) next(); }
          continue;
        }
        page.rows.push({ r, y: page.h, h, skip: 0 }); page.h += h;
      }
      next();
      const plainGrid = !bordered || L?.grid, title = faceOf({ name: 'Arial', bold: true }), small = faceOf({ name: 'Arial' }), total = pages.length * groups.length, sheets = [];
      for (const [gi, [c0, c1]] of groups.entries()) for (const [pi, p] of pages.entries()) {
        const s = paper.sheet(W, H), rows = p.head ? [...Array.from({ length: head[1] - head[0] + 1 }, (_, q) => ({ r: head[0] + q, y: Y[head[0] + q] - Y[head[0]], h: high[head[0] + q], skip: 0 })), ...p.rows] : p.rows; sheets.push({ s, p, c0, c1 });
        s.text(name, M, M + 6, 13, title, [60, 66, 80]); if (total > 1) { const t = `Page ${gi * pages.length + pi + 1} of ${total}`; s.text(t, W - M - textWide(t, small, 11), M + 6, 11, small, [130, 136, 150]); }
        s.save(); s.matrix(k, 0, 0, k, M - X[c0] * k, TOP);
        const box = (r, c) => { const m = merged.get(r * 16384 + c); return [X[c], X[(m ? Math.min(C, m.e.c) : c) + 1] - X[c], m && m.e.r > m.s.r ? Y[Math.min(R, m.e.r) + 1] - Y[r] : 0]; };
        const right = X[c1 + 1], bottom = p.h;
        for (const q of rows) for (let c = c0; c <= c1; c++) { // fills
          const key = q.r * 16384 + c, m = covered.get(key), f = lookOf(m ? m.s.r : q.r, m ? m.s.c : c).fill; if (f && wide[c]) s.rect(X[c], q.y, wide[c] + 0.4, q.h + 0.4, f);
        }
        for (const q of rows) for (let c = c0; c <= c1; c++) { // lines
          if (!wide[c]) continue; const key = q.r * 16384 + c, m = covered.get(key) || merged.get(key), b = lookOf(q.r, c).border, x = X[c], x1 = x + wide[c], y1 = q.y + q.h, grid = [212, 216, 223];
          const over = set.get(key)?.over, below = !m || q.r === Math.min(R, m.e.r), side = !m || c === Math.min(C, m.e.c);
          if (plainGrid) { if (below) s.line(x, y1, x1, y1, grid, 0.6); if (side && !over && !(c < c1 && !say(q.r, c) && [...Array(Math.min(c, 12)).keys()].some(d => { const o = set.get(key - d - 1); return o?.over && X[c - d - 1] + o.over + 6 > x1; }))) s.line(x1, q.y, x1, y1, grid, 0.6); if (c === c0) s.line(x, q.y, x, y1, grid, 0.6); if (q === rows[0]) s.line(x, q.y, x1, q.y, grid, 0.6); }
          if (b) { if (b.top && (!m || q.r === m.s.r)) s.line(x, q.y, x1, q.y, b.top.c, b.top.w, b.top.dash); if (b.bottom && below) s.line(x, y1, x1, y1, b.bottom.c, b.bottom.w, b.bottom.dash); if (b.left && (!m || c === m.s.c)) s.line(x, q.y, x, y1, b.left.c, b.left.w, b.left.dash); if (b.right && side) s.line(x1, q.y, x1, y1, b.right.c, b.right.w, b.right.dash); }
        }
        for (const q of rows) for (let c = c0; c <= c1; c++) { // words
          const e = set.get(q.r * 16384 + c); if (!e) continue; const [x, w, mh] = box(q.r, c), h = mh || high[q.r], { k: a, f, z, line } = e, all = e.lines.length * line, split = q.h < high[q.r] - 0.5;
          if (a.turn && a.turn !== 255) { const deg = a.turn > 90 ? a.turn - 90 : -a.turn, t = e.lines.join(' '), n_ = textWide(t, f, z); s.save(); s.turn(x, q.y, w, h, deg); s.text(t, x + w / 2 - n_ / 2, q.y + h / 2 + z * 0.34, z, f, a.font.colour); s.restore(); continue; }
          const y0 = split || a.down === 'top' ? 1 : a.down === 'center' ? Math.max(1, (h - all) / 2) : Math.max(1, h - all - 1);
          for (const [i_, t] of e.lines.entries()) {
            const at = y0 + i_ * line; if (split && (at - 1 < q.skip - 0.5 || at - 1 >= q.skip + q.h - 1)) continue; if (!t) continue;
            const n_ = textWide(t, f, z), pad = PAD + a.indent * 9 || PAD, left = e.side === 'right' ? x + w - pad - n_ : /center/i.test(e.side) ? x + (w - n_) / 2 : x + pad, y = q.y + at - q.skip + line * 0.8;
            s.text(t, left, y, z, f, a.font.colour);
            if (a.font.under) s.line(left, y + z * 0.12, left + n_, y + z * 0.12, a.font.colour, z / 16); if (a.font.strike) s.line(left, y - z * 0.28, left + n_, y - z * 0.28, a.font.colour, z / 16);
          }
          const url = data[q.r][c].l?.Target; if (url && /^(https?|mailto):/i.test(url)) s.link(M + (x - X[c0]) * k, TOP + q.y * k, w * k, q.h * k, url);
        }
        s.restore();
        if (sheets.length % 25 === 0) await step(n + sheets.length / total, list.length);
      }
      // pictures, shapes and charts
      if (arts.length) {
        view ||= await layoutFrame(new Set(['Calibri', 'Arial']));
        const pics = {}; await Promise.all(Object.entries(ar).filter(([, v]) => !v.far && /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(v.path)).map(async ([id, v]) => { pics[id] = await looks.picture(v.path); }));
        const x = { theme: looks.theme, map: PLAIN_MAP, number: 1, xml: looks.xml, defaults: null, masterText: null, lost: () => { lost++; }, diagram: () => null, rel: (id, url, part) => url || part ? ar[id]?.path : pics[id] || null, holders: () => [] };
        for (const q of arts) {
          if (!q.from) { lost++; continue; }
          const [r, c, dy, dx] = cellAt(q.from), px = (X[Math.min(c, C)] ?? 0) + dx, py = Y[Math.min(r, R)] + dy; let w = num(q.ext, 'cx') / EMU, h = num(q.ext, 'cy') / EMU;
          if (q.to) { const [r1, c1, ey, ex] = cellAt(q.to); w = X[Math.min(c1, C)] + ex - px; h = Y[Math.min(r1, R)] + ey - py; }
          const spot = sheets.find(({ p, c0, c1 }) => c >= c0 && c <= c1 && p.rows.some(o => o.r >= Math.min(r, R))); if (!spot || w < 2 || h < 2) continue;
          const o = spot.p.rows.find(o => o.r >= Math.min(r, R)), y = Math.max(0, Math.min(o.y + (o.r === r ? dy : 0), Math.max(0, deep - h))), root_ = el('div', { style: `position:absolute;left:0;top:0;width:${w}px;height:${h}px` });
          view.d.body.replaceChildren(root_); try { await drawing(q.body, root_, x, b => ({ ...b, x: 0, y: 0, w, h })); } catch { lost++; continue; }
          const s = spot.s; s.save(); s.matrix(k, 0, 0, k, M + (px - X[spot.c0]) * k, TOP + y * k); tracePage(root_, view.w, () => ({ sheet: s, dx: 0, dy: 0 })); s.restore(); await Promise.all(s.waits);
        }
      }
      shown.push(name); await step(n + 1, list.length);
    }
    if (!shown.length) throw new Problem('This spreadsheet is empty.');
    const notes = [plural(paper.sheets.length, 'page'), lost ? `${plural(lost, 'picture or chart', 'pictures or charts')} couldn’t be shown` : '', paper.pictured ? 'Words in some scripts were added as pictures' : ''].filter(Boolean).join(' · ');
    return [make(`${stem(file.name)}.pdf`, await paper.finish(), notes)];
  } finally { view?.close(); }
}
