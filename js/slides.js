'use strict';
/* PowerPoint to PDF. Reads the slides' XML, lays the text out with the browser, and draws shapes, pictures, tables and charts.
   Word's drawn shapes use the same XML, so word.js borrows drawing() from here. */

const EMU = 9525; // per CSS pixel
const kid = (n, ...names) => { for (const k of names) { if (!n) return null; let f = null; for (const c of n.children) if (c.localName === k) { f = c; break; } n = f; } return n; };
const kidsOf = (n, name) => n ? [...n.children].filter(c => !name || c.localName === name) : [];
const num = (n, k, or = 0) => { const v = n?.getAttribute(k); return v === null || v === undefined || v === '' ? or : +v; };
const PRESET = { black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', gray: '808080', grey: '808080', orange: 'ffa500', purple: '800080', darkBlue: '00008b', darkRed: '8b0000', darkGreen: '006400', lightGray: 'd3d3d3', ltGray: 'd3d3d3', dkGray: 'a9a9a9', navy: '000080', teal: '008080', cyan: '00ffff', magenta: 'ff00ff', silver: 'c0c0c0', lime: '00ff00', maroon: '800000', olive: '808000', brown: 'a52a2a', pink: 'ffc0cb', gold: 'ffd700' };
const hexRgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));

/* ---------- colours, fills and lines ---------- */
function colourOf(n, x, own) { // n holds a colour element
  const c = [...(n?.children || [])].find(e => /Clr$/.test(e.localName)); if (!c) return null;
  let v;
  if (c.localName === 'srgbClr') v = hexRgb(c.getAttribute('val'));
  else if (c.localName === 'sysClr') v = hexRgb(c.getAttribute('lastClr') || (/text/i.test(c.getAttribute('val')) ? '000000' : 'ffffff'));
  else if (c.localName === 'prstClr') v = hexRgb(PRESET[c.getAttribute('val')] || '808080');
  else if (c.localName === 'scrgbClr') v = ['r', 'g', 'b'].map(k => 255 * Math.pow(num(c, k) / 1e5, 1 / 2.2));
  else if (c.localName === 'hslClr') v = fromHsl(num(c, 'hue') / 21600000, num(c, 'sat') / 1e5, num(c, 'lum') / 1e5);
  else { const k = c.getAttribute('val'); if (k === 'phClr') v = own ? own.slice(0, 3) : [128, 128, 128]; else v = hexRgb(x.theme.colours[x.map[k] || k] || '000000'); }
  let a = 1;
  for (const m of c.children) {
    const p = num(m, 'val') / 1e5;
    if (m.localName === 'alpha') a = p;
    else if (m.localName === 'shade') v = v.map(q => q * p + 0 * (1 - p));
    else if (m.localName === 'tint') v = v.map(q => 255 - (255 - q) * p);
    else if (/^(lum|sat|hue)(Mod|Off)$/.test(m.localName)) { const h = toHsl(v), i = { hue: 0, sat: 1, lum: 2 }[m.localName.slice(0, 3)]; h[i] = m.localName.endsWith('Mod') ? h[i] * p : h[i] + (i ? p : num(m, 'val') / 21600000); v = fromHsl(h[0], Math.min(1, Math.max(0, h[1])), Math.min(1, Math.max(0, h[2]))); }
  }
  return [...v.map(q => Math.min(255, Math.max(0, q))), a];
}
function toHsl([r, g, b]) { r /= 255; g /= 255; b /= 255; const a = Math.max(r, g, b), z = Math.min(r, g, b), l = (a + z) / 2, d = a - z; if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)), h = a === r ? ((g - b) / d + 6) % 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h / 6, s, l]; }
function fromHsl(h, s, l) { h = ((h % 1) + 1) % 1 * 6; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(h % 2 - 1)), m = l - c / 2, [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6]; return [r, g, b].map(v => (v + m) * 255); }

/* undefined: nothing said; null: no fill; otherwise {colour} | {stops, angle, round} | {image, crop} */
function fillOf(n, x, own) {
  for (const f of n?.children || []) {
    if (f.localName === 'noFill') return null;
    if (f.localName === 'solidFill') { const c = colourOf(f, x, own); return c ? { colour: c } : null; }
    if (f.localName === 'gradFill') { const stops = kidsOf(kid(f, 'gsLst'), 'gs').map(g => [num(g, 'pos') / 1e5, colourOf(g, x, own)]).filter(g => g[1]).sort((a, b) => a[0] - b[0]); return stops.length ? { stops, angle: num(kid(f, 'lin'), 'ang') / 6e4, round: !!kid(f, 'path') } : null; }
    if (f.localName === 'pattFill') { const c = colourOf(kid(f, 'fgClr'), x, own), b = colourOf(kid(f, 'bgClr'), x, own); return c && b ? { colour: c.map((v, i) => i < 3 ? (v + 2 * b[i]) / 3 : v) } : null; }
    if (f.localName === 'blipFill') { const id = kid(f, 'blip')?.getAttribute('r:embed'); return id ? { image: x.rel(id), crop: cropOf(f), tile: !!kid(f, 'tile') } : null; }
    if (f.localName === 'grpFill') return x.groupFill;
  }
  return undefined;
}
const cropOf = f => { const s = kid(f, 'srcRect'); const c = ['l', 't', 'r', 'b'].map(k => num(s, k) / 1e5); return c.some(Boolean) ? c : null; };
const themed = (list, idx, x, own) => { const f = list?.children[idx - 1]; if (!f) return own ? { colour: own } : undefined; const w = f.ownerDocument.createElementNS(f.namespaceURI, 'w'); w.append(f.cloneNode(true)); return fillOf(w, x, own); };
const DASH = { dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dot: [1, 3], sysDot: [1, 1], dashDot: [4, 3, 1, 3], lgDashDot: [8, 3, 1, 3] };
function lineOf(ln, x, ref) {
  const idx = num(ref, 'idx'), own = ref ? colourOf(ref, x) : null, base = idx ? x.theme.lines?.children[idx - 1] : null;
  let f = fillOf(ln, x, own); if (f === undefined) f = base ? fillOf(base, x, own) || (own && { colour: own }) : undefined;
  if (!f) return null;
  const width = (num(ln, 'w') || num(base, 'w') || 9525) / EMU, d = kid(ln, 'prstDash')?.getAttribute('val');
  const tip = k => { const t = kid(ln, k)?.getAttribute('type'); return t && t !== 'none' ? t : null; };
  return { colour: f.colour || f.stops?.[0][1] || [0, 0, 0], width, dash: DASH[d]?.map(v => v * Math.max(1, width)), head: tip('headEnd'), tail: tip('tailEnd') };
}

