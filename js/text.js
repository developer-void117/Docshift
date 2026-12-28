'use strict';
/* Text, data, developer, security and everyday tools. */

const facts = list => el('dl', { class: 'facts' }, list.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, String(v), iconButton(`Copy ${k}`, 'copy', () => copy(String(v)))))));
const asText = list => list.map(([k, v]) => `${k}: ${v}`).join('\n');
const listing = list => ({ text: asText(list), node: facts(list) });
const jsonError = (s, e) => {
  const at = /position (\d+)/.exec(e.message)?.[1];
  return new Problem(at ? `Not valid JSON: problem on line ${s.slice(0, at).split('\n').length}. ${e.message}` : `Not valid JSON. ${e.message}`);
};
const readJson = s => { try { return JSON.parse(s); } catch (e) { throw jsonError(s, e); } };
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;
const toBase64 = b => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const fromBase64 = s => { try { return Uint8Array.from(atob(s.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); } catch { throw new Problem('That isn’t valid Base64.'); } };

/* ---------- data ---------- */
const SAMPLE = '{"name":"Example","tags":["one","two"],"size":{"w":10,"h":20}}';
tool({ id: 'json-format', name: 'JSON formatter', desc: 'Tidy, check, sort or shrink JSON.', icon: 'braces', cat: 'data', words: 'beautify validate minify pretty', sample: SAMPLE, ext: () => 'json', takes: ['json'],
  opts: [{ id: 'space', label: 'Layout', choices: [['2', '2 spaces'], ['4', '4 spaces'], ['tab', 'Tabs'], ['0', 'One line']] }, { id: 'sort', label: 'Sort keys A to Z', type: 'check' }],
  fn(s, o) { if (!s.trim()) return ''; const v = readJson(s), t = JSON.stringify(o.sort ? sortKeys(v) : v, null, o.space === 'tab' ? '\t' : +o.space); return { text: t, info: `Valid JSON, ${size(new Blob([t]).size)}` }; } });
tool({ id: 'json-csv', name: 'JSON and CSV', desc: 'Turn JSON into CSV, or CSV into JSON.', icon: 'refresh-cw', cat: 'data', words: 'convert table', sample: '[{"item":"Pen","price":1.2},{"item":"Lamp","price":28}]', ext: o => o.to,
  opts: [{ id: 'to', label: 'Make', choices: [['csv', 'CSV from JSON'], ['json', 'JSON from CSV']] }],
  async fn(s, o) {
    if (!s.trim()) return ''; await need('xlsx');
    if (o.to === 'csv') { const j = readJson(s); return XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet((Array.isArray(j) ? j : [j]).map(x => flat(x)))); }
    const b = XLSX.read(s, { type: 'string', raw: true }); return JSON.stringify(XLSX.utils.sheet_to_json(b.Sheets[b.SheetNames[0]], { defval: '' }), null, 2);
  } });
tool({ id: 'json-yaml', name: 'JSON and YAML', desc: 'Turn JSON into YAML, or YAML into JSON.', icon: 'file-code', cat: 'data', words: 'yml convert', sample: SAMPLE, ext: o => o.to, opts: [{ id: 'to', label: 'Make', choices: [['yaml', 'YAML from JSON'], ['json', 'JSON from YAML']] }],
  async fn(s, o) { if (!s.trim()) return ''; await need('yaml'); if (o.to === 'yaml') return jsyaml.dump(readJson(s), { lineWidth: -1 }); try { return JSON.stringify(jsyaml.load(s), null, 2); } catch (e) { throw new Problem(`Not valid YAML. ${e.reason || ''} ${e.mark ? `Line ${e.mark.line + 1}.` : ''}`); } } });

/* ---------- text ---------- */
tool({ id: 'word-count', name: 'Word counter', desc: 'Count words, characters, sentences and reading time.', icon: 'type', cat: 'text', words: 'characters letters length', noCopy: true,
  fn(s) {
    const seg = (g, f = () => true) => { let n = 0; for (const x of new Intl.Segmenter(undefined, { granularity: g }).segment(s)) if (f(x)) n++; return n; };
    const words = seg('word', x => x.isWordLike), m = words / 230;
    return listing([['Words', words.toLocaleString()], ['Characters', seg('grapheme').toLocaleString()], ['Without spaces', [...s.replace(/\s/g, '')].length.toLocaleString()], ['Sentences', seg('sentence', x => x.segment.trim()).toLocaleString()], ['Paragraphs', s.split(/\n\s*\n/).filter(p => p.trim()).length], ['Reading time', m < 1 ? `${Math.ceil(m * 60)} sec` : `${Math.round(m)} min`]]);
  } });
