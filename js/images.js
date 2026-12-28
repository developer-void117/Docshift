'use strict';
/* Image tools, drawn with the browser's own canvas. */

const PICS = ['jpg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg', 'heic'];
const canvasBlob = (c, type, q) => new Promise((ok, bad) => c.toBlob(b => {
  if (!b) bad(new Problem('This image is too large for the browser to save.'));
  else if (type !== 'png' && b.type === 'image/png') bad(new Problem(`This browser can't save ${type.toUpperCase()} files.`));
  else ok(b);
}, MIME[type], q));

/* Loading through <img> turns phone photos the right way up. */
async function loadImage(src) {
  if (src.name && extOf(src.name) === 'heic') return loadHeic(src);
  const url = typeof src === 'string' ? src : URL.createObjectURL(src.type ? src : new Blob([src], { type: MIME[extOf(src.name)] }));
  const i = new Image();
  try { i.src = url; await i.decode(); } catch { throw new Problem(`${src.name || 'This image'} is damaged or a type this browser can't open.`); }
  finally { if (url !== src) setTimeout(() => URL.revokeObjectURL(url), 30000); }
  if (!i.naturalWidth) { i.width = i.height = 1024; }
  return i;
}
/* iPhone photos, which most browsers can't open. */
let heif;
async function loadHeic(f) {
  await need('heif');
  try {
    heif ||= await libheif();
    const [i] = new heif.HeifDecoder().decode(await bytes(f)), w = i.get_width(), h = i.get_height(), c = el('canvas', { width: w, height: h }), g = c.getContext('2d'), d = g.createImageData(w, h);
    await new Promise((ok, bad) => i.display(d, r => r ? ok() : bad(new Error('display'))));
    g.putImageData(d, 0, 0); return c;
  } catch (e) { console.warn(e); throw new Problem(`${f.name} is damaged or a kind of iPhone photo this app can't open.`); }
}
function paint(img, w = img.width, h = img.height, back) {
  const c = el('canvas', { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) }), g = c.getContext('2d');
  if (back) { g.fillStyle = back; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
async function moves(f) { // animated?
  const s = new TextDecoder('latin1').decode(await f.slice(0, 200000).arrayBuffer()), e = extOf(f.name);
  return e === 'webp' ? s.slice(0, 64).includes('ANIM') : e === 'png' ? s.slice(0, 400).includes('acTL') : e === 'gif' ? (s.match(/\x21\xf9\x04/g) || []).length > 1 : false;
}
const saveAs = f => ['jpg', 'png', 'webp'].includes(extOf(f.name)) ? extOf(f.name) : extOf(f.name) === 'heic' ? 'jpg' : 'png';
const SAVE = { id: 'type', label: 'Save as', choices: [['same', 'Same as original'], ['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']] };
const typeOf = (f, o) => o.type === 'same' ? saveAs(f) : o.type;
const STILL = 'Only the first frame of the animation was kept';

/* PNG with fewer colours; quality 100 keeps them all. */
async function encodeImage(c, type, q) {
  if (type !== 'png') return canvasBlob(c, type, q / 100);
  if (q >= 100) return canvasBlob(c, 'png');
  await need('upng');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  return new Blob([UPNG.encode([d.data.buffer], c.width, c.height, Math.max(8, Math.min(256, Math.round(q * 3.2))))], { type: 'image/png' });
}
async function reduce(f, o) {
  if (await moves(f)) throw new Problem('Animated images can’t be reduced without losing the animation.');
  const type = typeOf(f, o), img = await loadImage(f), k = o.side === '0' ? 1 : Math.min(1, o.side / Math.max(img.width, img.height));
  const same = type === extOf(f.name) && k === 1, back = type === 'jpg' ? '#fff' : null;
  let c = paint(img, img.width * k, img.height * k, back), b, note = '';
  if (o.level !== 'limit') b = await encodeImage(c, type, { high: type === 'png' ? 100 : 88, mid: 75, low: 50 }[o.level]);
  else {
    const limit = o.kb * 1000;
    if (same && f.size <= limit) b = f;
    else {
      const [w0, h0] = [c.width, c.height];
      for (let pass = 0; pass < 9; pass++) {
        let lo = 40, hi = type === 'png' ? 80 : 92, best = null, last;
        while (lo <= hi) { const q = (lo + hi) >> 1; last = await encodeImage(c, type, q); if (last.size <= limit) { best = last; lo = q + 1; } else hi = q - 1; if (type === 'png' && !best && last.size > limit * 3) break; }
        b = best || last;
        if (best || Math.max(c.width, c.height) <= 64) break;
        const s = Math.max(0.35, Math.min(0.88, Math.sqrt(limit / last.size)));
        c = paint(img, c.width * s, c.height * s, back);
        await breathe();
      }
      note = b.size > limit ? 'As small as it can go' : c.width !== w0 ? `Resized to ${c.width} × ${c.height} to fit` : '';
    }
  }
  if (same && b.size >= f.size) { b = f; note = 'Already this small, so it was left as it is'; }
  const less = Math.round((1 - b.size / f.size) * 100);
  return [{ before: f, ...make(`${stem(f.name)}-small.${type}`, new Blob([b], { type: MIME[type] }), [less > 0 ? `${less}% smaller than ${size(f.size)}` : '', note].filter(Boolean).join(' · ')) }];
}

const picTool = t => tool({ cat: 'images', accept: PICS, each: true, ...t });
picTool({ id: 'reduce-image', name: 'Reduce image size', desc: 'Make photos smaller, or fit them under a KB limit.', icon: 'minimize-2', words: 'compress kb smaller', accept: ['jpg', 'png', 'webp', 'heic'], verb: 'Reduce', run: reduce,
  opts: [{ id: 'level', label: 'Quality', value: 'mid', choices: [['high', 'Best quality'], ['mid', 'Balanced'], ['low', 'Smallest file'], ['limit', 'Under a size limit']] }, { id: 'kb', label: 'Limit in KB', type: 'number', value: 200, min: 5, max: 50000, show: o => o.level === 'limit' },
    { id: 'side', label: 'Longest side', choices: [['0', 'Keep original'], ['3840', '3840 px (4K)'], ['1920', '1920 px (Full HD)'], ['1280', '1280 px'], ['800', '800 px']] }, SAVE] });
picTool({ id: 'convert-image', name: 'Convert images', desc: 'Change between JPG, PNG, WebP, iPhone HEIC and more.', icon: 'refresh-cw', words: 'format svg avif bmp gif heic iphone',
  opts: [{ id: 'type', label: 'Convert to', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']] }, { id: 'q', label: 'Quality', type: 'range', min: 30, max: 100, value: 90, unit: '%', show: o => o.type !== 'png' }],
  async run(f, o) { const still = await moves(f), i = await loadImage(f); return [make(`${stem(f.name)}.${o.type}`, await canvasBlob(paint(i, i.width, i.height, o.type === 'jpg' ? '#fff' : null), o.type, o.q / 100), still ? STILL : '')]; } });
picTool({ id: 'image-to-pdf', name: 'Images to PDF', desc: 'Put photos or scans into one PDF.', icon: 'file-text', words: 'jpg png scan', each: false, multi: true, order: true, verb: 'Make PDF',
  opts: [{ id: 'page', label: 'Page size', choices: [['a4', 'A4'], ['letter', 'US Letter'], ['fit', 'Same as the image']] }, { id: 'gap', label: 'Margin', value: '24', choices: [['0', 'None'], ['24', 'Small'], ['54', 'Large']], show: o => o.page !== 'fit' }],
  async run(files, o, step) {
    await need('pdflib');
    const d = await PDFLib.PDFDocument.create();
    for (const [n, f] of files.entries()) {
      const img = await loadImage(f), c = paint(img, img.width, img.height, extOf(f.name) === 'png' ? null : '#fff');
      const pic = ['jpg', 'heic'].includes(extOf(f.name)) ? await d.embedJpg(await bytes(await canvasBlob(c, 'jpg', 0.92))) : await d.embedPng(await bytes(await canvasBlob(c, 'png')));
      let [W, H] = o.page === 'a4' ? [595.28, 841.89] : o.page === 'letter' ? [612, 792] : [c.width * 0.75, c.height * 0.75], m = o.page === 'fit' ? 0 : +o.gap;
      if (o.page !== 'fit' && c.width > c.height) [W, H] = [H, W];
      const k = Math.min((W - 2 * m) / c.width, (H - 2 * m) / c.height), w = c.width * k, h = c.height * k;
      d.addPage([W, H]).drawImage(pic, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
      await step(n + 1, files.length);
    }
    return [await savePdf(d, files.length === 1 ? `${stem(files[0].name)}.pdf` : 'images.pdf', plural(files.length, 'page'))];
  } });
picTool({ id: 'resize-image', name: 'Resize images', desc: 'Change the width and height, one or many at once.', icon: 'scaling', words: 'dimensions pixels scale passport instagram', verb: 'Resize',
  opts: [{ id: 'how', label: 'Resize by', choices: [['width', 'Width'], ['height', 'Height'], ['percent', 'Percentage'], ['exact', 'Exact size']] }, { id: 'w', label: 'Width in px', type: 'number', value: 1200, min: 1, max: 16000, show: o => ['width', 'exact'].includes(o.how) }, { id: 'h', label: 'Height in px', type: 'number', value: 800, min: 1, max: 16000, show: o => ['height', 'exact'].includes(o.how) },
    { id: 'p', label: 'Percent', type: 'number', value: 50, min: 1, max: 400, show: o => o.how === 'percent' }, { id: 'fit', label: 'If the shape differs', choices: [['cover', 'Crop to fill'], ['contain', 'Add a white border'], ['stretch', 'Stretch']], show: o => o.how === 'exact' }, SAVE],
  async run(f, o) {
    const i = await loadImage(f), t = typeOf(f, o), back = t === 'jpg' ? '#fff' : null; let c;
    if (o.how !== 'exact') { const k = { width: o.w / i.width, height: o.h / i.height, percent: o.p / 100 }[o.how]; c = paint(i, i.width * k, i.height * k, back); }
    else if (o.fit === 'stretch') c = paint(i, o.w, o.h, back);
    else {
      c = el('canvas', { width: o.w, height: o.h }); const g = c.getContext('2d'), k = Math[o.fit === 'cover' ? 'max' : 'min'](o.w / i.width, o.h / i.height);
      g.imageSmoothingQuality = 'high'; if (back || o.fit === 'contain') { g.fillStyle = '#fff'; g.fillRect(0, 0, o.w, o.h); }
      g.drawImage(i, (o.w - i.width * k) / 2, (o.h - i.height * k) / 2, i.width * k, i.height * k);
    }
    return [make(`${stem(f.name)}-${c.width}x${c.height}.${t}`, await canvasBlob(c, t, 0.92), `${c.width} × ${c.height}`)];
  } });
picTool({ id: 'join-image', name: 'Join images', desc: 'Put several pictures into one, side by side or stacked.', icon: 'layers', words: 'combine merge collage stitch screenshot', each: false, multi: true, order: true, min: 2, verb: 'Join',
  opts: [{ id: 'way', label: 'Arrange', choices: [['down', 'One under another'], ['across', 'Side by side'], ['grid', 'Grid']] }, { id: 'gap', label: 'Space between', type: 'range', min: 0, max: 100, value: 0, unit: ' px' }, { id: 'back', label: 'Background', type: 'color', value: '#ffffff' }, { id: 'type', label: 'Save as', choices: [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']] }],
  async run(files, o, step) {
    const pics = [];
    for (const [i, f] of files.entries()) { pics.push(await loadImage(f)); await step(i + 1, files.length + 1); }
    const cols = o.way === 'down' ? 1 : o.way === 'across' ? pics.length : Math.ceil(Math.sqrt(pics.length)), g = o.gap, rows = [];
    for (let i = 0; i < pics.length; i += cols) rows.push(pics.slice(i, i + cols));
    let side = o.way === 'across' ? Math.min(4000, Math.max(...pics.map(p => p.height))) : Math.min(4000, Math.max(...pics.map(p => p.width))), places, W, H;
    for (;;) { // every row is as wide as the rest; shrink until a browser can draw it
      places = []; let y = 0;
      if (o.way === 'across') { let x = 0; for (const p of pics) { const w = p.width * side / p.height; places.push([p, x, 0, w, side]); x += w + g; } W = x - g; H = side; }
      else { W = side; for (const r of rows) { const h = (W - g * (r.length - 1)) / r.reduce((n, p) => n + p.width / p.height, 0); const tall = r.length < cols ? Math.min(h, W / cols) : h; let x = 0; for (const p of r) { const w = tall * p.width / p.height; places.push([p, x, y, w, tall]); x += w + g; } y += tall + g; } H = y - g; }
      if (W <= 16000 && H <= 16000 && W * H <= 1.2e8) break;
      side *= 0.8;
    }
    const c = el('canvas', { width: Math.round(W), height: Math.round(H) }), d = c.getContext('2d');
    d.fillStyle = o.back; d.fillRect(0, 0, c.width, c.height); d.imageSmoothingQuality = 'high';
    for (const [p, x, y, w, h] of places) d.drawImage(p, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    return [make(`joined.${o.type}`, await canvasBlob(c, o.type, 0.92), `${c.width} × ${c.height}`)];
  } });
picTool({ id: 'watermark-image', name: 'Watermark images', desc: 'Put your name or a notice on your photos.', icon: 'stamp', words: 'copyright text', verb: 'Add watermark',
  opts: [{ id: 'text', label: 'Text', type: 'text', value: '© Your name' }, { id: 'where', label: 'Position', choices: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['c', 'Centre'], ['tile', 'Repeated all over']] }, { id: 'colour', label: 'Colour', type: 'color', value: '#ffffff' }, { id: 'scale', label: 'Size', type: 'range', min: 2, max: 20, value: 5, unit: '%' }, { id: 'fade', label: 'Strength', type: 'range', min: 10, max: 100, value: 70, unit: '%' }],
  async run(f, o) {
    if (!o.text.trim()) throw new Problem('Type the watermark text first.');
    const i = await loadImage(f), t = saveAs(f), c = paint(i, i.width, i.height, t === 'jpg' ? '#fff' : null), g = c.getContext('2d'), s = Math.max(8, Math.max(c.width, c.height) * o.scale / 100), m = s * 0.7;
    g.font = `700 ${s}px Geist, sans-serif`; g.fillStyle = o.colour; g.globalAlpha = o.fade / 100; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = s * 0.12;
    if (o.where === 'tile') { const w = g.measureText(o.text).width + s * 2; g.translate(c.width / 2, c.height / 2); g.rotate(-Math.PI / 6); const r = Math.hypot(c.width, c.height); for (let y = -r, n = 0; y < r; y += s * 3, n++) for (let x = -r - (n % 2) * w / 2; x < r; x += w) g.fillText(o.text, x, y); }
    else { g.textAlign = { br: 'right', bl: 'left', c: 'center' }[o.where]; g.textBaseline = o.where === 'c' ? 'middle' : 'bottom'; g.fillText(o.text, { br: c.width - m, bl: m, c: c.width / 2 }[o.where], o.where === 'c' ? c.height / 2 : c.height - m, c.width - 2 * m); }
    return [make(`${stem(f.name)}-watermarked.${t}`, await canvasBlob(c, t, 0.93))];
  } });
picTool({ id: 'clean-image', name: 'Remove photo details', desc: 'Strip location, camera and date from photos.', icon: 'shield-check', words: 'exif metadata gps privacy', accept: ['jpg', 'png', 'webp'], verb: 'Remove details',
  async run(f) { if (await moves(f)) throw new Problem('Animated images aren’t supported here.'); const i = await loadImage(f), t = saveAs(f); return [make(`${stem(f.name)}-clean.${t}`, await canvasBlob(paint(i), t, 0.95), 'Location, camera and date removed')]; } });
/* One square icon. */
function iconAt(i, s, o) {
  const c = el('canvas', { width: s, height: s }), g = c.getContext('2d'), room = s * (1 - o.pad / 50), k = Math[o.fit === 'fill' ? 'max' : 'min'](room / i.width, room / i.height), w = i.width * k, h = i.height * k;
  g.imageSmoothingQuality = 'high'; g.beginPath(); g.roundRect(0, 0, s, s, s * o.round / 100); g.clip();
  if (o.solid) { g.fillStyle = o.back; g.fillRect(0, 0, s, s); }
  if (o.fit === 'fill') { g.beginPath(); g.rect((s - room) / 2, (s - room) / 2, room, room); g.clip(); }
  g.drawImage(i, (s - w) / 2, (s - h) / 2, w, h); return c;
}
picTool({ id: 'favicon', name: 'Icon maker', desc: 'Turn a picture into a website icon (.ico and PNGs).', icon: 'globe', words: 'favicon ico app icon', each: false, verb: 'Make icons',
  opts: [{ id: 'fit', label: 'Picture', choices: [['whole', 'Show all of it'], ['fill', 'Fill the square']] }, { id: 'solid', label: 'Add a background', type: 'check' }, { id: 'back', label: 'Background', type: 'color', value: '#2152dc', show: o => o.solid }, { id: 'pad', label: 'Space around it', type: 'range', min: 0, max: 30, value: 0, unit: '%' }, { id: 'round', label: 'Round corners', type: 'range', min: 0, max: 50, value: 0, unit: '%' }],
  about: 'You get favicon.ico for browser tabs, and 180, 192 and 512 px icons for phones and apps.',
  async run([f], o) {
    const i = await loadImage(f), square = s => canvasBlob(iconAt(i, s, o), 'png');
    const sizes = [16, 32, 48], parts = await Promise.all(sizes.map(async s => bytes(await square(s)))), h = new DataView(new ArrayBuffer(6 + 16 * sizes.length));
    h.setUint16(2, 1, true); h.setUint16(4, sizes.length, true); let at = h.byteLength;
    sizes.forEach((s, n) => { const o = 6 + n * 16; h.setUint8(o, s); h.setUint8(o + 1, s); h.setUint16(o + 4, 1, true); h.setUint16(o + 6, 32, true); h.setUint32(o + 8, parts[n].length, true); h.setUint32(o + 12, at, true); at += parts[n].length; });
    return [make('favicon.ico', new Blob([h.buffer, ...parts], { type: MIME.ico })), ...await Promise.all([180, 192, 512].map(async s => make(`icon-${s}.png`, await square(s))))];
  } });

/* ---------- editor: adjust, turn and crop on one canvas ---------- */
picTool({ id: 'photo-editor', name: 'Photo editor', desc: 'Crop, turn, and adjust light and colour.', icon: 'sliders-horizontal', words: 'crop rotate flip brightness contrast filter black white', accept: null, each: false, takes: PICS,
  view(root, first) {
    let tidy;
    startWith(root, first, { accept: PICS, async onfile(f, stage) {
      tidy?.();
      const img = await loadImage(f), S = { bright: 100, contrast: 100, colour: 100, warm: 0, blur: 0, grey: 0 };
      let turn = 0, flipX = 1, flipY = 1, crop = null, drag = null, ratio = 0;
      const view = el('canvas', { aria: { label: 'Photo. Drag on it to crop.' } }), hold = el('div', { class: 'photo' }, view), out = el('div', { class: 'results' }), info = el('span', {});
      const filter = k => `brightness(${S.bright}%) contrast(${S.contrast}%) saturate(${S.colour}%) sepia(${S.warm}%) grayscale(${S.grey}%) blur(${S.blur * k}px)`;
      const dims = () => turn % 180 ? [img.height, img.width] : [img.width, img.height];
      function render(k) { const [W, H] = dims(), c = el('canvas', { width: Math.max(1, Math.round(W * k)), height: Math.max(1, Math.round(H * k)) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.filter = filter(Math.max(W, H) * k / 1000); g.translate(c.width / 2, c.height / 2); g.scale(flipX, flipY); g.rotate(turn * Math.PI / 180); g.drawImage(img, -img.width * k / 2, -img.height * k / 2, img.width * k, img.height * k); return c; }
      let queued = false;
      const draw = () => { if (queued) return; queued = true; requestAnimationFrame(() => {
        queued = false; const [W, H] = dims(), c = render(Math.min(1, 1200 / Math.max(W, H))), g = view.getContext('2d'); view.width = c.width; view.height = c.height; g.drawImage(c, 0, 0);
        if (crop) { const [x, y, w, h] = [crop.x * view.width, crop.y * view.height, crop.w * view.width, crop.h * view.height]; g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.rect(0, 0, view.width, view.height); g.rect(x, y, w, h); g.fill('evenodd'); g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(x, y, w, h); g.globalAlpha = .4; g.lineWidth = 1; for (const t of [1 / 3, 2 / 3]) { g.strokeRect(x + w * t, y, 0, h); g.strokeRect(x, y + h * t, w, 0); } g.globalAlpha = 1; }
        info.textContent = `${Math.max(1, Math.round(W * (crop?.w ?? 1)))} × ${Math.max(1, Math.round(H * (crop?.h ?? 1)))} px`; clear.disabled = !crop;
      }); };
      const spot = e => { const r = view.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; };
      view.onpointerdown = e => { view.setPointerCapture(e.pointerId); const [x, y] = spot(e); drag = crop && x > crop.x && x < crop.x + crop.w && y > crop.y && y < crop.y + crop.h ? { move: true, dx: x - crop.x, dy: y - crop.y } : { x, y }; };
      view.onpointermove = e => {
        if (!drag) return; const [x, y] = spot(e), [W, H] = dims();
        if (drag.move) { crop.x = Math.max(0, Math.min(1 - crop.w, x - drag.dx)); crop.y = Math.max(0, Math.min(1 - crop.h, y - drag.dy)); }
        else {
          let w = Math.abs(x - drag.x), h = Math.abs(y - drag.y); const roomX = x < drag.x ? drag.x : 1 - drag.x, roomY = y < drag.y ? drag.y : 1 - drag.y;
          if (ratio) { h = w * W / ratio / H; if (h > roomY) { h = roomY; w = h * H * ratio / W; } if (w > roomX) { w = roomX; h = w * W / ratio / H; } }
          crop = w * W < 4 || h * H < 4 ? null : { x: x < drag.x ? drag.x - w : drag.x, y: y < drag.y ? drag.y - h : drag.y, w, h };
        }
        draw();
      };
      view.onpointerup = view.onpointercancel = () => { drag = null; };
      const slide = (id, label, min, max) => { const i = el('input', { type: 'range', id: `s-${id}`, min, max, value: S[id], oninput: () => { S[id] = +i.value; draw(); } }); return el('label', { class: 'field range', htmlFor: `s-${id}` }, el('span', {}, label), i); };
      const sliders = () => [slide('bright', 'Brightness', 20, 200), slide('contrast', 'Contrast', 20, 200), slide('colour', 'Colour', 0, 250), slide('warm', 'Warmth', 0, 80), slide('grey', 'Black and white', 0, 100), slide('blur', 'Blur', 0, 12)];
      const holder = el('div', { class: 'options' }, sliders());
      const clear = button('Clear crop', () => { crop = null; draw(); });
      const shape = el('select', { id: 'shape', onchange: () => { ratio = +shape.value; if (ratio) { const [W, H] = dims(); let w = 0.8, h = w * W / ratio / H; if (h > 0.8) { h = 0.8; w = h * H * ratio / W; } crop = { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; } draw(); } }, [[0, 'Any shape'], [1, 'Square'], [4 / 3, '4:3'], [3 / 4, '3:4'], [16 / 9, '16:9'], [9 / 16, '9:16'], [35 / 45, 'Passport 35×45']].map(([v, t]) => el('option', { value: v }, t)));
      const type = el('select', { id: 'pic-type' }, [['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']].map(([v, t]) => el('option', { value: v }, t))); type.value = saveAs(f);
      const spin = by => { turn = (turn + by * flipX * flipY + 360) % 360; crop = null; draw(); };
      const save = button('Save photo', async () => {
        try {
          const [W, H] = dims(), all = render(1), r = crop || { x: 0, y: 0, w: 1, h: 1 }, c = el('canvas', { width: Math.max(1, Math.round(W * r.w)), height: Math.max(1, Math.round(H * r.h)) }), g = c.getContext('2d');
          if (type.value === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
          g.drawImage(all, -Math.round(W * r.x), -Math.round(H * r.y));
          const list = [make(`${stem(f.name)}-edited.${type.value}`, await canvasBlob(c, type.value, 0.93), `${c.width} × ${c.height}`)]; await saved.add(list, 'photo-editor'); showResults(out, list);
        } catch (e) { showResults(out, [], [explain(e)]); }
      }, { class: 'solid' });
      stage.replaceChildren(el('div', { class: 'split' }, el('div', {}, el('div', { class: 'bar' }, iconButton('Turn left', 'rotate-ccw', () => spin(-90)), iconButton('Turn right', 'rotate-cw', () => spin(90)), iconButton('Mirror', 'flip-horizontal', () => { flipX *= -1; crop = null; draw(); }), info, clear), hold),
        el('div', { class: 'side' }, el('label', { class: 'field', htmlFor: 'shape' }, el('span', {}, 'Crop: drag on the photo'), shape), holder, el('div', { class: 'bar' }, button('Reset', () => { Object.assign(S, { bright: 100, contrast: 100, colour: 100, warm: 0, blur: 0, grey: 0 }); turn = 0; flipX = flipY = 1; crop = null; shape.value = 0; ratio = 0; holder.replaceChildren(...sliders()); draw(); }, {}, 'rotate-ccw'), type), save, out)));
      draw();
    } });
  } });

picTool({ id: 'palette', name: 'Colours from image', desc: 'Pick out a picture’s main colours, or click any spot.', icon: 'palette', words: 'color picker palette hex eyedropper', accept: null, each: false, takes: PICS,
  view(root, first) {
    startWith(root, first, { accept: PICS, async onfile(f, stage) {
      const img = await loadImage(f), k = Math.min(1, 1000 / Math.max(img.width, img.height)), c = paint(img, img.width * k, img.height * k), s = paint(img, 80, 80).getContext('2d').getImageData(0, 0, 80, 80).data;
      const hex = p => '#' + [p[0], p[1], p[2]].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
      let sets = [[]]; for (let i = 0; i < s.length; i += 4) if (s[i + 3] > 128) sets[0].push([s[i], s[i + 1], s[i + 2]]);
      const spread = b => Math.max(...[0, 1, 2].map(n => { let lo = 255, hi = 0; for (const p of b) { lo = Math.min(lo, p[n]); hi = Math.max(hi, p[n]); } return hi - lo; }));
      while (sets.length < 8) { // cut the most varied group in half
        sets.sort((a, b) => spread(b) * Math.sqrt(b.length) - spread(a) * Math.sqrt(a.length)); const b = sets[0]; if (b.length < 2 || !spread(b)) break;
        const n = [0, 1, 2].sort((x, y) => { const r = q => { let lo = 255, hi = 0; for (const p of b) { lo = Math.min(lo, p[q]); hi = Math.max(hi, p[q]); } return hi - lo; }; return r(y) - r(x); })[0];
        b.sort((p, q) => p[n] - q[n]); sets.splice(0, 1, b.slice(0, b.length >> 1), b.slice(b.length >> 1));
      }
      const list = [...new Set(sets.filter(b => b.length).map(b => hex([0, 1, 2].map(n => b.reduce((t, p) => t + p[n], 0) / b.length))))];
      const chip = h => el('li', {}, button(h, () => copy(h), { style: `--chip:${h}` })), picked = el('ul', { class: 'chips' });
      c.onclick = e => { const r = c.getBoundingClientRect(), p = c.getContext('2d').getImageData((e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height, 1, 1).data; picked.prepend(chip(hex(p))); };
      stage.replaceChildren(el('div', { class: 'split' }, el('div', { class: 'photo pick' }, c), el('div', { class: 'side' }, el('h2', {}, 'Main colours'), el('ul', { class: 'chips' }, list.map(chip)), button('Copy all', () => copy(list.join('\n')), {}, 'copy'), el('h2', {}, 'Picked'), el('p', { class: 'status' }, 'Click the picture to pick a colour. Click a colour to copy it.'), picked)));
    } });
  } });