/* ---------- outlines ---------- */
class Pen {
  constructor() { this.s = []; }
  m(x, y) { this.s.push(`${N3(x)} ${N3(y)} m`); this.p = [x, y]; return this; }
  l(x, y) { this.s.push(`${N3(x)} ${N3(y)} l`); this.p = [x, y]; return this; }
  c(a, b, c, d, x, y) { this.s.push([a, b, c, d, x, y].map(N3).join(' ') + ' c'); this.p = [x, y]; return this; }
  z() { this.s.push('h'); return this; }
  poly(pts) { pts.forEach((p, i) => i ? this.l(...p) : this.m(...p)); return this.z(); }
  arc(rx, ry, from, sweep) { // degrees, from the current point, as PowerPoint does
    const cx = this.p[0] - rx * Math.cos(from * Math.PI / 180), cy = this.p[1] - ry * Math.sin(from * Math.PI / 180), n = Math.max(1, Math.ceil(Math.abs(sweep) / 90)), d = sweep / n * Math.PI / 180, k = 4 / 3 * Math.tan(d / 4);
    for (let i = 0, a = from * Math.PI / 180; i < n; i++, a += d) { const b = a + d; this.c(cx + rx * (Math.cos(a) - k * Math.sin(a)), cy + ry * (Math.sin(a) + k * Math.cos(a)), cx + rx * (Math.cos(b) + k * Math.sin(b)), cy + ry * (Math.sin(b) - k * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b)); }
    return this;
  }
  oval(x, y, w, h) { this.m(x + w, y + h / 2); return this.arc(w / 2, h / 2, 0, 360).z(); }
  toString() { return this.s.join(' '); }
}
function outline(name, w, h, adj) { // returns {d, open}
  const p = new Pen(), a = (i, or) => (adj[i] ?? or) / 1e5, s = Math.min(w, h), poly = pts => ({ d: p.poly(pts) }), star = (n, r) => poly(Array.from({ length: n * 2 }, (_, i) => { const t = -Math.PI / 2 + i * Math.PI / n, k = i % 2 ? r : 1; return [w / 2 + w / 2 * k * Math.cos(t), h / 2 + h / 2 * k * Math.sin(t)]; }));
  const round = (r, on = [1, 1, 1, 1]) => { const q = on.map(v => v ? Math.min(r, w / 2, h / 2) : 0); p.m(0, q[0]); if (q[0]) p.arc(q[0], q[0], 180, 90); p.l(w - q[1], 0); if (q[1]) p.arc(q[1], q[1], 270, 90); p.l(w, h - q[2]); if (q[2]) p.arc(q[2], q[2], 0, 90); p.l(q[3], h); if (q[3]) p.arc(q[3], q[3], 90, 90); return { d: p.z() }; };
  const arrow = () => { const t = h * (1 - a(0, 50000)) / 2, x = w - Math.min(w, s * a(1, 50000)); return [[0, t], [x, t], [x, 0], [w, h / 2], [x, h], [x, h - t], [0, h - t]]; };
  switch (name) {
    case 'ellipse': case 'flowChartConnector': case 'oval': case 'cloud': case 'smileyFace': return { d: p.oval(0, 0, w, h) };
    case 'roundRect': case 'flowChartAlternateProcess': return round(s * a(0, 16667));
    case 'flowChartTerminator': return round(s / 2);
    case 'round1Rect': return round(s * a(0, 16667), [0, 1, 0, 0]);
    case 'round2SameRect': return round(s * a(0, 16667), [1, 1, 0, 0]);
    case 'round2DiagRect': return round(s * a(0, 16667), [1, 0, 1, 0]);
    case 'snip1Rect': { const c = s * a(0, 16667); return poly([[0, 0], [w - c, 0], [w, c], [w, h], [0, h]]); }
    case 'triangle': case 'flowChartExtract': return poly([[w * a(0, 50000), 0], [w, h], [0, h]]);
    case 'flowChartMerge': return poly([[0, 0], [w, 0], [w / 2, h]]);
    case 'rtTriangle': return poly([[0, 0], [w, h], [0, h]]);
    case 'diamond': case 'flowChartDecision': return poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    case 'parallelogram': case 'flowChartInputOutput': { const c = s * a(0, 25000); return poly([[c, 0], [w, 0], [w - c, h], [0, h]]); }
    case 'trapezoid': { const c = s * a(0, 25000); return poly([[c, 0], [w - c, 0], [w, h], [0, h]]); }
    case 'pentagon': return poly([[w / 2, 0], [w, h * 0.38], [w * 0.81, h], [w * 0.19, h], [0, h * 0.38]]);
    case 'hexagon': case 'flowChartPreparation': { const c = Math.min(w / 2, s * a(0, 25000)); return poly([[c, 0], [w - c, 0], [w, h / 2], [w - c, h], [c, h], [0, h / 2]]); }
    case 'octagon': { const c = s * a(0, 29289); return poly([[c, 0], [w - c, 0], [w, c], [w, h - c], [w - c, h], [c, h], [0, h - c], [0, c]]); }
    case 'star4': return star(4, 0.38); case 'star5': return star(5, 0.382); case 'star6': return star(6, 0.58); case 'star8': return star(8, 0.75); case 'star12': return star(12, 0.75); case 'star16': case 'star24': return star(16, 0.8); case 'irregularSeal1': case 'irregularSeal2': return star(11, 0.62);
    case 'rightArrow': case 'notchedRightArrow': case 'stripedRightArrow': return poly(arrow());
    case 'leftArrow': return poly(arrow().map(([x, y]) => [w - x, y]));
    case 'downArrow': case 'upArrow': { const t = w * (1 - a(0, 50000)) / 2, y = h - Math.min(h, s * a(1, 50000)), q = [[t, 0], [t, y], [0, y], [w / 2, h], [w, y], [w - t, y], [w - t, 0]]; return poly(name === 'upArrow' ? q.map(([x, v]) => [x, h - v]) : q); }
    case 'leftRightArrow': { const t = h * (1 - a(0, 50000)) / 2, x = Math.min(w / 2, s * a(1, 50000)); return poly([[0, h / 2], [x, 0], [x, t], [w - x, t], [w - x, 0], [w, h / 2], [w - x, h], [w - x, h - t], [x, h - t], [x, h]]); }
    case 'upDownArrow': { const t = w * (1 - a(0, 50000)) / 2, y = Math.min(h / 2, s * a(1, 50000)); return poly([[w / 2, 0], [w, y], [w - t, y], [w - t, h - y], [w, h - y], [w / 2, h], [0, h - y], [t, h - y], [t, y], [0, y]]); }
    case 'chevron': { const c = Math.min(w, s * a(0, 50000)); return poly([[0, 0], [w - c, 0], [w, h / 2], [w - c, h], [0, h], [c, h / 2]]); }
    case 'homePlate': { const c = Math.min(w, s * a(0, 50000)); return poly([[0, 0], [w - c, 0], [w, h / 2], [w - c, h], [0, h]]); }
    case 'plus': case 'mathPlus': { const c = s * a(0, 25000); return poly([[c, 0], [w - c, 0], [w - c, c], [w, c], [w, h - c], [w - c, h - c], [w - c, h], [c, h], [c, h - c], [0, h - c], [0, c], [c, c]]); }
    case 'wedgeRectCallout': case 'wedgeRoundRectCallout': case 'wedgeEllipseCallout': { const x = w / 2 + w * a(0, -20833), y = h / 2 + h * a(1, 62500), side = Math.abs(y - h / 2) / h > Math.abs(x - w / 2) / w; if (side) { const e = y > h / 2 ? h : 0, l = x < w / 2 ? w * 0.17 : w * 0.58, r = l + w * 0.25; return poly(e ? [[0, 0], [w, 0], [w, h], [r, h], [x, y], [l, h], [0, h]] : [[0, 0], [l, 0], [x, y], [r, 0], [w, 0], [w, h], [0, h]]); } const e = x > w / 2, t = y < h / 2 ? h * 0.17 : h * 0.58, b = t + h * 0.25; return poly(e ? [[0, 0], [w, 0], [w, t], [x, y], [w, b], [w, h], [0, h]] : [[0, 0], [w, 0], [w, h], [0, h], [0, b], [x, y], [0, t]]); }
    case 'donut': { const c = s * a(0, 25000); p.oval(0, 0, w, h); p.m(w - c, h / 2).arc(w / 2 - c, h / 2 - c, 0, -360).z(); return { d: p }; }
    case 'can': case 'flowChartMagneticDisk': { const r = Math.min(h / 2, s * a(0, 25000) / 2); p.m(0, r).arc(w / 2, r, 180, 180).l(w, h - r).arc(w / 2, r, 0, 180).z(); p.m(w, r).arc(w / 2, r, 0, 180); return { d: p }; }
    case 'line': case 'straightConnector1': case 'lineInv': p.m(0, name === 'lineInv' ? h : 0).l(w, name === 'lineInv' ? 0 : h); return { d: p, open: true, ends: [[0, 0, w, h], [w, h, 0, 0]] };
    case 'bentConnector2': p.m(0, 0).l(w, 0).l(w, h); return { d: p, open: true, ends: [[0, 0, w, 0], [w, h, w, 0]] };
    case 'bentConnector3': case 'bentConnector4': case 'bentConnector5': { const x = w * a(0, 50000); p.m(0, 0).l(x, 0).l(x, h).l(w, h); return { d: p, open: true, ends: [[0, 0, x || 1, 0], [w, h, x === w ? x - 1 : x, h]] }; }
    case 'curvedConnector2': case 'curvedConnector3': case 'curvedConnector4': { const x = w * a(0, 50000); p.m(0, 0).c(x, 0, x, h, w, h); return { d: p, open: true, ends: [[0, 0, x || 1, 0], [w, h, x === w ? x - 1 : x, h]] }; }
    case 'arc': { const f = (adj[0] ?? 16200000) / 6e4, t = (adj[1] ?? 0) / 6e4; p.m(w / 2 + w / 2 * Math.cos(f * Math.PI / 180), h / 2 + h / 2 * Math.sin(f * Math.PI / 180)).arc(w / 2, h / 2, f, ((t - f) % 360 + 360) % 360); return { d: p, open: true }; }
    case 'leftBracket': p.m(w, 0).arc(w, Math.min(h / 2, s * a(0, 8333)), 270, -90).l(0, h - Math.min(h / 2, s * a(0, 8333))).arc(w, Math.min(h / 2, s * a(0, 8333)), 180, -90); return { d: p, open: true };
    case 'rightBracket': p.m(0, 0).arc(w, Math.min(h / 2, s * a(0, 8333)), 270, 90).l(w, h - Math.min(h / 2, s * a(0, 8333))).arc(w, Math.min(h / 2, s * a(0, 8333)), 0, 90); return { d: p, open: true };
    case 'leftBrace': case 'rightBrace': { const r = Math.min(h / 4, s * a(0, 8333)), y = h * a(1, 50000), X = v => name === 'leftBrace' ? v : w - v; p.m(X(w), 0).c(X(w / 2), 0, X(w / 2), 0, X(w / 2), r).l(X(w / 2), y - r).c(X(w / 2), y, X(w / 2), y, X(0), y).c(X(w / 2), y, X(w / 2), y, X(w / 2), y + r).l(X(w / 2), h - r).c(X(w / 2), h, X(w / 2), h, X(w), h); return { d: p, open: true }; }
    default: return poly([[0, 0], [w, 0], [w, h], [0, h]]);
  }
}
function freeform(g, w, h) {
  const out = [];
  for (const path of kidsOf(kid(g, 'pathLst'), 'path')) {
    const p = new Pen(), kx = w / (num(path, 'w') || w * EMU), ky = h / (num(path, 'h') || h * EMU), env = { l: 0, t: 0, r: num(path, 'w'), b: num(path, 'h'), w: num(path, 'w'), h: num(path, 'h') };
    const val = s => Number.isFinite(+s) ? +s : env[s] ?? 0, pt = n => [val(n.getAttribute('x')) * kx, val(n.getAttribute('y')) * ky];
    for (const c of path.children) {
      const q = kidsOf(c, 'pt').map(pt);
      if (c.localName === 'moveTo') p.m(...q[0]); else if (c.localName === 'lnTo') p.l(...q[0]); else if (c.localName === 'close') p.z();
      else if (c.localName === 'cubicBezTo' && q.length === 3) p.c(...q.flat());
      else if (c.localName === 'quadBezTo' && q.length === 2) { const [a, b] = p.p; p.c(a + 2 / 3 * (q[0][0] - a), b + 2 / 3 * (q[0][1] - b), q[1][0] + 2 / 3 * (q[0][0] - q[1][0]), q[1][1] + 2 / 3 * (q[0][1] - q[1][1]), ...q[1]); }
      else if (c.localName === 'arcTo') p.arc(val(c.getAttribute('wR')) * kx, val(c.getAttribute('hR')) * ky, val(c.getAttribute('stAng')) / 6e4, val(c.getAttribute('swAng')) / 6e4);
    }
    if (p.s.length) out.push({ d: p, open: !p.s.includes('h'), nofill: path.getAttribute('fill') === 'none', noline: path.getAttribute('stroke') === '0' });
  }
  return out;
}
const washes = new Map();
function wash(f, w, h) { // a gradient, as a small picture
  const key = JSON.stringify(f) + Math.round(w) + 'x' + Math.round(h); if (washes.has(key)) return washes.get(key);
  const k = Math.min(1, 400 / Math.max(w, h)), c = el('canvas', { width: Math.max(2, Math.round(w * k)), height: Math.max(2, Math.round(h * k)) }), g = c.getContext('2d'), W = c.width, H = c.height, a = f.angle * Math.PI / 180, r = Math.abs(W / 2 * Math.cos(a)) + Math.abs(H / 2 * Math.sin(a));
  const q = f.round ? g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2) : g.createLinearGradient(W / 2 - r * Math.cos(a), H / 2 - r * Math.sin(a), W / 2 + r * Math.cos(a), H / 2 + r * Math.sin(a));
  for (const [at, col] of f.stops) q.addColorStop(Math.min(1, Math.max(0, at)), `rgba(${col.slice(0, 3).map(Math.round)},${col[3]})`);
  g.fillStyle = q; g.fillRect(0, 0, W, H); if (washes.size > 200) washes.clear();
  const url = c.toDataURL('image/png'); washes.set(key, url); return url;
}
/* Gives an element its shape: drawn when the page is copied to the PDF. */
function shaped(e, w, h, paths, fill, line) {
  e._draw = (s, x, y, W, H) => {
    s.save(); s.matrix(W / w || 1, 0, 0, H / h || 1, x, y);
    for (const p of paths) {
      const d = String(p.d);
      if (fill && !p.nofill && !(p.open && p.ends)) {
        if (fill.colour) s.path(d, { fill: fill.colour });
        else { s.save(); s.path(d, { clip: true }); if (fill.tile) s.tiles(fill.image, w, h); else s.image(fill.image || wash(fill, w, h), 0, 0, w, h, fill.crop); s.restore(); }
      }
      if (line && !p.noline) {
        s.path(d, { line: line.colour, width: line.width, dash: line.dash });
        for (const [i, t] of [line.head, line.tail].entries()) if (t && p.ends) { const [a, b, c, q] = p.ends[i], r = Math.atan2(q - b, c - a), n = Math.max(6, line.width * 3.2), at = (l, v) => [a + l * Math.cos(r) - v * Math.sin(r), b + l * Math.sin(r) + v * Math.cos(r)]; s.path(String(t === 'oval' ? new Pen().oval(a - n / 2, b - n / 2, n, n) : new Pen().poly([[a, b], at(n, n / 2.4), at(n, -n / 2.4)])), { fill: line.colour }); }
      }
    }
    s.restore();
  };
}