const wordsIn = s => s.replace(/([a-z\d])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => w.toLowerCase());
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);
tool({ id: 'change-case', name: 'Change case', desc: 'UPPER, lower, Title, camelCase, snake_case and more.', icon: 'case-sensitive', cat: 'text', words: 'uppercase lowercase capitalise', sample: 'the quick brown fox',
  opts: [{ id: 'to', label: 'Change to', choices: [['upper', 'UPPER CASE'], ['lower', 'lower case'], ['title', 'Title Case'], ['sentence', 'Sentence case'], ['camel', 'camelCase'], ['pascal', 'PascalCase'], ['snake', 'snake_case'], ['kebab', 'kebab-case'], ['constant', 'CONSTANT_CASE']] }],
  fn: (s, o) => ({ upper: () => s.toLocaleUpperCase(), lower: () => s.toLocaleLowerCase(), title: () => s.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()), sentence: () => s.toLowerCase().replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) }[o.to]
    || (() => s.split('\n').map(l => { const w = wordsIn(l); return { camel: w.map((x, i) => i ? cap(x) : x).join(''), pascal: w.map(cap).join(''), snake: w.join('_'), kebab: w.join('-'), constant: w.join('_').toUpperCase() }[o.to]; }).join('\n')))() });
tool({ id: 'clean-lines', name: 'Sort and clean lines', desc: 'Sort, remove duplicates, trim or number lines.', icon: 'list-ordered', cat: 'text', words: 'dedupe duplicate order list blank', sample: 'pear\napple\n\npear\nfig',
  opts: [{ id: 'order', label: 'Order', choices: [['keep', 'Keep order'], ['az', 'A to Z'], ['za', 'Z to A'], ['short', 'Shortest first'], ['mix', 'Shuffle']] }, { id: 'one', label: 'Remove duplicates', type: 'check', value: true }, { id: 'blank', label: 'Remove empty lines', type: 'check', value: true }, { id: 'trim', label: 'Trim spaces', type: 'check', value: true }, { id: 'num', label: 'Number the lines', type: 'check' }],
  fn(s, o) {
    let l = s ? s.split(/\r?\n/) : []; const n = l.length;
    if (o.trim) l = l.map(x => x.trim()); if (o.blank) l = l.filter(x => x.trim()); if (o.one) { const seen = new Set(); l = l.filter(x => !x.trim() || (!seen.has(x) && seen.add(x))); }
    const c = (a, b) => a.localeCompare(b, undefined, { numeric: true }); if (o.order === 'az') l.sort(c); if (o.order === 'za') l.sort((a, b) => c(b, a)); if (o.order === 'short') l.sort((a, b) => a.length - b.length);
    if (o.order === 'mix') for (let i = l.length - 1; i > 0; i--) { const j = below(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
    return { text: (o.num ? l.map((x, i) => `${i + 1}. ${x}`) : l).join('\n'), info: `${plural(n, 'line')} in, ${l.length.toLocaleString()} out` };
  } });
tool({ id: 'compare-text', name: 'Compare text', desc: 'See exactly what changed between two texts.', icon: 'git-compare', cat: 'text', words: 'diff difference', two: true, sample: 'The meeting is on Monday.\nBring a laptop.', sample2: 'The meeting is on Tuesday.\nBring a laptop.\nLunch is included.', hint: 'Original text', hint2: 'Changed text', noCopy: true, opts: [{ id: 'by', label: 'Compare by', choices: [['words', 'Words'], ['lines', 'Lines'], ['chars', 'Characters']] }],
  async fn(a, o, b) {
    await need('diff');
    if (a.length + b.length > 400000) o.by = 'lines';
    const parts = { words: Diff.diffWordsWithSpace, lines: Diff.diffLines, chars: Diff.diffChars }[o.by](a, b, { timeout: 4000 });
    if (!parts) throw new Problem('These texts are too different to compare this way. Try “Lines”.');
    const n = parts.filter(p => p.added || p.removed).length;
    return { node: el('div', { class: 'diff' }, parts.map(p => p.added ? el('ins', {}, p.value) : p.removed ? el('del', {}, p.value) : p.value)), info: n ? plural(n, 'change') : 'The texts are the same.' };
  } });
tool({ id: 'find-replace', name: 'Find and replace', desc: 'Swap words across a long text.', icon: 'search', cat: 'text', words: 'substitute', opts: [{ id: 'find', label: 'Find', type: 'text' }, { id: 'to', label: 'Replace with', type: 'text' }, { id: 'case', label: 'Match capitals', type: 'check' }, { id: 'whole', label: 'Whole words only', type: 'check' }],
  fn(s, o) { if (!o.find) return { text: s, info: 'Type what to find.' }; let n = 0; const e = o.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const text = s.replace(new RegExp(o.whole ? `(?<![\\p{L}\\p{N}_])${e}(?![\\p{L}\\p{N}_])` : e, o.case ? 'gu' : 'giu'), () => (n++, o.to)); return { text, info: `${n.toLocaleString()} replaced` }; } });
tool({ id: 'markdown-preview', name: 'Markdown preview', desc: 'Write Markdown and see it formatted.', icon: 'file-code', cat: 'text', words: 'md editor', sample: '# Shopping\n\n- Bread\n- **Fresh** milk\n\n| Item | Price |\n|---|---|\n| Bread | 2.40 |', ext: () => 'html', takes: ['md'],
  async fn(s) { await need('marked', 'purify'); const h = clean(marked.parse(s)), d = el('div', { class: 'prose' }); d.innerHTML = h; for (const a of d.querySelectorAll('a')) { a.target = '_blank'; a.rel = 'noopener'; } return { text: h, node: d }; } });
tool({ id: 'extract', name: 'Pull out links and emails', desc: 'Find every email, link or number in a text.', icon: 'search-code', cat: 'text', words: 'extract url address phone', sample: 'Write to hello@example.com or see https://example.com/help. Call 555-0142.', opts: [{ id: 'what', label: 'Find', choices: [['mail', 'Email addresses'], ['url', 'Links'], ['num', 'Numbers']] }],
  fn(s, o) { const l = [...new Set(s.match({ mail: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu, url: /https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g, num: /-?\d+(?:[,.]\d+)*/g }[o.what]) || [])]; return { text: l.join('\n'), info: `${l.length} found` }; } });

/* ---------- developer ---------- */
tool({ id: 'base64', name: 'Base64', desc: 'Encode text to Base64, or decode it.', icon: 'binary', cat: 'dev', words: 'encode decode', sample: 'Hello', opts: [{ id: 'to', label: 'Do', choices: [['en', 'Encode'], ['de', 'Decode']] }, { id: 'url', label: 'Safe for links', type: 'check', show: o => o.to === 'en' }],
  fn(s, o) { if (o.to === 'de') return new TextDecoder().decode(fromBase64(s)); const b = toBase64(new TextEncoder().encode(s)); return o.url ? b.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b; } });
tool({ id: 'file-base64', name: 'File to Base64', desc: 'Turn a file or image into a data link for code.', icon: 'file-code', cat: 'dev', words: 'data uri embed', each: true, async run(f) { if (f.size > 20e6) throw new Problem('Keep it under 20 MB.'); return [make(`${f.name}.txt`, `data:${f.type || MIME[extOf(f.name)] || 'application/octet-stream'};base64,${toBase64(await bytes(f))}`)]; } });
tool({ id: 'url-code', name: 'Link encoder', desc: 'Encode or decode text for web addresses.', icon: 'link', cat: 'dev', words: 'url encode decode percent', sample: 'café & cake?', opts: [{ id: 'to', label: 'Do', choices: [['en', 'Encode'], ['de', 'Decode']] }], fn(s, o) { try { return o.to === 'en' ? encodeURIComponent(s) : decodeURIComponent(s.replace(/\+/g, ' ')); } catch { throw new Problem('That isn’t valid link encoding.'); } } });
tool({ id: 'regex', name: 'Regex tester', desc: 'Try a regular expression and see what it matches.', icon: 'search-code', cat: 'dev', words: 'regular expression pattern', sample: 'Order 1042 shipped on 2026-05-14.\nOrder 1043 is waiting.', noCopy: true, opts: [{ id: 'exp', label: 'Pattern', type: 'text', value: '\\d+' }, { id: 'flags', label: 'Flags', type: 'text', value: 'g' }],
  async fn(s, o) {
    if (!o.exp) return { info: 'Type a pattern.' };
    try { new RegExp(o.exp, o.flags); } catch (e) { throw new Problem(e.message); }
    // Runs apart from the page, so a slow pattern can be stopped.
    const found = await new Promise((ok, bad) => {
      const url = URL.createObjectURL(new Blob(['onmessage=({data:[e,f,s]})=>{const o=[],r=new RegExp(e,f);if(!f.includes("g")&&!f.includes("y")){const m=r.exec(s);if(m)o.push([m.index,m[0],...m.slice(1)])}else for(const m of s.matchAll(new RegExp(e,f.includes("g")?f:f+"g"))){o.push([m.index,m[0],...m.slice(1)]);if(o.length>=5000)break}postMessage(o)}'], { type: 'text/javascript' }));
      const w = new Worker(url), end = () => { w.terminate(); clearTimeout(t); URL.revokeObjectURL(url); }, t = setTimeout(() => { end(); bad(new Problem('This pattern takes too long on this text.')); }, 2000);
      w.onmessage = e => { end(); ok(e.data); }; w.onerror = () => { end(); bad(new Problem('This pattern couldn’t be run.')); }; w.postMessage([o.exp, o.flags, s]);
    });
    const out = []; let at = 0;
    for (const [i, m] of found) { out.push(s.slice(at, i), el('mark', {}, m)); at = i + m.length; }
    out.push(s.slice(at));
    const groups = found.filter(m => m.length > 2).slice(0, 50).map((m, i) => `${i + 1}. ${m.slice(2).map(x => x ?? '–').join(' | ')}`);
    return { node: el('div', { class: 'diff' }, out, groups.length ? el('pre', {}, `Groups\n${groups.join('\n')}`) : null), info: plural(found.length, 'match').replace('matchs', 'matches') };
  } });
tool({ id: 'timestamp', name: 'Timestamp converter', desc: 'Turn Unix time into dates, and back.', icon: 'timer', cat: 'dev', words: 'epoch unix date iso', sample: '1767225600', hint: 'A Unix time or a date', noCopy: true,
  fn(s) { s = s.trim(); if (!s) return ''; const n = /^-?\d+$/.test(s) ? +s * (Math.abs(+s) < 1e11 ? 1000 : 1) : Date.parse(s), d = new Date(n); if (isNaN(d)) throw new Problem('That isn’t a date or a Unix time.'); return listing([['Your time', d.toLocaleString([], { dateStyle: 'full', timeStyle: 'long' })], ['UTC', d.toUTCString()], ['ISO', d.toISOString()], ['Unix seconds', Math.floor(n / 1000)], ['Milliseconds', n]]); } });
tool({ id: 'number-base', name: 'Number bases', desc: 'Binary, octal, decimal and hex side by side.', icon: 'hash', cat: 'dev', words: 'binary hexadecimal convert', sample: '255', noCopy: true, opts: [{ id: 'from', label: 'Your number is', choices: [['10', 'Decimal'], ['2', 'Binary'], ['8', 'Octal'], ['16', 'Hex']] }],
  fn(s, o) { s = s.trim().replace(/[\s_,]/g, ''); if (!s) return ''; let n; try { const neg = s.startsWith('-'); s = s.replace(/^-/, '').replace(/^0[xbo]/i, m => o.from === '10' ? m : ''); if (!s) throw 0; n = BigInt({ 2: '0b', 8: '0o', 16: '0x', 10: '' }[o.from] + s); if (neg) n = -n; } catch { throw new Problem('That number doesn’t fit the chosen base.'); } return listing([['Decimal', n], ['Binary', n.toString(2)], ['Octal', n.toString(8)], ['Hex', n.toString(16).toUpperCase()]]); } });
tool({ id: 'jwt', name: 'JWT reader', desc: 'See what’s inside a JSON web token.', icon: 'key-round', cat: 'dev', words: 'token decode', private: true, hint: 'Paste a token', about: 'This only reads the token. It doesn’t check its signature, and nothing you paste is saved.',
  fn(s) { s = s.trim(); if (!s) return ''; const p = s.split('.'); if (p.length < 2) throw new Problem('That isn’t a JWT: it needs parts separated by dots.'); const part = x => { try { return JSON.parse(new TextDecoder().decode(fromBase64(x))); } catch { throw new Problem('That token couldn’t be read.'); } }; const h = part(p[0]), b = part(p[1]); return { text: `Header\n${JSON.stringify(h, null, 2)}\n\nContents\n${JSON.stringify(b, null, 2)}`, info: b.exp ? `${b.exp * 1000 < Date.now() ? 'Expired' : 'Expires'} ${new Date(b.exp * 1000).toLocaleString()}` : '' }; } });

/* ---------- security ---------- */
/* An even random number below n. */
function below(n) { const a = new Uint32Array(1), top = Math.floor(2 ** 32 / n) * n; do crypto.getRandomValues(a); while (a[0] >= top); return a[0] % n; }
const maker = (t, make_) => tool({ ...t, private: true, view(root) {
  const out = el('div', { class: 'big-out', role: 'status' }), info = el('p', { class: 'status' }); let text = '';
  const go = () => { const r = make_(f.read()); text = r.text; out.replaceChildren(text); info.textContent = r.info || ''; };
  const f = optionFields(t.opts, () => go(), t.id);
  root.append(out, el('div', { class: 'bar' }, button('Copy', () => copy(text), { class: 'solid' }, 'copy'), button('New', () => go(), {}, 'refresh-cw')), info, f.box); go();
} });
maker({ id: 'password', name: 'Password generator', desc: 'Make strong passwords that are never saved.', icon: 'key-round', cat: 'security', words: 'random secure', opts: [{ id: 'n', label: 'Length', type: 'range', min: 8, max: 64, value: 20 }, { id: 'big', label: 'Capital letters', type: 'check', value: true }, { id: 'num', label: 'Numbers', type: 'check', value: true }, { id: 'sym', label: 'Symbols', type: 'check', value: true }, { id: 'clear', label: 'Skip look-alikes (l, 1, O, 0)', type: 'check', value: true }] },
  o => {
    const strip = s => o.clear ? s.replace(/[lI1O0o]/g, '') : s, sets = ['abcdefghijklmnopqrstuvwxyz', o.big && 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', o.num && '0123456789', o.sym && '!@#$%^&*-_=+?'].filter(Boolean).map(strip), all = sets.join('');
    let text; do text = Array.from({ length: o.n }, () => all[below(all.length)]).join(''); while (!sets.every(s => [...text].some(c => s.includes(c)))); // at least one of each kind
    const bits = Math.floor(o.n * Math.log2(all.length)); return { text, info: `${bits < 60 ? 'Fair' : bits < 90 ? 'Strong' : 'Very strong'}: about ${bits} bits of randomness` };
  });
maker({ id: 'uuid', name: 'UUID generator', desc: 'Make unique IDs, one or many.', icon: 'fingerprint', cat: 'dev', words: 'guid id random', opts: [{ id: 'n', label: 'How many', type: 'number', value: 1, min: 1, max: 500 }, { id: 'up', label: 'Capital letters', type: 'check' }] }, o => {
  const one = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = [...b].map(x => x.toString(16).padStart(2, '0')).join(''); return h.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5'); };
  const t = Array.from({ length: Math.max(1, Math.min(500, o.n || 1)) }, one).join('\n'); return { text: o.up ? t.toUpperCase() : t };
});
const hexOf = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const subtle = () => { if (!globalThis.crypto?.subtle) throw new Problem('This browser only allows encryption on secure pages. Open the app from its folder or over https.'); return crypto.subtle; };
tool({ id: 'hash-text', name: 'Hash text', desc: 'Get the SHA fingerprint of a text.', icon: 'hash', cat: 'security', words: 'sha256 sha1 checksum', private: true, noCopy: true, async fn(s) { const b = new TextEncoder().encode(s); return listing(await Promise.all(['SHA-256', 'SHA-512', 'SHA-1'].map(async a => [a, hexOf(await subtle().digest(a, b))]))); } });
tool({ id: 'check-file', name: 'Check a file', desc: 'Get a file’s SHA-256 to confirm it’s genuine.', icon: 'shield-check', cat: 'security', words: 'checksum hash verify download', each: true, private: true, verb: 'Check', opts: [{ id: 'want', label: 'Expected SHA-256 (optional)', type: 'text' }],
  async run(f, o) { const h = hexOf(await subtle().digest('SHA-256', await f.arrayBuffer())), w = o.want.trim().toLowerCase(); return [make(`${f.name}.sha256.txt`, `${h}  ${f.name}\n`, w ? (w === h ? `Match: ${h}` : `Doesn't match. This file is ${h}`) : h)]; } });

/* Locked files: "DSH1", 16-byte salt, 12-byte IV, then AES-256-GCM data. The key comes
   from the password with PBKDF2 (SHA-256, 600,000 rounds). */
const MAGIC = 'DSH1';
async function keyFrom(password, salt) { const s = subtle(), k = await s.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']); return s.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
tool({ id: 'lock-file', name: 'Lock a file', desc: 'Encrypt any file with a password.', icon: 'lock', cat: 'security', words: 'encrypt protect aes', each: true, private: true, verb: 'Lock', opts: [{ id: 'pw', label: 'Password', type: 'password' }, { id: 'pw2', label: 'Password again', type: 'password' }], about: 'If you forget the password, the file can’t be recovered by anyone. Open locked files with “Unlock a file”.',
  async run(f, o) {
    if (o.pw.length < 8) throw new Problem('Use a password of at least 8 characters.'); if (o.pw !== o.pw2) throw new Problem('The two passwords are different.');
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    return [make(`${f.name}.locked`, new Blob([MAGIC, salt, iv, await subtle().encrypt({ name: 'AES-GCM', iv }, await keyFrom(o.pw, salt), await f.arrayBuffer())]))];
  } });
tool({ id: 'unlock-file', name: 'Unlock a file', desc: 'Open a file locked with this app.', icon: 'lock-open', cat: 'security', words: 'decrypt', accept: ['locked'], each: true, private: true, verb: 'Unlock', opts: [{ id: 'pw', label: 'Password', type: 'password' }],
  async run(f, o) {
    const b = await bytes(f); if (new TextDecoder().decode(b.subarray(0, 4)) !== MAGIC) throw new Problem('This file wasn’t locked with this app.');
    const key = await keyFrom(o.pw, b.slice(4, 20));
    try { return [make(f.name.replace(/\.locked$/i, ''), await subtle().decrypt({ name: 'AES-GCM', iv: b.slice(20, 32) }, key, b.slice(32)))]; } catch { throw new Problem('Wrong password, or the file has been changed.'); }
  } });

/* ---------- utilities ---------- */
tool({ id: 'qr-code', name: 'QR code maker', desc: 'Make a QR code for a link, text or Wi-Fi.', icon: 'qr-code', cat: 'utils', words: 'barcode wifi', view(root) {
  let svg = '', name = 'qr-code';
  const pic = el('div', { class: 'qr' }), info = el('p', { class: 'status', role: 'status' });
  const f = optionFields([{ id: 'kind', label: 'For', choices: [['text', 'Link or text'], ['wifi', 'Wi-Fi']] }, { id: 'text', label: 'Link or text', type: 'text', value: 'https://example.com', show: o => o.kind === 'text' }, { id: 'ssid', label: 'Network name', type: 'text', show: o => o.kind === 'wifi' }, { id: 'pw', label: 'Wi-Fi password', type: 'password', show: o => o.kind === 'wifi' }, { id: 'dark', label: 'Colour', type: 'color', value: '#000000' }, { id: 'ec', label: 'Damage resistance', value: 'M', choices: [['L', 'Low'], ['M', 'Normal'], ['H', 'High']] }], () => go(), 'qr-code');
  async function go() {
    await need('qr'); const o = f.read(), q = s => s.replace(/([\\;,:"])/g, '\\$1');
    const text = o.kind === 'wifi' ? (o.ssid ? `WIFI:T:${o.pw ? 'WPA' : 'nopass'};S:${q(o.ssid)};P:${q(o.pw)};;` : '') : o.text;
    if (!text) { svg = ''; pic.replaceChildren(); info.textContent = 'Fill in the box to make a code.'; return; }
    try {
      qrcode.stringToBytes = s => [...new TextEncoder().encode(s)]; const r = qrcode(0, o.ec); r.addData(text); r.make(); const n = r.getModuleCount(); let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (r.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" width="1024" height="1024" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="${o.dark}" d="${d}"/></svg>`;
      pic.replaceChildren(el('img', { alt: 'QR code', src: `data:image/svg+xml,${encodeURIComponent(svg)}` })); info.textContent = '';
    } catch { svg = ''; pic.replaceChildren(); info.textContent = 'That’s too long for a QR code.'; }
  }
  const png = button('Download PNG', async () => { if (!svg) return; const r = make(`${name}.png`, await canvasBlob(paint(await loadImage(new Blob([svg], { type: MIME.svg })), 1024, 1024), 'png')); download(r.name, r.blob); }, { class: 'solid' }, 'download');
  root.append(el('div', { class: 'split' }, el('div', {}, pic, info), el('div', { class: 'side' }, f.box, png, button('Download SVG', () => svg && download(`${name}.svg`, make('x.svg', svg).blob), {}, 'download')))); go();
} });

const UNITS = {
  Length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, inch: 0.0254, foot: 0.3048, yard: 0.9144, mile: 1609.344 }, Weight: { mg: 1e-6, g: 0.001, kg: 1, tonne: 1000, ounce: 0.028349523125, pound: 0.45359237, stone: 6.35029318 },
  Temperature: { '°C': 0, '°F': 0, K: 0 }, Volume: { ml: 0.001, litre: 1, 'm³': 1000, 'US cup': 0.2365882365, 'US pint': 0.473176473, 'US gallon': 3.785411784, 'UK pint': 0.56826125, 'UK gallon': 4.54609 },
  Area: { 'cm²': 1e-4, 'm²': 1, hectare: 1e4, 'km²': 1e6, 'sq foot': 0.09290304, acre: 4046.8564224, 'sq mile': 2589988.110336 }, Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 1852 / 3600 },
  Data: { byte: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, KiB: 1024, MiB: 1048576, GiB: 1073741824 }, Time: { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800 },
};
tool({ id: 'units', name: 'Unit converter', desc: 'Length, weight, temperature, volume and more.', icon: 'ruler', cat: 'utils', words: 'cm inch kg pound celsius fahrenheit', view(root) {
  const last = store.get('units', { kind: 'Length', n: 1, from: 'inch' }), opt = l => l.map(x => el('option', { value: x }, x));
  const kind = el('select', { id: 'u-kind' }, opt(Object.keys(UNITS))), n = el('input', { id: 'u-n', type: 'number', step: 'any', value: last.n }), from = el('select', { id: 'u-from' }), out = el('div', {});
  const fill = () => from.replaceChildren(...opt(Object.keys(UNITS[kind.value])));
  const go = () => {
    const u = UNITS[kind.value], v = n.valueAsNumber; store.set('units', { kind: kind.value, n: n.value, from: from.value }); if (isNaN(v)) return out.replaceChildren(el('p', { class: 'status' }, 'Type a number.'));
    const to = t => { if (kind.value !== 'Temperature') return v * u[from.value] / u[t]; const c = { '°C': v, '°F': (v - 32) / 1.8, K: v - 273.15 }[from.value]; return { '°C': c, '°F': c * 1.8 + 32, K: c + 273.15 }[t]; };
    out.replaceChildren(facts(Object.keys(u).filter(t => t !== from.value).map(t => [t, +to(t).toPrecision(8)])));
  };
  kind.value = last.kind; fill(); from.value = last.from; kind.onchange = () => { fill(); go(); }; n.oninput = from.onchange = go;
  const f = (l, x) => el('label', { class: 'field', htmlFor: x.id }, el('span', {}, l), x);
  root.append(el('div', { class: 'options' }, f('Measure', kind), f('Amount', n), f('From', from)), out); go();
} });
tool({ id: 'colour', name: 'Colour converter', desc: 'HEX, RGB and HSL, with a contrast check.', icon: 'pipette', cat: 'utils', words: 'color hex rgb hsl contrast', view(root) {
  const a = el('input', { type: 'color', id: 'c-a', value: store.get('colour', '#3b6cf6') }), hex = el('input', { type: 'text', id: 'c-hex', value: a.value }), b = el('input', { type: 'color', id: 'c-b', value: '#ffffff' }), out = el('div', {}), show = el('div', { class: 'swatch' }, 'Sample text');
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), lum = h => rgb(h).map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const go = () => {
    const [r, g, u] = rgb(a.value), [x, y, z] = [r, g, u].map(v => v / 255), hi = Math.max(x, y, z), lo = Math.min(x, y, z), d = hi - lo, l = (hi + lo) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : 60 * (hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4);
    const [p, q] = [lum(a.value), lum(b.value)].sort((m, n) => n - m), c = Math.floor((p + 0.05) / (q + 0.05) * 100) / 100; store.set('colour', a.value); show.style.cssText = `background:${b.value};color:${a.value}`;
    out.replaceChildren(facts([['HEX', a.value], ['RGB', `rgb(${r} ${g} ${u})`], ['HSL', `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`], ['Contrast', `${c}:1, ${c >= 7 ? 'excellent' : c >= 4.5 ? 'good for text' : c >= 3 ? 'large text only' : 'too low for text'}`]]));
  };
  a.oninput = () => { hex.value = a.value; go(); }; b.oninput = go;
  hex.oninput = () => { let h = hex.value.trim().replace(/^#?/, '#'); if (/^#[\da-f]{3}$/i.test(h)) h = '#' + [...h.slice(1)].map(c => c + c).join(''); if (/^#[\da-f]{6}$/i.test(h)) { a.value = h.toLowerCase(); go(); } };
  const f = (t, x) => el('label', { class: 'field', htmlFor: x.id }, el('span', {}, t), x);
  root.append(el('div', { class: 'options' }, f('Colour', a), f('HEX', hex), f('Background to test', b)), show, out); go();
} });
tool({ id: 'dates', name: 'Date calculator', desc: 'Days between dates, or a date plus some days.', icon: 'calendar-days', cat: 'utils', words: 'age difference add days', view(root) {
  const d = new Date(), iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`, at = s => { const [y, m, n] = s.split('-').map(Number); return new Date(y, m - 1, n, 12); };
  const a = el('input', { type: 'date', id: 'd-a', value: iso(d) }), b = el('input', { type: 'date', id: 'd-b', value: iso(new Date(d.getFullYear(), d.getMonth() + 1, d.getDate())) }), n = el('input', { type: 'number', id: 'd-n', value: 30 }), out = el('div', {});
  const go = () => {
    if (!a.value) return; const rows = [];
    if (b.value) {
      let [p, q] = [at(a.value), at(b.value)]; if (p > q) [p, q] = [q, p]; const days = Math.round((q - p) / 864e5); let work = 0; for (let x = new Date(p), i = 0; i < days && i < 40000; i++, x.setDate(x.getDate() + 1)) if (x.getDay() % 6) work++;
      let m = (q.getFullYear() - p.getFullYear()) * 12 + q.getMonth() - p.getMonth(); if (q.getDate() < p.getDate()) m--; const from = new Date(p.getFullYear(), p.getMonth() + m, 1, 12); from.setDate(Math.min(p.getDate(), new Date(from.getFullYear(), from.getMonth() + 1, 0).getDate())); const rest = Math.round((q - from) / 864e5);
      rows.push(['Days between', days.toLocaleString()], ['Weekdays, Monday to Friday', work.toLocaleString()], ['In full', [[Math.floor(m / 12), 'year'], [m % 12, 'month'], [rest, 'day']].filter(x => x[0]).map(x => plural(...x)).join(', ') || 'Same day']);
    }
    const k = n.valueAsNumber; if (!isNaN(k)) { const x = at(a.value); x.setDate(x.getDate() + k); if (!isNaN(x)) rows.push([`First date ${k < 0 ? 'minus' : 'plus'} ${plural(Math.abs(k), 'day')}`, x.toLocaleDateString([], { dateStyle: 'full' })]); }
    out.replaceChildren(facts(rows));
  };
  a.oninput = b.oninput = n.oninput = go; const f = (t, x) => el('label', { class: 'field', htmlFor: x.id }, el('span', {}, t), x);
  root.append(el('div', { class: 'options' }, f('First date', a), f('Second date', b), f('Days to add', n)), out); go();
} });
tool({ id: 'percent', name: 'Percentage calculator', desc: 'Percent of, change between, tips and discounts.', icon: 'percent', cat: 'utils', words: 'discount tip increase', view(root) {
  const a = el('input', { type: 'number', step: 'any', id: 'p-a', value: 20 }), b = el('input', { type: 'number', step: 'any', id: 'p-b', value: 150 }), out = el('div', {}), r = x => Number.isFinite(x) ? +x.toFixed(4) : '–';
  const go = () => { const x = a.valueAsNumber, y = b.valueAsNumber; if (isNaN(x) || isNaN(y)) return; out.replaceChildren(facts([[`${x}% of ${y}`, r(x * y / 100)], [`${y} plus ${x}%`, r(y * (1 + x / 100))], [`${y} minus ${x}%`, r(y * (1 - x / 100))], [`${x} as a share of ${y}`, `${r(x / y * 100)}%`], [`Change from ${x} to ${y}`, `${r((y - x) / Math.abs(x) * 100)}%`]])); };
  a.oninput = b.oninput = go; root.append(el('div', { class: 'options' }, el('label', { class: 'field', htmlFor: 'p-a' }, el('span', {}, 'First number'), a), el('label', { class: 'field', htmlFor: 'p-b' }, el('span', {}, 'Second number'), b)), out); go();
} });
tool({ id: 'zip', name: 'Make a ZIP', desc: 'Pack several files into one ZIP.', icon: 'archive', cat: 'utils', words: 'compress archive', multi: true, verb: 'Make ZIP', async run(files) { const b = await zipOf(files.map(f => ({ name: f.name, blob: f }))); return [make('files.zip', b, plural(files.length, 'file'))]; } });
tool({ id: 'unzip', name: 'Open a ZIP', desc: 'Unpack a ZIP and take out what you need.', icon: 'package-open', cat: 'utils', words: 'extract unpack archive', accept: ['zip'], verb: 'Open',
  async run([f], o, step) {
    await need('zip'); let z; try { z = await JSZip.loadAsync(await f.arrayBuffer()); } catch (e) { throw new Problem(/encrypt/i.test(e.message) ? 'This ZIP is password-protected.' : 'This ZIP is damaged.'); }
    const list = Object.values(z.files).filter(x => !x.dir), out = []; let total = 0;
    if (list.length > 2000) throw new Problem('This ZIP holds more than 2,000 files.');
    for (const [i, x] of list.entries()) { const b = await x.async('blob'); if ((total += b.size) > 1.5e9) throw new Problem('This ZIP unpacks to more than 1.5 GB.'); out.push(make(x.name.split('/').pop(), b, x.name.includes('/') ? x.name : '')); await step(i + 1, list.length); }
    if (!out.length) throw new Problem('This ZIP is empty.'); return out;
  } });
