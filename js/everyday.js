'use strict';
/* Tools that draw their own page: generators, calculators and converters. */

/* ---------- shared pieces ---------- */
/* Tabs over one tool. list: [id, name, build(box)]. Remembers the last one used. */
function modes(root, key, list) {
  const bar = el('div', { class: 'tabs fill', role: 'group', aria: { label: 'Kind' } }), box = el('div', { class: 'mode' });
  const show = id => {
    const m = list.find(x => x[0] === id) || list[0];
    for (const b of bar.children) b.setAttribute('aria-pressed', b.dataset.id === m[0]);
    store.set('mode.' + key, m[0]); box.replaceChildren(); m[2](box);
  };
  bar.append(...list.map(([id, name]) => el('button', { type: 'button', data: { id }, onclick: () => show(id) }, name)));
  root.append(bar, box); show(store.get('mode.' + key, list[0][0]));
}
/* The big coloured result at the top of a tool. */
function answer() {
  const label = el('p', { class: 'answer-label' }), value = el('div', { class: 'answer-value', role: 'status' }), side = el('div', { class: 'answer-side' }), foot = el('div', { class: 'answer-foot' });
  return { box: el('section', { class: 'answer' }, el('div', { class: 'answer-top' }, el('div', { class: 'grow' }, label, value), side), foot), label, value, side, foot };
}
const card = (title, ...kids) => el('section', { class: 'card' }, title && el('h2', {}, title), kids);
const field = (label, input) => el('label', { class: 'field', htmlFor: input.id }, el('span', {}, label), input);
const number = (id, value, props = {}) => el('input', { type: 'number', step: 'any', id, value, ...props });
const show = (x, digits = 8) => Number.isFinite(x) ? Number(x.toPrecision(digits)).toLocaleString('en', { maximumFractionDigits: 12 }) : '–';