/* ---------- text ---------- */
const levels = (n, i) => n ? [kid(n, 'defPPr'), kid(n, `lvl${i + 1}pPr`)].filter(Boolean) : [];
function numberAs(n, type = '') {
  const abc = v => { let s = ''; for (; v > 0; v = Math.floor((v - 1) / 26)) s = String.fromCharCode(97 + (v - 1) % 26) + s; return s; }, rom = v => [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [k, t]) => { while (v >= k) { s += t; v -= k; } return s; }, '');
  let s = /^alpha/.test(type) ? abc(n) : /^roman/.test(type) ? rom(n) : String(n); if (/Uc/.test(type)) s = s.toUpperCase();
  return /ParenBoth/.test(type) ? `(${s})` : /ParenR/.test(type) ? `${s})` : /Plain/.test(type) ? s : `${s}.`;
}
/* styles: list-style elements from the most general to the most particular */
function textBox(tx, x, styles, scale = 1, tighten = 0, colour) { // colour: the shape's own, stronger than the deck's defaults
  const weak = new Set([x.defaults, kid(x.masterText, 'otherStyle')]);
  const out = el('div', { style: 'width:100%' }), counts = {};
  const pick = (chain, get) => { for (let i = chain.length - 1; i >= 0; i--) { const v = get(chain[i]); if (v !== undefined && v !== null) return v; } };
  const attr = k => n => n.getAttribute(k) ?? undefined;
  for (const p of kidsOf(tx, 'p')) {
    const pp = kid(p, 'pPr'), lvl = num(pp, 'lvl'), soft = styles.filter(s => weak.has(s)).flatMap(s => levels(s, lvl)).length, paras = [...styles.flatMap(s => levels(s, lvl)), ...(pp ? [pp] : [])], runs0 = paras.map(q => kid(q, 'defRPr')).filter(Boolean);
    const px = (k, or) => (+(pick(paras, attr(k)) ?? or)) / EMU, gap = k => { const s = pick(paras, q => kid(q, k)); return s ? { pct: num(kid(s, 'spcPct'), 'val', NaN) / 1e5, pt: num(kid(s, 'spcPts'), 'val', NaN) / 100 } : {}; };
    const left = px('marL', 0), indent = px('indent', 0), algn = pick(paras, attr('algn')) || 'l', ln = gap('lnSpc'), before = gap('spcBef'), after = gap('spcAft');
    const look = rp => {
      const chain = rp ? [...runs0, rp] : runs0, f = pick(chain.slice(colour ? soft : 0), c => { const v = fillOf(c, x); return v === undefined ? undefined : v || { colour: [0, 0, 0, 0] }; });
      let name = pick(chain, c => kid(c, 'latin')?.getAttribute('typeface')) || '+mn-lt'; name = name.startsWith('+mj') ? x.theme.major : name.startsWith('+mn') ? x.theme.minor : name;
      const sym = kid(rp, 'sym')?.getAttribute('typeface');
      return { size: +(pick(chain, attr('sz')) || 1800) / 75 * scale, bold: /^(1|true)$/.test(pick(chain, attr('b'))), italic: /^(1|true)$/.test(pick(chain, attr('i'))), under: (pick(chain, attr('u')) || 'none') !== 'none', strike: /Strike/.test(pick(chain, attr('strike'))) && pick(chain, attr('strike')) !== 'noStrike', cap: pick(chain, attr('cap')), base: +(pick(chain, attr('baseline')) || 0), space: +(pick(chain, attr('spc')) || 0) / 75, colour: f?.colour || f?.stops?.[0][1] || colour || hexRgb(x.theme.colours[x.map.tx1 || 'dk1'] || '000000'), name: sym || name || 'Calibri', high: colourOf(kid(rp, 'highlight'), x) };
    };
    const css = c => c ? `rgba(${c.slice(0, 3).map(Math.round)},${c[3] ?? 1})` : '';
    const span = (text, l) => el('span', { style: `font:${l.italic ? 'italic ' : ''}${l.bold ? 700 : 400} ${l.size * (l.base ? 0.66 : 1)}px "${l.name.replace(/["\\]/g, '')}","Docshift Symbols",sans-serif;line-height:0;color:${css(l.colour)};${l.under ? 'text-decoration:underline;' : l.strike ? 'text-decoration:line-through;' : ''}${l.base ? `position:relative;top:${-l.base / 1e5 * l.size}px;` : ''}${l.space ? `letter-spacing:${l.space}px;` : ''}${l.cap === 'all' ? 'text-transform:uppercase;' : l.cap === 'small' ? 'font-variant-caps:small-caps;' : ''}${l.high ? `background:${css(l.high)};` : ''}` }, text);
    const items = [...p.children].filter(c => /^(r|br|fld)$/.test(c.localName)), first = look(kid(items.find(c => c.localName !== 'br') || null, 'rPr') || kid(p, 'endParaRPr')), big = Math.max(...(items.length ? items.map(c => look(kid(c, 'rPr')).size) : [first.size]));
    const high = LINE[familyOf(first.name)] || 1.2, line_ = Number.isFinite(ln.pt) ? `${ln.pt / 0.75 * scale}px` : `${big * high * ((Number.isFinite(ln.pct) ? ln.pct : 1) - tighten)}px`;
    const space = g => Number.isFinite(g.pt) ? g.pt / 0.75 * scale : Number.isFinite(g.pct) ? g.pct * big * 1.2 : 0;
    const div = el('div', { style: `white-space:pre-wrap;overflow-wrap:break-word;tab-size:96px;padding-left:${Math.max(0, left)}px;text-indent:${Math.max(indent, -left)}px;line-height:${line_};padding-top:${out.childElementCount ? space(before) : 0}px;padding-bottom:${space(after)}px;text-align:${{ ctr: 'center', r: 'right', just: 'justify', dist: 'justify' }[algn] || 'left'};font-size:${big}px` });
    const bu = pick(paras, q => kidsOf(q).find(c => /^bu(None|Char|AutoNum|Blip)$/.test(c.localName)));
    if (bu && bu.localName !== 'buNone' && items.some(c => c.localName === 'br' || c.textContent.trim())) {
      const font = pick(paras, q => kid(q, 'buFont')?.getAttribute('typeface')) || first.name, pct = pick(paras, q => { const s = kid(q, 'buSzPct'); return s ? num(s, 'val') / 1e5 : undefined; }) || 1, col = pick(paras, q => { const c = kid(q, 'buClr'); return c ? colourOf(c, x) : undefined; });
      for (const k of Object.keys(counts)) if (+k > lvl) delete counts[k];
      let t = '•';
      if (bu.localName === 'buChar') t = plainSymbols(bu.getAttribute('char') || '•', font); else if (bu.localName === 'buAutoNum') { counts[lvl] = (counts[lvl] ?? num(bu, 'startAt', 1) - 1) + 1; t = numberAs(counts[lvl], bu.getAttribute('type')); }
      const m = span(t, { ...first, size: first.size * pct, colour: col || first.colour, under: false, bold: bu.localName === 'buAutoNum' && first.bold, italic: false, base: 0, cap: '', name: bu.localName === 'buAutoNum' ? first.name : 'Arial', high: null });
      m.style.display = 'inline-block'; m.style.textIndent = '0'; m.style.lineHeight = '1'; m.style.minWidth = `${Math.max(0, Math.min(left, -indent)) || first.size * 0.6}px`; div.append(m);
    } else if (!bu || bu.localName !== 'buAutoNum') delete counts[lvl];
    for (const c of items) {
      if (c.localName === 'br') { div.append(el('br')); continue; }
      const rp = kid(c, 'rPr'), l = look(rp), link = kid(rp, 'hlinkClick')?.getAttribute('r:id'), url = link && x.rel(link, true);
      let t = kid(c, 't')?.textContent || ''; if (c.localName === 'fld' && /slidenum/.test(c.getAttribute('type'))) t = String(x.number);
      t = plainSymbols(t.replace(/\u000b/g, '\n'), l.name);
      if (url && /^(https?|mailto):/i.test(url)) { l.under = true; l.colour = hexRgb(x.theme.colours.hlink || '0563c1'); div.append(el('a', { href: url }, span(t, l))); } else div.append(span(t, l));
    }
    if (!items.length) div.append(span('\u200b', first));
    out.append(div);
  }
  return out;
}

/* ---------- shapes ---------- */
const boxOf = (n, or) => { const o = kid(n, 'off'), e = kid(n, 'ext'); return o && e ? { x: num(o, 'x') / EMU, y: num(o, 'y') / EMU, w: num(e, 'cx') / EMU, h: num(e, 'cy') / EMU, turn: num(n, 'rot') / 6e4, fh: /^(1|true)$/.test(n.getAttribute('flipH')), fv: /^(1|true)$/.test(n.getAttribute('flipV')) } : or; };
const placed = (b, extra = '') => el('div', { style: `position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;${extra}` });

/* Adds one shape, picture, group, table or chart to `to`. scale maps a group's own units to pixels. */
async function drawing(n, to, x, map = b => b, group = null) {
  const kind = n.localName;
  if (kind === 'AlternateContent') { const c = kid(n, 'Fallback') || kid(n, 'Choice'); for (const k of c?.children || []) await drawing(k, to, x, map, group); return; }
  if (kid(kid(n, 'nvSpPr') || kid(n, 'nvPicPr') || kid(n, 'nvGrpSpPr') || kid(n, 'nvCxnSpPr') || kid(n, 'nvGraphicFramePr'), 'cNvPr')?.getAttribute('hidden') === '1') return;
  if (/^(grpSp|wgp|spTree|lockedCanvas)$/.test(kind)) {
    const f = kid(n, 'grpSpPr', 'xfrm'), b = boxOf(f), o = kid(f, 'chOff'), e = kid(f, 'chExt'), fill = fillOf(kid(n, 'grpSpPr'), { ...x, groupFill: group }) ?? group;
    let inner = map, host = to;
    if (b && o && e) {
      const m = map(b), kx = num(e, 'cx') ? m.w / (num(e, 'cx') / EMU) : 1, ky = num(e, 'cy') ? m.h / (num(e, 'cy') / EMU) : 1;
      inner = q => ({ ...q, x: (q.x - num(o, 'x') / EMU) * kx, y: (q.y - num(o, 'y') / EMU) * ky, w: q.w * kx, h: q.h * ky });
      host = placed(m); if (m.turn || m.fh || m.fv) host._turn = [m.turn, m.fh, m.fv]; to.append(host);
    }
    for (const c of n.children) await drawing(c, host, x, inner, fill);
    return;
  }
  if (kind === 'graphicFrame') {
    const b = map(boxOf(kid(n, 'xfrm'), { x: 0, y: 0, w: 100, h: 100 })), data = kid(n, 'graphic', 'graphicData'), t = kid(data, 'tbl'), host = placed(b); to.append(host);
    if (t) host.append(await tableOf(t, x, b));
    else if (kid(data, 'chart')) { const f = x.rel(kid(data, 'chart').getAttribute('r:id'), false, true); if (f) await chartOf(f, host, b, x); }
    else if (kid(data, 'relIds')) { const f = x.diagram(); if (f) { const d = await x.xml(f); const tree = d && kid(d.documentElement, 'spTree'); if (tree) for (const c of tree.children) await drawing(c, host, x); } }
    else { const pic = data && tags(data, '*').find(e => e.localName === 'pic'); if (pic) await drawing(pic, to, x, () => b); }
    return;
  }
  if (!/^(sp|pic|cxnSp|wsp)$/.test(kind)) return;
  const sp = kid(n, 'spPr'), style = kid(n, 'style'), ph = kid(n, 'nvSpPr', 'nvPr', 'ph') || kid(n, 'nvPicPr', 'nvPr', 'ph'), back = ph ? x.holders(ph) : [];
  let b = boxOf(kid(sp, 'xfrm')); for (const s of back) b ||= boxOf(kid(s, 'spPr', 'xfrm')); if (!b) return; b = map(b);
  const props = [sp, ...back.map(s => kid(s, 'spPr'))].filter(Boolean), geo = props.map(p => kid(p, 'prstGeom') || kid(p, 'custGeom')).find(Boolean);
  const look = group ? { ...x, groupFill: group } : x, ref = kid(style, 'fillRef'), own = ref ? colourOf(ref, x) : null;
  let fill; for (const p of props) if (fill === undefined) fill = fillOf(p, look); if (fill === undefined && num(ref, 'idx')) fill = themed(x.theme.fills, num(ref, 'idx'), x, own);
  const ln = props.map(p => kid(p, 'ln')).find(Boolean), line = lineOf(ln, look, kid(style, 'lnRef')), w = Math.max(b.w, 0.01), h = Math.max(b.h, 0.01);
  const adj = [...kidsOf(kid(geo, 'avLst'), 'gd')].map(g => +(/val (-?\d+)/.exec(g.getAttribute('fmla'))?.[1] ?? NaN)).map(v => Number.isFinite(v) ? v : undefined);
  const paths = geo?.localName === 'custGeom' ? freeform(geo, w, h) : [outline(geo?.getAttribute('prst') || 'rect', w, h, adj)];
  if (kind === 'pic') { const bf = kid(n, 'blipFill'), id = kid(bf, 'blip')?.getAttribute('r:embed'); fill = id ? { image: x.rel(id), crop: cropOf(bf) } : fill; if (!fill?.image) { if (id) x.lost(); if (!fill?.colour) fill = null; } }
  else if (fill?.image === null) { x.lost(); fill = null; }
  if (fill || line) { const e = placed({ ...b, w, h }); shaped(e, w, h, paths, fill, line); if (b.turn || b.fh || b.fv) e._turn = [b.turn, b.fh, b.fv]; to.append(e); }
  const tx = kid(n, 'txBody'), extra = x.words?.(n);
  if (!extra && !tx?.textContent.trim()) return;
  const bodies = [kid(n, 'bodyPr') || kid(tx, 'bodyPr'), ...back.map(s => kid(s, 'txBody', 'bodyPr'))].filter(Boolean), get = (k, or) => bodies.map(q => q.getAttribute(k)).find(v => v !== null) ?? or;
  const inset = [['tIns', 45720], ['rIns', 91440], ['bIns', 45720], ['lIns', 91440]].map(([k, or]) => +get(k, or) / EMU), vert = get('vert', 'horz'), turned = /^(vert|vert270|eaVert|wordArtVert)$/.test(vert);
  const r = turned ? { x: b.x + (w - h) / 2, y: b.y + (h - w) / 2, w: h, h: w } : { ...b, w, h }, anchor = get('anchor', 't'), shape = geo?.getAttribute('prst'), pad = shape === 'ellipse' ? w * 0.146 : 0, sink = shape === 'ellipse' ? h * 0.146 : /^(right|left)Arrow$/.test(shape) ? h * (1 - (adj[0] ?? 50000) / 1e5) / 2 : 0;
  const box = placed(r, `box-sizing:border-box;display:flex;flex-direction:column;justify-content:${{ ctr: 'center', b: 'flex-end' }[anchor] || 'flex-start'};padding:${inset.map((v, i) => `${v + (i % 2 ? pad : sink)}px`).join(' ')};`);
  if (get('wrap', 'square') === 'none' && tx) { box.style.alignItems = 'center'; }
  const spin = (b.turn || 0) + (vert === 'vert270' ? 270 : turned ? 90 : 0); if (spin) box._turn = [spin, false, false];
  to.append(box);
  const fontRef = colourOf(kid(style, 'fontRef'), x);
  if (extra) { if (fontRef) box.style.color = `rgb(${fontRef.slice(0, 3).map(Math.round)})`; box.append(...extra); return; }
  const type = ph ? /^(title|ctrTitle)$/.test(ph.getAttribute('type') || '') ? 'titleStyle' : /^(dt|ftr|sldNum)$/.test(ph.getAttribute('type') || '') ? 'otherStyle' : 'bodyStyle' : 'otherStyle';
  const styles = [x.defaults, kid(x.masterText, type), ...back.slice().reverse().map(s => kid(s, 'txBody', 'lstStyle')), kid(tx, 'lstStyle')].filter(Boolean);
  const fit = bodies.map(q => kid(q, 'normAutofit') || kid(q, 'noAutofit') || kid(q, 'spAutoFit')).find(Boolean), set = (k, t) => { box.replaceChildren(textBox(tx, x, styles, k, t, fontRef)); if (get('wrap', 'square') === 'none') { box.firstChild.style.width = 'max-content'; box.style.alignItems = { center: 'center', right: 'flex-end' }[box.firstChild.firstChild?.style.textAlign] || 'flex-start'; } };
  const k = fit?.localName === 'normAutofit' ? num(fit, 'fontScale', 1e5) / 1e5 : 1; const t = fit?.localName === 'normAutofit' ? num(fit, 'lnSpcReduction') / 1e5 : 0; set(k, t);
}