/* ---------- password strength ---------- */
const COMMON = 'password passwort qwerty qwertyuiop azerty abc admin letmein welcome monkey dragon football baseball iloveyou sunshine princess master shadow superman batman login starwars hello freedom whatever trustno secret summer winter spring autumn charlie jordan michael jessica pokemon computer internet samsung google'.split(' ');
/* A rough number of bits: how many guesses, as a power of two, it would take. */
function guessBits(pw) {
  if (!pw) return { bits: 0, tips: [] };
  const tips = [], plain = pw.toLowerCase().replace(/[04531@$!]/g, c => ({ 0: 'o', 4: 'a', 5: 's', 3: 'e', 1: 'i', '@': 'a', $: 's', '!': 'i' }[c]));
  let pool = 0; for (const [r, n] of [[/[a-z]/, 26], [/[A-Z]/, 26], [/\d/, 10], [/[^a-zA-Z\d]/, 33]]) if (r.test(pw)) pool += n;
  let length = 0, runs = 0; const c = [...pw];
  c.forEach((x, i) => { const step = i && x.charCodeAt(0) - c[i - 1].charCodeAt(0), easy = i && Math.abs(step) <= 1; if (easy) runs++; length += easy ? 0.3 : 1; });
  let bits = length * Math.log2(pool || 1);
  const word = [pw.toLowerCase(), plain].flatMap(p => COMMON.filter(w => p.includes(w))).sort((a, b) => b.length - a.length)[0];
  if (word) { bits = Math.min(bits, 9 + Math.max(0, c.length - word.length) * 3.5); tips.push(`It contains “${word}”, one of the first things guessed.`); }
  if (/(19|20)\d\d/.test(pw)) { bits -= 6; tips.push('Years and dates are easy to guess.'); }
  if (runs > 1) tips.push('Runs such as 123, abc or aaa add very little.');
  if (c.length < 12) tips.push('Make it longer. Length helps more than symbols do.');
  if (pool <= 26 && c.length < 20) tips.push('Mix in capitals, numbers or symbols, or use several unrelated words.');
  return { bits: Math.max(1, Math.round(bits)), tips };
}
function crackTime(bits) { // half of all guesses, at ten billion a second
  const s = 2 ** (bits - 1) / 1e10; if (s < 1) return 'less than a second';
  for (const [n, w, d] of [[60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600], [2.6e6, 'day', 86400], [3.156e7, 'month', 2.63e6]]) if (s < n) return `about ${plural(Math.max(1, Math.round(s / d)), w)}`;
  const y = s / 3.156e7;
  return y < 1000 ? `about ${plural(Math.max(1, Math.round(y)), 'year')}` : y < 1e6 ? `about ${Math.round(y / 1000).toLocaleString()} thousand years` : y < 1e9 ? `about ${Math.round(y / 1e6)} million years` : y < 1.4e10 ? `about ${Math.round(y / 1e9)} billion years` : 'longer than the age of the universe';
}
function gauge(bits, brief) {
  const [level, word] = bits < 36 ? [1, 'Weak'] : bits < 56 ? [2, 'Fair'] : bits < 76 ? [3, 'Good'] : bits < 110 ? [4, 'Strong'] : [5, 'Excellent'];
  return el('div', { class: 'gauge', data: { level } }, el('i', { style: `--to:${Math.min(100, Math.max(4, bits / 1.28))}%` }), el('p', {}, el('b', {}, word), brief ? ` · ${bits} bits, at 10 billion tries a second` : ` · ${bits} bits · takes ${crackTime(bits)} to guess at 10 billion tries a second`));
}
const LOOKALIKE = /[lI1O0o]/g;
function newPassword(o) {
  const sets = ['abcdefghijklmnopqrstuvwxyz', o.big && 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', o.num && '0123456789', o.sym && '!@#$%^&*-_=+?'].filter(Boolean).map(s => o.clear ? s.replace(LOOKALIKE, '') : s), all = sets.join('');
  let text; do text = Array.from({ length: o.n }, () => all[below(all.length)]).join(''); while (!sets.every(s => [...text].some(c => s.includes(c)))); // at least one of each kind
  return { text, bits: Math.floor(o.n * Math.log2(all.length)) };
}
/* Numbers and symbols in their own colours, so they are easier to read out. */
const tinted = s => (s.match(/[A-Za-z]+|\d+|[^A-Za-z\d]+/g) || []).map(p => el('span', { class: /\d/.test(p) ? 'digit' : /[A-Za-z]/.test(p) ? null : 'sign' }, p));

/* A generator: the main result, its settings, and more of the same underneath.
   one(options) gives { text, bits, foot }. */
function generator(box, key, opts, one, { colours, more = 5, most = 50, name } = {}) {
  const a = answer(), list = el('ul', { class: 'lines' }), count = number('many', store.get('many.' + key, more), { min: 0, max: most, step: 1 });
  let all = [];
  const fresh = () => {
    const o = f.read(), n = Math.max(0, Math.min(most, Math.round(+count.value) || 0)), first = one(o);
    all = [first.text, ...Array.from({ length: n }, () => one(o).text)];
    a.value.replaceChildren(...(colours ? tinted(first.text) : [first.text]));
    a.foot.replaceChildren(...[first.bits && gauge(first.bits), first.foot && el('p', {}, first.foot)].filter(Boolean));
    list.replaceChildren(...all.slice(1).map(t => el('li', {}, el('code', {}, colours ? tinted(t) : t), iconButton('Copy this one', 'copy', () => copy(t)))));
    list.hidden = !n;
  };
  count.oninput = () => { store.set('many.' + key, +count.value || 0); fresh(); };
  const f = optionFields(opts, fresh, key);
  a.side.append(button('Copy', () => copy(all[0]), { class: 'solid' }, 'copy'), button('New', fresh, {}, 'refresh-cw'));
  a.box.classList.add('gen');
  box.append(a.box, card('Settings', f.box), el('section', { class: 'card' }, el('div', { class: 'card-head' }, el('h2', {}, 'More like this'), el('label', { class: 'inline', htmlFor: 'many' }, 'How many', count),
    button('Copy all', () => copy(all.join('\n')), {}, 'copy'), button('Download', () => download(`${name || key}.txt`, make('x.txt', all.join('\n') + '\n').blob), {}, 'download')), list));
  fresh();
}

tool({ id: 'password', name: 'Password generator', desc: 'Passwords, passphrases, PINs and keys, or check one you have.', icon: 'key-round', cat: 'security', words: 'random secure passphrase pin diceware strength secret key', private: true,
  about: 'Made on this device with your browser’s secure random numbers. Nothing here is saved or sent.',
  view(root) {
    modes(root, 'password', [
      ['password', 'Password', b => generator(b, 'password', [{ id: 'n', label: 'Length', type: 'range', min: 8, max: 64, value: 20 }, { id: 'big', label: 'Capital letters', type: 'check', value: true }, { id: 'num', label: 'Numbers', type: 'check', value: true }, { id: 'sym', label: 'Symbols', type: 'check', value: true }, { id: 'clear', label: 'Skip look-alikes (l, 1, O, 0)', type: 'check', value: true }], newPassword, { colours: true })],
      ['phrase', 'Passphrase', async b => {
        await need('words'); if (b.children.length) return;
        generator(b, 'passphrase', [{ id: 'n', label: 'Words', type: 'range', min: 3, max: 10, value: 5 }, { id: 'sep', label: 'Between words', value: '-', choices: [['-', 'Dash'], [' ', 'Space'], ['.', 'Dot'], ['_', 'Line']] }, { id: 'cap', label: 'Start words with a capital', type: 'check', value: true }, { id: 'num', label: 'Add a number', type: 'check', value: true }], o => {
          const w = Array.from({ length: o.n }, () => WORDS[below(WORDS.length)]).map(x => o.cap ? x[0].toUpperCase() + x.slice(1) : x);
          if (o.num) w[below(w.length)] += below(100);
          return { text: w.join(o.sep), bits: Math.floor(o.n * Math.log2(WORDS.length) + (o.num ? Math.log2(100 * o.n) : 0)), foot: 'Easier to remember and to type than random characters.' };
        });
      }],
      ['pin', 'PIN', b => generator(b, 'pin', [{ id: 'n', label: 'Digits', type: 'range', min: 4, max: 12, value: 6 }, { id: 'easy', label: 'Skip easy ones (1234, 1111)', type: 'check', value: true }], o => {
        let text; do text = Array.from({ length: o.n }, () => below(10)).join(''); while (o.easy && (new Set(text).size < 3 || '01234567890123'.includes(text) || '98765432109876'.includes(text)));
        return { text, bits: Math.floor(o.n * Math.log2(10)), foot: 'Use a PIN only where wrong tries are limited, such as a phone or bank card.' };
      })],
      ['key', 'Secret key', b => generator(b, 'secret-key', [{ id: 'size', label: 'Size', value: '256', choices: [['128', '128 bits'], ['256', '256 bits'], ['512', '512 bits']] }, { id: 'as', label: 'Written as', choices: [['hex', 'Hex'], ['b64', 'Base64'], ['url', 'Base64 for links']] }], o => {
        const k = crypto.getRandomValues(new Uint8Array(o.size / 8)), b64 = toBase64(k);
        return { text: o.as === 'hex' ? hexOf(k) : o.as === 'b64' ? b64 : b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), foot: `${o.size / 8} random bytes, for signing tokens, encryption or app settings.` };
      })],
      ['check', 'Check mine', b => {
        const a = answer(), f = optionFields([{ id: 'mine', label: 'Type a password to test', type: 'password' }], v => go(v.mine));
        const go = pw => {
          const { bits, tips } = guessBits(pw); a.label.textContent = 'How hard it is to guess'; a.value.textContent = pw ? crackTime(bits).replace(/^./, c => c.toUpperCase()) : 'Type one below';
          a.foot.replaceChildren(...(pw ? [gauge(bits, true), tips.length ? el('ul', { class: 'tips' }, tips.map(t => el('li', {}, t))) : el('p', {}, 'No obvious weak spots. Don’t use it on more than one site.')] : [el('p', {}, 'This is an estimate. It can’t tell whether a password has leaked before.')]));
        };
        b.append(a.box, card('', f.box)); go('');
      }],
    ]);
  } });