async function tableOf(t, x, b) {
  const cols = kidsOf(kid(t, 'tblGrid'), 'gridCol').map(c => num(c, 'w') / EMU), pr = kid(t, 'tblPr'), id = kid(pr, 'tableStyleId')?.textContent || '', plain = /2D5ABB26|5940675A/i.test(id) || !id, on = k => /^(1|true)$/.test(pr?.getAttribute(k));
  const accent = hexRgb(x.theme.colours.accent1 || '4472c4'), css = c => `rgba(${c.slice(0, 3).map(Math.round)},${c[3] ?? 1})`, pale = k => accent.map(v => 255 - (255 - v) * k);
  const table = el('table', { style: `border-collapse:collapse;table-layout:fixed;width:${cols.reduce((a, c) => a + c, 0) || b.w}px` }, el('colgroup', {}, cols.map(c => el('col', { style: `width:${c}px` }))));
  for (const [i, tr] of kidsOf(t, 'tr').entries()) {
    const row = el('tr', { style: `height:${num(tr, 'h') / EMU}px` }); table.append(row);
    for (const [j, tc] of kidsOf(tr, 'tc').entries()) {
      if (/^(1|true)$/.test(tc.getAttribute('hMerge')) || /^(1|true)$/.test(tc.getAttribute('vMerge'))) continue;
      const p = kid(tc, 'tcPr'), head = !plain && on('firstRow') && !i, f = fillOf(p, x), bg = f === undefined ? plain ? null : head ? accent : on('bandRow') ? pale((i + (on('firstRow') ? 1 : 0)) % 2 ? 0.2 : 0.4) : pale(0.2) : f?.colour || f?.stops?.[0][1];
      const cell = el('td', { colSpan: num(tc, 'gridSpan', 1), rowSpan: num(tc, 'rowSpan', 1), style: `box-sizing:border-box;padding:${num(p, 'marT', 45720) / EMU}px ${num(p, 'marR', 91440) / EMU}px ${num(p, 'marB', 45720) / EMU}px ${num(p, 'marL', 91440) / EMU}px;vertical-align:${{ ctr: 'middle', b: 'bottom' }[p?.getAttribute('anchor')] || 'top'};${bg ? `background:${css(bg)};` : ''}` });
      for (const [k, side] of [['lnL', 'Left'], ['lnR', 'Right'], ['lnT', 'Top'], ['lnB', 'Bottom']]) { const e = kid(p, k), l = e && lineOf(e, x); cell.style[`border${side}`] = l ? `${Math.max(0.5, l.width)}px solid ${css(l.colour)}` : e && kid(e, 'noFill') ? 'none' : !plain ? '1px solid #fff' : /5940675A/i.test(id) ? '1px solid #000' : 'none'; }
      const tx = kid(tc, 'txBody'); if (tx) { const s = textBox(tx, x, [x.defaults, kid(x.masterText, 'otherStyle')].filter(Boolean), 1, 0, head ? [255, 255, 255] : null); if (head) for (const q of s.querySelectorAll('span')) q.style.fontWeight = '700'; cell.append(s); }
      row.append(cell);
    }
  }
  return table;
}