tool({ id: 'uuid', name: 'UUID generator', desc: 'Unique IDs, one or hundreds, or read one you have.', icon: 'fingerprint', cat: 'dev', words: 'guid id random nanoid v4 v7', private: true, view(root) {
  const dashed = b => hexOf(b).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
  const LOOK = [{ id: 'as', label: 'Written as', choices: [['plain', 'Normal'], ['bare', 'No dashes'], ['brace', 'In { }'], ['urn', 'urn:uuid']] }, { id: 'up', label: 'Capital letters', type: 'check' }];
  const style = (s, o) => { if (o.as === 'bare') s = s.replace(/-/g, ''); if (o.up) s = s.toUpperCase(); return o.as === 'brace' ? `{${s}}` : o.as === 'urn' ? `urn:uuid:${s}` : s; };
  const bits = (b, v) => { b[6] = b[6] & 15 | v << 4; b[8] = b[8] & 63 | 128; return b; };
  modes(root, 'uuid', [
    ['v4', 'Random (v4)', b => generator(b, 'uuid', LOOK, o => ({ text: style(dashed(bits(crypto.getRandomValues(new Uint8Array(16)), 4)), o), foot: 'The usual choice. Completely random.' }), { most: 500 })],
    ['v7', 'In time order (v7)', b => generator(b, 'uuid-v7', LOOK, o => { const k = crypto.getRandomValues(new Uint8Array(16)); let t = Date.now(); for (let i = 5; i >= 0; i--) { k[i] = t % 256; t = Math.floor(t / 256); } return { text: style(dashed(bits(k, 7)), o), foot: 'Starts with the time, so newer IDs sort last. Good for database keys.' }; }, { most: 500 })],
    ['short', 'Short ID', b => generator(b, 'short-id', [{ id: 'n', label: 'Length', type: 'range', min: 6, max: 40, value: 21 }, { id: 'set', label: 'Made of', choices: [['link', 'Letters, numbers, - and _'], ['plain', 'Letters and numbers'], ['low', 'Lower case and numbers']] }], o => {
      const s = { link: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', plain: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', low: 'abcdefghijklmnopqrstuvwxyz0123456789' }[o.set], n = Math.floor(o.n * Math.log2(s.length));
      return { text: Array.from({ length: o.n }, () => s[below(s.length)]).join(''), foot: `${n} random bits${n < 64 ? '. Short IDs can repeat, so check for clashes.' : n >= 120 ? ', as unlikely to repeat as a UUID.' : '.'}` };
    }, { most: 500 })],
    ['read', 'Read one', b => {
      const input = el('input', { type: 'text', id: 'uuid-in', class: 'line-in', placeholder: 'Paste a UUID', oninput: () => go() }), out = el('div', {});
      const go = () => {
        const h = input.value.replace(/urn:uuid:|[\s{}-]/gi, '').toLowerCase(); if (!h) return out.replaceChildren();
        if (!/^[\da-f]{32}$/.test(h)) return out.replaceChildren(el('p', { class: 'status bad' }, 'That isn’t a UUID. It should have 32 digits or letters from a to f.'));
        const v = parseInt(h[12], 16), ms = v === 7 ? parseInt(h.slice(0, 12), 16) : v === 1 ? Number((BigInt('0x' + h.slice(13, 16) + h.slice(8, 12) + h.slice(0, 8)) - 122192928000000000n) / 10000n) : v === 6 ? Number((BigInt('0x' + h.slice(0, 12) + h.slice(13, 16)) - 122192928000000000n) / 10000n) : null, d = new Date(ms ?? NaN);
        const kind = /^0+$/.test(h) ? 'Empty UUID' : { 1: 'Version 1, from time and device', 3: 'Version 3, from a name', 4: 'Version 4, random', 5: 'Version 5, from a name', 6: 'Version 6, in time order', 7: 'Version 7, in time order' }[v] || `Version ${v}`;
        out.replaceChildren(facts([['Kind', kind], ...(isNaN(d) ? [] : [['Made on', d.toLocaleString([], { dateStyle: 'full', timeStyle: 'medium' })]]), ['Normal form', h.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5')], ['As a number', BigInt('0x' + h).toString()]]));
      };
      b.append(card('', input, out));
    }],
  ]);
} });

/* ---------- QR codes ---------- */
tool({ id: 'qr-code', name: 'QR code maker', desc: 'Codes for links, Wi-Fi, contacts and more, in your style.', icon: 'qr-code', cat: 'utils', words: 'barcode wifi vcard contact email sms logo',
  about: 'These codes hold the text itself. They never expire, and nobody can count who scans them.', view(root) {
  const q = s => s.replace(/([\\;,:"])/g, '\\$1'), v = s => s.replace(/([\\;,])/g, '\\$1').replace(/\n/g, '\\n'), T = (id, label, hint, value) => ({ id, label, type: 'text', hint, value });
  const KINDS = [
    ['text', 'Link or text', [T('text', 'Link or text', 'https://', 'https://example.com')], o => o.text],
    ['wifi', 'Wi-Fi', [T('ssid', 'Network name'), { id: 'pw', label: 'Wi-Fi password', type: 'password' }, { id: 'hide', label: 'Hidden network', type: 'check' }], o => o.ssid && `WIFI:T:${o.pw ? 'WPA' : 'nopass'};S:${q(o.ssid)};P:${q(o.pw)};${o.hide ? 'H:true;' : ''};`],
    ['card', 'Contact', [T('name', 'Name'), T('org', 'Company'), T('tel', 'Phone'), T('mail', 'Email'), T('site', 'Website')], o => o.name && ['BEGIN:VCARD', 'VERSION:3.0', `N:${v(o.name)};;;;`, `FN:${v(o.name)}`, o.org && `ORG:${v(o.org)}`, o.tel && `TEL;TYPE=CELL:${o.tel}`, o.mail && `EMAIL:${o.mail}`, o.site && `URL:${o.site}`, 'END:VCARD'].filter(Boolean).join('\n')],
    ['mail', 'Email', [T('to', 'Send to', 'name@example.com'), T('about', 'Subject'), T('body', 'Message')], o => o.to && `mailto:${o.to}${o.about || o.body ? `?subject=${encodeURIComponent(o.about)}&body=${encodeURIComponent(o.body)}` : ''}`],
    ['tel', 'Phone', [T('tel', 'Phone number', '+1 555 0142')], o => o.tel && `tel:${o.tel.replace(/[^\d+]/g, '')}`],
    ['sms', 'Text message', [T('tel', 'Phone number', '+1 555 0142'), T('body', 'Message')], o => o.tel && `SMSTO:${o.tel.replace(/[^\d+]/g, '')}:${o.body}`],
  ];
  let svg = '', text = '', logo = null;
  const pic = el('div', { class: 'qr' }), info = el('p', { class: 'status', role: 'status' });
  const look = optionFields([{ id: 'shape', label: 'Shape', choices: [['square', 'Squares'], ['round', 'Rounded'], ['dots', 'Dots']] }, { id: 'dark', label: 'Colour', type: 'color', value: '#14213d' }, { id: 'light', label: 'Background', type: 'color', value: '#ffffff' }, { id: 'ec', label: 'Still scans when damaged', value: 'M', choices: [['L', 'Low'], ['M', 'Normal'], ['H', 'High']] }, { id: 'px', label: 'Picture size', value: '1024', choices: [['512', 'Small'], ['1024', 'Medium'], ['2048', 'Large']] }], () => draw(), 'qr-look');
  const pick = el('input', { type: 'file', accept: 'image/*', hidden: true, id: 'logo', onchange: async () => { const f = pick.files[0]; pick.value = ''; if (!f) return; try { const i = await loadImage(f), k = 240 / Math.max(i.width, i.height); logo = { url: paint(i, i.width * k, i.height * k).toDataURL('image/png'), k: i.width / i.height }; draw(); } catch (e) { toast(explain(e)); } } });
  const drop = button('Remove logo', () => { logo = null; draw(); }, { hidden: true }, 'x');
  async function draw() {
    await need('qr'); const o = look.read(); drop.hidden = !logo;
    if (!text) { svg = ''; pic.replaceChildren(); info.textContent = 'Fill in the boxes to make a code.'; return; }
    try {
      qrcode.stringToBytes = s => [...new TextEncoder().encode(s)]; const r = qrcode(0, logo ? 'H' : o.ec); r.addData(text); r.make();
      const n = r.getModuleCount(), all = n + 8, eye = (x, y) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7), at = (x, y) => x >= 0 && y >= 0 && x < n && y < n && r.isDark(y, x) && !eye(x, y);
      // The lines and the small target that readers measure from are always solid.
      const mark = (x, y) => x === 6 || y === 6 || (n > 21 && Math.abs(x - n + 7) < 3 && Math.abs(y - n + 7) < 3);
      let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (at(x, y)) {
        const X = x + 4, Y = y + 4;
        if (o.shape === 'square' || (o.shape === 'dots' && mark(x, y))) d += `M${X} ${Y}h1v1h-1z`;
        else if (o.shape === 'dots') d += `M${X + 0.34} ${Y}h.32a.34 .34 0 0 1 .34 .34v.32a.34 .34 0 0 1 -.34 .34h-.32a.34 .34 0 0 1 -.34 -.34v-.32a.34 .34 0 0 1 .34 -.34z`;
        else { // corners are rounded only where nothing touches them
          const [u, e, w, l] = [at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)], c = f => f ? 0 : 0.45, [a, b, g, h] = [c(u || l), c(u || e), c(w || e), c(w || l)];
          d += `M${X + a} ${Y}H${X + 1 - b}${b ? `a${b} ${b} 0 0 1 ${b} ${b}` : ''}V${Y + 1 - g}${g ? `a${g} ${g} 0 0 1 ${-g} ${g}` : ''}H${X + h}${h ? `a${h} ${h} 0 0 1 ${-h} ${-h}` : ''}V${Y + a}${a ? `a${a} ${a} 0 0 1 ${a} ${-a}` : ''}z`;
        }
      }
      const R = o.shape === 'square' ? 0 : 1, eyes = [[4, 4], [n - 3, 4], [4, n - 3]].map(([x, y]) => `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="${R * 1.7}" fill="none" stroke="${o.dark}" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${R * 0.9}" fill="${o.dark}"/>`).join('');
      const s = n * 0.18, lw = logo && s * Math.min(1, logo.k), lh = logo && s * Math.min(1, 1 / logo.k), mid = logo ? `<rect x="${all / 2 - s / 2 - 1}" y="${all / 2 - s / 2 - 1}" width="${s + 2}" height="${s + 2}" rx="1.5" fill="${o.light}"/><image href="${logo.url}" x="${all / 2 - lw / 2}" y="${all / 2 - lh / 2}" width="${lw}" height="${lh}"/>` : '';
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${all} ${all}" width="1024" height="1024"${R ? '' : ' shape-rendering="crispEdges"'}><path fill="${o.light}" d="M0 0h${all}v${all}H0z"/><path fill="${o.dark}" d="${d}"/>${eyes}${mid}</svg>`;
      pic.replaceChildren(el('img', { alt: 'QR code', src: `data:image/svg+xml,${encodeURIComponent(svg)}` }));
      const dark = bright(o.dark), light = bright(o.light);
      info.className = 'status'; info.textContent = `${plural(text.length, 'character')}, ${n} × ${n} squares`;
      if (dark >= light) { info.className = 'status bad'; info.textContent = 'Many phones can’t read a light code on a dark background.'; }
      else if ((light + 0.05) / (dark + 0.05) < 4) { info.className = 'status bad'; info.textContent = 'These colours are close together, so some phones may not read it.'; }
    } catch (e) { console.warn(e); svg = ''; pic.replaceChildren(); info.className = 'status bad'; info.textContent = 'That’s too long for a QR code.'; }
  }
  const png = async () => { const n = +look.read().px; return canvasBlob(paint(await loadImage(new Blob([svg], { type: MIME.svg })), n, n), 'png'); };
  const left = el('div', {});
  root.append(el('div', { class: 'split' }, left, el('div', { class: 'side stay' }, pic, info, button('Download PNG', async () => { if (svg) download('qr-code.png', await png()); }, { class: 'solid' }, 'download'),
    el('div', { class: 'pair' }, button('SVG', () => svg && download('qr-code.svg', make('x.svg', svg).blob), {}, 'download'), button('Copy', async () => { if (!svg) return; try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); toast('Picture copied'); } catch { toast('This browser can’t copy pictures. Use Download instead.'); } }, {}, 'copy')))));
  modes(left, 'qr', KINDS.map(([id, name, opts, build]) => [id, name, b => { const f = optionFields(opts, o => { text = build(o) || ''; draw(); }, 'qr.' + id); b.append(card('What it says', f.box)); text = build(f.read()) || ''; draw(); }]));
  left.append(card('How it looks', look.box, el('div', { class: 'bar' }, button('Add a logo', () => pick.click(), {}, 'image'), drop, pick)));
} });

/* ---------- units ---------- */
const UNITS = {
  Length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, foot: 0.3048, yard: 0.9144, mile: 1609.344, 'nautical mile': 1852 }, Weight: { mg: 1e-6, g: 0.001, kg: 1, tonne: 1000, ounce: 0.028349523125, pound: 0.45359237, stone: 6.35029318 },
  Temperature: { '°C': 0, '°F': 0, K: 0 }, Volume: { ml: 0.001, litre: 1, 'm³': 1000, teaspoon: 0.00492892159375, tablespoon: 0.01478676478125, 'US cup': 0.2365882365, 'US pint': 0.473176473, 'US gallon': 3.785411784, 'UK pint': 0.56826125, 'UK gallon': 4.54609 },
  Area: { 'cm²': 1e-4, 'm²': 1, hectare: 1e4, 'km²': 1e6, 'sq foot': 0.09290304, acre: 4046.8564224, 'sq mile': 2589988.110336 }, Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 1852 / 3600 },
  Data: { byte: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1048576, GiB: 1073741824 }, Time: { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800, year: 31557600 },
  Pressure: { Pa: 1, kPa: 1000, bar: 1e5, psi: 6894.757293168, atm: 101325 }, Energy: { J: 1, kJ: 1000, kcal: 4184, Wh: 3600, kWh: 3.6e6, BTU: 1055.05585262 },
};
const START = { Length: ['inch', 'cm'], Weight: ['pound', 'kg'], Temperature: ['°C', '°F'], Volume: ['US cup', 'ml'], Area: ['sq foot', 'm²'], Speed: ['mph', 'km/h'], Data: ['GB', 'MB'], Time: ['hour', 'minute'], Pressure: ['psi', 'bar'], Energy: ['kcal', 'kJ'] };
function convertUnit(kind, v, from, to) {
  if (kind !== 'Temperature') return v * UNITS[kind][from] / UNITS[kind][to];
  const c = { '°C': v, '°F': (v - 32) / 1.8, K: v - 273.15 }[from]; return { '°C': c, '°F': c * 1.8 + 32, K: c + 273.15 }[to];
}
tool({ id: 'units', name: 'Unit converter', desc: 'Length, weight, temperature, volume and more.', icon: 'ruler', cat: 'utils', words: 'cm inch kg pound celsius fahrenheit psi kcal', view(root) {
  modes(root, 'units', Object.keys(UNITS).map(kind => [kind, kind, box => {
    const u = UNITS[kind], names = Object.keys(u), kept = store.get('unit.' + kind, null) || { n: '1', from: START[kind][0], to: START[kind][1] };
    const list = id => el('select', { id, aria: { label: id === 'u-from' ? 'From' : 'To' } }, names.map(x => el('option', { value: x }, x)));
    const a = number('u-n', kept.n, { aria: { label: 'Amount' } }), b = number('u-m', '', { aria: { label: 'Result' } }), from = list('u-from'), to = list('u-to'), out = el('ul', { class: 'lines two' }), line = el('p', { class: 'say-line', role: 'status' });
    from.value = u[kept.from] == null ? names[0] : kept.from; to.value = u[kept.to] == null ? names[1] : kept.to;
    const raw = x => Number.isFinite(x) ? String(+x.toPrecision(10)) : '';
    const go = back => {
      if (back) a.value = b.value === '' ? '' : raw(convertUnit(kind, +b.value, to.value, from.value)); else b.value = a.value === '' ? '' : raw(convertUnit(kind, +a.value, from.value, to.value));
      store.set('unit.' + kind, { n: a.value, from: from.value, to: to.value });
      const v = a.value === '' ? NaN : +a.value; line.textContent = isNaN(v) ? 'Type a number on either side.' : `${show(v)} ${from.value} = ${show(convertUnit(kind, v, from.value, to.value))} ${to.value}`;
      out.replaceChildren(...(isNaN(v) ? [] : names.filter(t => t !== from.value).map(t => { const r = show(convertUnit(kind, v, from.value, t)); return el('li', { class: t === to.value ? 'on' : null }, el('span', {}, t), el('b', {}, r), iconButton(`Copy ${t}`, 'copy', () => copy(r.replace(/,/g, '')))); })));
    };
    a.oninput = from.onchange = to.onchange = () => go(); b.oninput = () => go(true);
    box.append(el('section', { class: 'answer' }, el('div', { class: 'convert' }, el('div', {}, a, from), iconButton('Swap units', 'arrow-left-right', () => { [from.value, to.value] = [to.value, from.value]; go(); }, { class: 'icon round' }), el('div', {}, b, to)), line), card('In every other unit', out)); go();
  }]));
} });

/* ---------- colour ---------- */
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), toHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const linear = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, bright = h => rgbOf(h).map(linear).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [p, q] = [bright(a), bright(b)].sort((m, n) => n - m); return Math.floor((p + 0.05) / (q + 0.05) * 100) / 100; };
function hslOf(hex) { const [x, y, z] = rgbOf(hex).map(v => v / 255), hi = Math.max(x, y, z), lo = Math.min(x, y, z), d = hi - lo, l = (hi + lo) / 2; return [!d ? 0 : 60 * (hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4), d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l * 100]; }
function hexOfHsl(h, s, l) { s /= 100; l /= 100; const a = s * Math.min(l, 1 - l), f = n => { const k = (n + ((h % 360) + 360) % 360 / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return toHex([f(0), f(8), f(4)]); }
function oklch(hex) { const [r, g, b] = rgbOf(hex).map(linear), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b), A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s, c = Math.hypot(A, B); return `oklch(${((0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) * 100).toFixed(1)}% ${c.toFixed(3)} ${c < 0.0005 ? 0 : Math.round((Math.atan2(B, A) * 180 / Math.PI + 360) % 360)})`; }
tool({ id: 'colour', name: 'Colour converter', desc: 'Every format, matching colours, shades and a contrast check.', icon: 'pipette', cat: 'utils', words: 'color hex rgb hsl oklch cmyk contrast shades palette', view(root) {
  let hex = store.get('colour', '#3b6cf6'), [h, s, l] = hslOf(hex);
  const a = answer(), code = el('input', { type: 'text', id: 'c-hex', aria: { label: 'HEX colour' }, spellcheck: false }), pick = el('input', { type: 'color', id: 'c-a', aria: { label: 'Pick a colour' } }), codes = el('div', {}), chips = el('div', { class: 'ramps' }), test = el('div', {});
  const slider = (id, label, max) => el('input', { type: 'range', id, min: 0, max, class: 'track', aria: { label } }), H = slider('c-h', 'Hue', 360), S = slider('c-s', 'Saturation', 100), L = slider('c-l', 'Lightness', 100), back = el('input', { type: 'color', id: 'c-b', value: store.get('colour.back', '#ffffff') });
  a.box.classList.add('paint'); a.value.replaceChildren(code); a.side.append(pick);
  if (window.EyeDropper) a.side.append(button('Pick from screen', async () => { try { set((await new EyeDropper().open()).sRGBHex); } catch { /* cancelled */ } }, {}, 'pipette'));
  const ramp = (name, list) => el('div', {}, el('span', { class: 'label' }, name), el('div', { class: 'ramp' }, list.map(c => el('button', { type: 'button', title: `Use ${c}`, style: `background:${c};color:${contrast(c, '#ffffff') > 4 ? '#fff' : '#111'}`, onclick: () => set(c) }, c))));
  function draw(typing) {
    store.set('colour', hex); a.box.style.setProperty('--paint', hex); a.box.style.setProperty('--on', contrast(hex, '#ffffff') >= 4 ? '#ffffff' : '#111318'); if (!typing) code.value = hex; pick.value = hex; H.value = h; S.value = s; L.value = l;
    H.style.setProperty('--track', 'linear-gradient(90deg,red,#ff0,lime,cyan,blue,#f0f,red)'); S.style.setProperty('--track', `linear-gradient(90deg,${hexOfHsl(h, 0, l)},${hexOfHsl(h, 100, l)})`); L.style.setProperty('--track', `linear-gradient(90deg,#000,${hexOfHsl(h, s, 50)},#fff)`);
    const [r, g, b] = rgbOf(hex), k = 1 - Math.max(r, g, b) / 255, ink = v => k === 1 ? 0 : Math.round((1 - v / 255 - k) / (1 - k) * 100);
    codes.replaceChildren(facts([['HEX', hex], ['RGB', `rgb(${r} ${g} ${b})`], ['HSL', `hsl(${Math.round(h)} ${Math.round(s)}% ${Math.round(l)}%)`], ['OKLCH', oklch(hex)], ['CMYK, about', `${ink(r)}% ${ink(g)}% ${ink(b)}% ${Math.round(k * 100)}%`]]));
    const turn = n => hexOfHsl(h + n, s, l);
    chips.replaceChildren(ramp('Shades', [95, 86, 76, 66, 56, 46, 36, 26, 16].map(x => hexOfHsl(h, s, x))), ramp('Opposite', [hex, turn(180)]), ramp('Neighbours', [turn(-30), hex, turn(30)]), ramp('Three apart', [hex, turn(120), turn(240)]));
    const c = contrast(hex, back.value), row = (ok, t) => el('li', { class: ok ? 'pass' : 'fail' }, icon(ok ? 'check' : 'x'), t);
    test.replaceChildren(el('div', { class: 'swatch', style: `background:${back.value};color:${hex}` }, el('b', {}, 'Large heading'), el('p', {}, 'Normal text at the size most pages use.')), el('ul', { class: 'checks' }, el('li', {}, el('b', {}, `${c}:1`)), row(c >= 3, 'Large text'), row(c >= 4.5, 'Normal text'), row(c >= 7, 'Strictest rule')));
  }
  function set(v, typing) { hex = v.toLowerCase(); [h, s, l] = hslOf(hex); draw(typing); }
  code.oninput = () => { let v = code.value.trim().replace(/^#?/, '#'); if (/^#[\da-f]{3}$/i.test(v)) v = '#' + [...v.slice(1)].map(c => c + c).join(''); if (/^#[\da-f]{6}$/i.test(v)) set(v, true); };
  pick.oninput = () => set(pick.value); H.oninput = S.oninput = L.oninput = () => { h = +H.value; s = +S.value; l = +L.value; hex = hexOfHsl(h, s, l); draw(); }; back.oninput = () => { store.set('colour.back', back.value); draw(); };
  a.foot.append(el('div', { class: 'tracks' }, H, S, L)); root.append(a.box, card('Copy it as', codes), card('Goes well with', chips), card('Can people read it?', field('Background', back), test)); draw();
} });

/* ---------- dates ---------- */
const isoDay = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, dayAt = s => { const [y, m, n] = s.split('-').map(Number); return new Date(y, m - 1, n, 12); };
const addMonths = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1, 12); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
const daysApart = (p, q) => Math.round((q - p) / 864e5);
function apart(p, q) { let m = (q.getFullYear() - p.getFullYear()) * 12 + q.getMonth() - p.getMonth(); if (addMonths(p, m) > q) m--; return { y: Math.floor(m / 12), m: m % 12, d: daysApart(addMonths(p, m), q), months: m }; }
const inFull = t => [[t.y, 'year'], [t.m, 'month'], [t.d, 'day']].filter(x => x[0]).map(x => plural(...x)).join(', ') || 'Same day';
const weekdays = (p, q) => { const n = daysApart(p, q), full = Math.floor(n / 7); let w = full * 5; for (let i = 0, d = p.getDay(); i < n % 7; i++, d++) if (d % 7 % 6) w++; return w; };
const weekNo = d => { const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); x.setUTCDate(x.getUTCDate() + 4 - (x.getUTCDay() || 7)); return Math.ceil(((x - Date.UTC(x.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
tool({ id: 'dates', name: 'Date calculator', desc: 'Days between dates, add or take away time, and exact age.', icon: 'calendar-days', cat: 'utils', words: 'age difference add days birthday countdown weekdays', view(root) {
  const today = dayAt(isoDay(new Date())), long = d => d.toLocaleDateString([], { dateStyle: 'full' }), date = (id, v) => el('input', { type: 'date', id, value: v, max: '9999-12-31' });
  const quick = (list, set) => el('div', { class: 'quick' }, list.map(([t, v]) => button(t, () => set(v))));
  modes(root, 'dates', [
    ['between', 'Days between', b => {
      const x = date('d-a', isoDay(today)), y = date('d-b', isoDay(new Date(today.getFullYear(), 11, 31, 12) > today ? new Date(today.getFullYear(), 11, 31, 12) : addMonths(today, 1))), a = answer(), out = el('div', {});
      const go = () => {
        if (!x.value || !y.value) return; let p = dayAt(x.value), q = dayAt(y.value); const past = p > q; if (past) [p, q] = [q, p]; const n = daysApart(p, q), t = apart(p, q);
        a.label.textContent = past ? 'The second date is earlier, by' : 'Between them'; a.value.textContent = plural(n, 'day'); a.foot.replaceChildren(...(t.months ? [el('p', {}, inFull(t))] : []));
        out.replaceChildren(facts([['Weekdays', weekdays(p, q).toLocaleString()], ['Weekend days', (n - weekdays(p, q)).toLocaleString()], ['Weeks', n < 7 ? 'Less than one' : `${Math.floor(n / 7).toLocaleString()}${n % 7 ? ` and ${plural(n % 7, 'day')}` : ''}`], ['Hours', (n * 24).toLocaleString()], ['Counting both days', plural(n + 1, 'day')]]));
      };
      x.oninput = y.oninput = go; b.append(a.box, card('', el('div', { class: 'options' }, field('First date', x), field('Second date', y)), quick([['Swap', 0], ['First is today', 1], ['Until New Year', 2]], k => { if (!k) [x.value, y.value] = [y.value, x.value]; else x.value = isoDay(today); if (k === 2) y.value = `${today.getFullYear() + 1}-01-01`; go(); })), card('Another way to say it', out)); go();
    }],
    ['add', 'Add or take away', b => {
      const x = date('d-from', isoDay(today)), n = number('d-n', 30, { step: 1 }), unit = el('select', { id: 'd-unit' }, [['d', 'Days'], ['w', 'Weeks'], ['m', 'Months'], ['y', 'Years'], ['b', 'Working days']].map(([v, t]) => el('option', { value: v }, t))), a = answer(), out = el('div', {});
      const go = () => {
        const k = Math.trunc(n.valueAsNumber); if (!x.value || isNaN(k) || Math.abs(k) > 200000) return; const p = dayAt(x.value); let d = new Date(p);
        if (unit.value === 'd') d.setDate(d.getDate() + k); else if (unit.value === 'w') d.setDate(d.getDate() + 7 * k); else if (unit.value === 'm') d = addMonths(p, k); else if (unit.value === 'y') d = addMonths(p, 12 * k); else for (let i = Math.abs(k); i > 0;) { d.setDate(d.getDate() + Math.sign(k)); if (d.getDay() % 6) i--; }
        if (isNaN(d)) return; const far = daysApart(today, d);
        a.label.textContent = `${long(p)} ${k < 0 ? 'minus' : 'plus'} ${Math.abs(k).toLocaleString()} ${unit.selectedOptions[0].textContent.toLowerCase()}`; a.value.textContent = long(d); a.foot.replaceChildren(el('p', {}, !far ? 'That’s today.' : far > 0 ? `${plural(far, 'day')} from today` : `${plural(-far, 'day')} ago`));
        out.replaceChildren(facts([['Short form', isoDay(d)], ['Week of the year', weekNo(d)], ['Day of the year', daysApart(new Date(d.getFullYear(), 0, 1, 12), d) + 1]]));
      };
      x.oninput = n.oninput = unit.onchange = go; b.append(a.box, card('', el('div', { class: 'options' }, field('Start from', x), field('How many (use - to go back)', n), field('Of', unit)), quick([['2 weeks', [2, 'w']], ['30 days', [30, 'd']], ['90 days', [90, 'd']], ['6 months', [6, 'm']], ['1 year', [1, 'y']], ['10 working days', [10, 'b']]], ([v, u]) => { n.value = v; unit.value = u; go(); })), card('More about that day', out)); go();
    }],
    ['age', 'Age', b => {
      const x = date('d-born', '2000-01-01'), y = date('d-on', isoDay(today)), a = answer(), out = el('div', {});
      const go = () => {
        if (!x.value || !y.value) return; const p = dayAt(x.value), q = dayAt(y.value); if (p > q) { a.label.textContent = ''; a.value.textContent = 'Not born yet'; a.foot.replaceChildren(); return out.replaceChildren(); }
        const t = apart(p, q), n = daysApart(p, q), same = addMonths(p, t.y * 12), next = +same === +q ? q : addMonths(p, (t.y + 1) * 12), left = daysApart(q, next);
        a.label.textContent = 'Age'; a.value.textContent = plural(t.y, 'year'); a.foot.replaceChildren(el('p', {}, inFull(t)));
        out.replaceChildren(facts([['Next birthday', left ? `In ${plural(left, 'day')}, on a ${next.toLocaleDateString([], { weekday: 'long' })}` : 'Today. Happy birthday!'], ['Born on a', p.toLocaleDateString([], { weekday: 'long' })], ['In days', n.toLocaleString()], ['In weeks', Math.floor(n / 7).toLocaleString()], ['In months', t.months.toLocaleString()], ['10,000 days old on', (d => { d.setDate(d.getDate() + 10000); return d.toLocaleDateString([], { dateStyle: 'medium' }); })(new Date(p))]]));
      };
      x.oninput = y.oninput = go; b.append(a.box, card('', el('div', { class: 'options' }, field('Date of birth', x), field('Age on', y))), card('More', out)); go();
    }],
  ]);
} });

/* ---------- percentages ---------- */
tool({ id: 'percent', name: 'Percentage calculator', desc: 'Percentages, changes, discounts, tax and splitting a bill.', icon: 'percent', cat: 'utils', words: 'discount tip increase vat tax margin split bill', view(root) {
  const money = x => Number.isFinite(x) ? x.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '–', plain = x => Number.isFinite(x) ? (+x.toFixed(4)).toLocaleString('en', { maximumFractionDigits: 4 }) : '–';
  /* One question in words with boxes in it. parts: text, or [start value, label]. work gives [answer, small print]. */
  const sum = (id, title, parts, work) => {
    const kept = store.get('percent.' + id, []); let k = 0; const boxes = [], big = el('b', { class: 'sum', role: 'status' }), small = el('small', {});
    const line = el('p', { class: 'sentence' }, parts.map(p => { if (typeof p === 'string') return p; const i = number(`p-${id}-${k}`, kept[k++] ?? p[0], { aria: { label: p[1] }, oninput: () => go() }); boxes.push(i); return i; }));
    const go = () => { const v = boxes.map(b => b.valueAsNumber); store.set('percent.' + id, boxes.map(b => b.value)); const [x, y] = v.some(isNaN) ? ['–', ''] : work(...v); big.textContent = x; small.textContent = y || ''; };
    go(); return el('section', { class: 'card sum-card' }, el('h2', {}, title), line, el('div', { class: 'sum-row' }, el('div', { class: 'grow' }, big, small), iconButton('Copy the answer', 'copy', () => copy(big.textContent.replace(/,/g, '')))));
  };
  root.append(el('div', { class: 'sums' },
    sum('of', 'Percent of a number', [[20, 'Percent'], '% of ', [150, 'Number']], (a, b) => [plain(a * b / 100), `Leaves ${plain(b - a * b / 100)}`]),
    sum('share', 'One number as a share of another', [[30, 'Part'], ' out of ', [120, 'Whole']], (a, b) => [`${plain(a / b * 100)}%`, `${plain(100 - a / b * 100)}% is left`]),
    sum('change', 'Change between two numbers', ['From ', [80, 'Before'], ' to ', [100, 'After']], (a, b) => [`${b > a ? '+' : ''}${plain((b - a) / Math.abs(a) * 100)}%`, b === a ? 'No change' : `${b > a ? 'Up' : 'Down'} by ${plain(Math.abs(b - a))}`]),
    sum('back', 'Find the original', [[90, 'Price now'], ' is after ', [25, 'Percent off'], '% off'], (a, b) => [plain(a / (1 - b / 100)), 'The number before the cut']),
    sum('sale', 'Discount', ['Price ', [59.99, 'Price'], ' less ', [30, 'Percent off'], '%'], (a, b) => [money(a * (1 - b / 100)), `You save ${money(a * b / 100)}`]),
    sum('tax', 'Add tax', ['Price ', [100, 'Price'], ' plus ', [20, 'Tax percent'], '%'], (a, b) => [money(a * (1 + b / 100)), `Tax is ${money(a * b / 100)}. If the price already includes it, it’s ${money(a - a / (1 + b / 100))} of that.`]),
    sum('tip', 'Tip and split', ['Bill ', [84, 'Bill'], ' tip ', [15, 'Tip percent'], '% for ', [4, 'People'], ' people'], (a, b, n) => n < 1 ? ['–', 'At least one person'] : [`${money(a * (1 + b / 100) / n)} each`, `Tip ${money(a * b / 100)}, total ${money(a * (1 + b / 100))}`]),
    sum('margin', 'Profit margin', ['Cost ', [40, 'Cost'], ' sold for ', [60, 'Sale price']], (a, b) => [`${plain((b - a) / b * 100)}%`, `Profit ${money(b - a)}, marked up ${plain((b - a) / a * 100)}%`])));
} });