/* Bar, line, area, scatter and pie charts from the numbers saved with them. */
async function chartOf(path, host, b, x) {
  const d = await x.xml(path); if (!d) return;
  const all = tags(d, '*'), plot = all.find(e => e.localName === 'plotArea'), groups = kidsOf(plot).filter(e => /Chart$/.test(e.localName)); if (!groups.length) return x.lost();
  const points = n => { const out = []; for (const p of n ? tags(n, '*').filter(e => e.localName === 'pt') : []) out[num(p, 'idx')] = kid(p, 'v')?.textContent; return out; };
  const series = groups.flatMap(g => kidsOf(g, 'ser').map(s => ({ kind: g.localName, flat: kid(g, 'barDir')?.getAttribute('val') === 'bar', stack: /stacked/i.test(kid(g, 'grouping')?.getAttribute('val')), name: points(kid(s, 'tx'))[0] || '', cats: points(kid(s, 'cat') || kid(s, 'xVal')), vals: Array.from(points(kid(s, 'val') || kid(s, 'yVal')), v => +v || 0), own: fillOf(kid(s, 'spPr'), x)?.colour || fillOf(kid(s, 'spPr', 'ln'), x)?.colour, dots: kidsOf(s, 'dPt').map(p => [num(kid(p, 'idx'), 'val'), fillOf(kid(p, 'spPr'), x)?.colour]) })));
  const tint = i => hexRgb(x.theme.colours[`accent${i % 6 + 1}`] || '4472c4').map(v => i > 5 ? v * 0.7 : v), f = face(familyOf(x.theme.minor)), wide = (s, z) => [...s].reduce((n, c) => n + f.wide(f.map.get(c.codePointAt(0)) || 0), 0) * z, ink = [70, 75, 85];
  const title = all.filter(e => e.localName === 'title' && e.parentNode.localName === 'chart').flatMap(t => tags(t, '*').filter(e => e.localName === 't')).map(t => t.textContent).join(''), legend = all.some(e => e.localName === 'legend');
  host._draw = (s, X, Y, W, H) => {
    const z = Math.max(8, Math.min(16, H / 22)), words = (t, a, c, at = 0) => { const w = wide(t, z); s.text(t, a - w * at, c, z, f, ink); }; let top = Y + 6, low = Y + H - 6;
    if (title) { const w = wide(title, z * 1.3); s.text(title, X + W / 2 - w / 2, top + z * 1.3, z * 1.3, f, ink); top += z * 2; }
    const pie = /pie|doughnut/i.test(series[0].kind), keys = pie ? series[0].cats.map((c, i) => [c || '', series[0].dots.find(q => q[0] === i)?.[1] || tint(i)]) : series.map((q, i) => [q.name, q.own || tint(i)]);
    if (legend && keys.length) { let lx = X + W / 2 - keys.reduce((n, [k]) => n + wide(k, z) + z * 2, 0) / 2; for (const [k, c] of keys) { s.rect(lx, low - z * 0.8, z * 0.7, z * 0.7, c); words(k, lx + z, low - z * 0.15); lx += wide(k, z) + z * 2; } low -= z * 1.8; }
    if (pie) { const v = series[0].vals, sum = v.reduce((a, c) => a + Math.abs(c), 0) || 1, r = Math.min(W, low - top) / 2 * 0.92, cx = X + W / 2, cy = (top + low) / 2; let a = -90; v.forEach((q, i) => { const sw = Math.abs(q) / sum * 360, p = new Pen(); p.m(cx, cy).l(cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)).arc(r, r, a, sw).z(); s.path(String(p), { fill: keys[i]?.[1] || tint(i), line: [255, 255, 255], width: 1 }); if (sw > 14) { const t = `${Math.round(sw / 3.6)}%`, m = (a + sw / 2) * Math.PI / 180, w = wide(t, z); s.text(t, cx + r * 0.65 * Math.cos(m) - w / 2, cy + r * 0.65 * Math.sin(m) + z / 3, z, f, [255, 255, 255]); } a += sw; }); if (/doughnut/i.test(series[0].kind)) s.path(String(new Pen().oval(cx - r / 2, cy - r / 2, r, r)), { fill: [255, 255, 255] }); return; }
    const n = Math.max(1, ...series.map(q => q.vals.length)), stack = series.some(q => q.stack), flat = series[0].flat, sums = Array.from({ length: n }, (_, i) => stack ? series.reduce((a, q) => a + Math.max(0, q.vals[i] || 0), 0) : Math.max(...series.map(q => q.vals[i] || 0)));
    const most = Math.max(0, ...sums), least = Math.min(0, ...series.flatMap(q => q.vals)), raw = (most - least || 1) / 5, mag = 10 ** Math.floor(Math.log10(raw)), stepBy = [1, 2, 2.5, 5, 10].find(k => k * mag >= raw) * mag, max = Math.ceil(most / stepBy) * stepBy || stepBy, min = Math.floor(least / stepBy) * stepBy;
    const say = v => +v.toFixed(6) + '', cats = series.find(q => q.cats.length)?.cats || [], catW = Math.min(W * 0.35, Math.max(...cats.map(c => wide(c || '', z)), 10)), valW = Math.max(wide(say(max), z), wide(say(min), z));
    const L = X + (flat ? catW : valW) + z, R = X + W - z, B = low - z * 1.6, T = top + z / 2, place = v => flat ? L + (v - min) / (max - min) * (R - L) : B - (v - min) / (max - min) * (B - T);
    for (let v = min; v <= max + stepBy / 2; v += stepBy) { const q = place(v); if (flat) { s.line(q, T, q, B, [217, 217, 217], 0.7); words(say(v), q, B + z * 1.2, 0.5); } else { s.line(L, q, R, q, [217, 217, 217], 0.7); words(say(v), L - z / 2, q + z / 3, 1); } }
    const slot = (flat ? B - T : R - L) / n, bars = series.filter(q => q.kind.startsWith('bar')), each = Math.ceil(n * (flat ? z * 1.2 : catW + z) / (flat ? B - T : R - L));
    for (let i = 0; i < n; i++) if (cats[i] && i % each === 0) { let t = cats[i]; while (t.length > 3 && wide(t, z) > (flat ? catW : slot * each * 1.1)) t = t.slice(0, -2) + '…'; if (flat) words(t, L - z / 2, B - slot * (i + 0.5) + z / 3, 1); else words(t, L + slot * (i + 0.5), B + z * 1.2, 0.5); }
    const base = Array(n).fill(0);
    series.forEach((q, k) => {
      const c = q.own || tint(k), at = i => L + slot * (i + 0.5);
      if (q.kind.startsWith('bar')) { const m = q.stack ? 1 : bars.length, thick = slot * 0.7 / m, j = q.stack ? 0 : bars.indexOf(q); q.vals.forEach((v, i) => { const from = q.stack ? base[i] : 0, a = place(from), e = place(from + v), o = slot * i + slot * 0.15 + thick * j; if (q.stack) base[i] += v; const col = q.dots.find(p => p[0] === i)?.[1] || c; if (flat) s.rect(Math.min(a, e), B - o - thick, Math.abs(e - a), thick, col); else s.rect(L + o, Math.min(a, e), thick, Math.abs(e - a), col); }); }
      else { const p = q.vals.map((v, i) => [at(i), place(v)]), d = p.map((v, i) => `${N3(v[0])} ${N3(v[1])} ${i ? 'l' : 'm'}`).join(' '); if (!p.length) return; if (q.kind.startsWith('area')) s.path(`${d} ${N3(p.at(-1)[0])} ${N3(place(0))} l ${N3(p[0][0])} ${N3(place(0))} l h`, { fill: [...c.slice(0, 3), 0.7] }); else { if (!q.kind.startsWith('scatter')) s.path(d, { line: c, width: 2 }); if (n < 40) for (const v of p) s.path(String(new Pen().oval(v[0] - 2.5, v[1] - 2.5, 5, 5)), { fill: c }); } }
    });
  };
}

/* ---------- the deck ---------- */
function themeOf(d) {
  const one = k => d && tags(d, '*').find(e => e.localName === k), c = {}, scheme = one('clrScheme');
  for (const k of scheme?.children || []) { const v = k.firstElementChild; c[k.localName] = v?.getAttribute('lastClr') || v?.getAttribute('val') || '000000'; }
  const font = k => kid(one(k), 'latin')?.getAttribute('typeface') || 'Calibri';
  return { colours: c, major: font('majorFont'), minor: font('minorFont'), fills: one('fillStyleLst'), grounds: one('bgFillStyleLst'), lines: one('lnStyleLst') };
}
const PLAIN_MAP = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };

/* Opens an Office file's parts: xml(path), and rels(path) giving id → {path or url, type}. */
function officeParts(z) {
  const seen = {}, xml = p => seen[p] ||= z.file(p) ? z.file(p).async('string').then(xmlDoc) : Promise.resolve(null);
  const rels = async p => { const i = p.lastIndexOf('/'), d = await xml(`${p.slice(0, i)}/_rels/${p.slice(i + 1)}.rels`), out = {}; for (const r of d ? tags(d, 'Relationship') : []) { const t = r.getAttribute('Target') || '', far = r.getAttribute('TargetMode') === 'External'; let path = t; if (!far) { const parts = t.startsWith('/') ? [] : p.slice(0, i).split('/'); for (const s of t.replace(/^\//, '').split('/')) s === '..' ? parts.pop() : s !== '.' && parts.push(s); path = parts.join('/'); } out[r.getAttribute('Id')] = { path, far, type: (r.getAttribute('Type') || '').split('/').pop() }; } return out; };
  const media = {}; const picture = async p => media[p] ||= z.file(p) ? await z.file(p).async('uint8array') : null;
  return { xml, rels, picture };
}

async function slidesToPdf(file, o = {}, step = () => {}) {
  await need('zip', 'pdflib', 'office');
  let z; try { z = await JSZip.loadAsync(await file.arrayBuffer()); } catch { throw new Problem(`${file.name} is damaged, locked or isn't really a PowerPoint file.`); }
  const { xml, rels, picture } = officeParts(z), deck = await xml('ppt/presentation.xml'); if (!deck) throw new Problem(`${file.name} isn't really a PowerPoint file.`);
  const names = new Set(); await Promise.all(Object.keys(z.files).filter(f => /^ppt\/(slides|slideLayouts|slideMasters|theme|diagrams)\/[^/]+\.xml$/.test(f)).map(async f => { for (const m of (await z.file(f).async('string')).matchAll(/typeface="([^"+][^"]*)"/g)) if (names.size < 60) names.add(m[1]); }));
  const list = [], top = await rels('ppt/presentation.xml');
  for (const s of tags(deck, 'p:sldId')) { const r = top[s.getAttribute('r:id')]; const d = r && await xml(r.path); if (d && (o.hidden || !/^(0|false)$/.test(d.documentElement.getAttribute('show')))) list.push(r.path); }
  if (!list.length) throw new Problem('This deck has no slides.');
  const size_ = tags(deck, 'p:sldSz')[0], W = num(size_, 'cx', 9144000) / EMU, H = num(size_, 'cy', 6858000) / EMU, view = await layoutFrame(names), paper = await Paper.start(stem(file.name)); let lost = 0;
  try {
    for (const [i, path] of list.entries()) {
      const at = (r, type) => Object.values(r).find(v => v.type === type)?.path;
      const sr = await rels(path), lp = at(sr, 'slideLayout'), lr = lp ? await rels(lp) : {}, mp = at(lr, 'slideMaster'), mr = mp ? await rels(mp) : {}, tp = at(mr, 'theme');
      const [slide, layout, master, th] = await Promise.all([path, lp, mp, tp].map(p => p ? xml(p) : null)), root = d => d?.documentElement, tree = d => kid(root(d), 'cSld', 'spTree');
      const cm = tags(slide, 'a:overrideClrMapping')[0] || layout && tags(layout, 'a:overrideClrMapping')[0] || kid(root(master), 'clrMap'), theme = themeOf(th), map = { ...PLAIN_MAP }; for (const a of cm?.attributes || []) map[a.name] = a.value;
      const find = (d, ph, loose) => { const t = ph.getAttribute('type') || 'obj', idx = ph.getAttribute('idx'), all = tags(d || slide, 'p:ph'); if (!d) return; const kind = v => ({ ctrTitle: 'title', subTitle: 'body', obj: 'body' })[v] || v || 'body', hit = !loose && idx !== null && all.find(p => p.getAttribute('idx') === idx) || all.find(p => (p.getAttribute('type') || 'obj') === t) || all.find(p => kind(p.getAttribute('type')) === kind(t)); return hit?.parentNode.parentNode.parentNode; };
      const page = el('div', { style: `position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden` }); view.d.body.replaceChildren(page);
      const about = async (r, levels_) => {
        const pics = {}; await Promise.all(Object.entries(r).filter(([, v]) => !v.far && /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(v.path)).map(async ([k, v]) => { pics[k] = await picture(v.path); }));
        return { theme, map, number: i + 1, xml, defaults: kid(root(deck), 'defaultTextStyle'), masterText: kid(root(master), 'txStyles'), lost: () => { lost++; }, diagram: () => Object.values(r).find(v => /diagramDrawing/.test(v.type))?.path,
          rel: (id, url, part) => url || part ? r[id]?.path : pics[id] || null, holders: ph => levels_.map((d, n) => find(d, ph, d === master)).filter(Boolean) };
      };
      const xs = await about(sr, [layout, master]), xl = await about(lr, [master]), xm = await about(mr, []);
      for (const [d, x] of [[slide, xs], [layout, xl], [master, xm]]) { // background: the nearest one that is set
        const bg = kid(root(d), 'cSld', 'bg'); if (!bg) continue; const ref = kid(bg, 'bgRef'), f = ref ? themed(num(ref, 'idx') > 1000 ? theme.grounds : theme.fills, num(ref, 'idx') % 1000, x, colourOf(ref, x)) : fillOf(kid(bg, 'bgPr'), x);
        if (f && (f.colour || f.stops || f.image)) { const e = placed({ x: 0, y: 0, w: W, h: H }); shaped(e, W, H, [outline('rect', W, H, [])], f, null); page.append(e); } break;
      }
      const shows = d => !/^(0|false)$/.test(root(d)?.getAttribute('showMasterSp'));
      const under = async (d, x) => { for (const n of tree(d)?.children || []) if (!tags(n, 'p:ph').length) await drawing(n, page, x); };
      if (shows(slide)) { if (shows(layout)) await under(master, xm); await under(layout, xl); }
      for (const n of tree(slide)?.children || []) await drawing(n, page, xs);
      const s = paper.sheet(W, H); s.path(`0 0 ${N3(W)} ${N3(H)} re`, { clip: true }); tracePage(page, view.w, () => ({ sheet: s, dx: 0, dy: 0 })); await Promise.all(s.waits);
      await step(i + 1, list.length);
    }
    const notes = [lost ? `${plural(lost, 'picture or chart', 'pictures or charts')} couldn’t be shown` : '', paper.pictured ? 'Words in some scripts were added as pictures' : ''].filter(Boolean).join('. ');
    return make(`${stem(file.name)}.pdf`, await paper.finish(), [plural(list.length, 'page'), notes].filter(Boolean).join(' · '));
  } finally { view.close(); }
}
