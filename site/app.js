/* The reader page. No server code and no outside requests: it only reads the
   files next to it. Languages are data; see web/FORMAT.md. */
'use strict';
{
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('reader-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('reader-' + k, JSON.stringify(v)); } catch { /* private window */ } }
};
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const has = (o, k) => !!o && Object.hasOwn(o, k);
const wait = ms => new Promise(r => setTimeout(r, ms));
const picked = name => document.querySelector(`[name=${name}]:checked`).value;

const languages = JSON.parse($('languages').textContent); // [{tag, name, englishName, version}]
let lang = null, pack = null, ui = null, spare = {}, entries = Object.create(null), list = [], sample = null;
let at = 0, playing = false, turn = 0, opening = 0;
let lesson = null; // the open lesson, from lesson.js

// ---- Files. The version makes browsers fetch a file again only after it changed. ----
const cache = new Map();
let bundle = null; // the language as saved on this device, if it was
async function savedName(group) {
  if (!window.caches || !await caches.has('reader-ready')) return null;
  return (await (await caches.open('reader-ready')).keys()).map(r => decodeURIComponent(new URL(r.url).pathname.split('/').pop())).find(n => n.startsWith(`reader-${group}~`)) || null;
}
const savedBundle = async tag => { const name = await savedName(tag), box = name && await caches.open(name); return box && await box.match(new URL(`packs/${tag}/pack.json`, document.baseURI)) ? box : null; };
// Once a language is saved, words outside the saved packs are not loaded behind the reader's back.
async function reach(path, signal) {
  const r = await bundle?.match(new URL(path, document.baseURI)); if (r) return r;
  if (bundle) throw Error('not saved'); return fetch(`${path}?v=${lang.version}`, {signal});
}
// The reader may forbid loading sounds. Then only saved ones play.
const silent = () => $('thrifty').checked && !bundle;

// ---- The voice for the reader's own text, if it was saved for this language. It works in its own thread. ----
let speaker = null, slowTurns = 0;
async function openSpeaker() {
  const tag = lang.tag, name = window.caches && lang.voice && await savedName('voice-' + tag);
  if (speaker?.name === (name || undefined) || !name && !speaker) return; speaker?.close(); speaker = null; if (!name) return;
  const worker = new Worker(`voice/worker.js?for=voice-${tag}`, {type: 'module'}), asks = new Map(); let id = 0;
  const ask = (type, data) => new Promise((done, no) => { asks.set(++id, {done, no}); worker.postMessage({id, type, ...data}); });
  worker.onmessage = ({data}) => { const a = asks.get(data.id); asks.delete(data.id); data.error ? a.no(Error(data.error)) : a.done(data.answer); };
  worker.onerror = () => { for (const a of asks.values()) a.no(Error('voice')); asks.clear(); };
  const mine = {name, ask, tag, close: () => { worker.onerror(); worker.terminate(); }, slow: store.get('voice-too-slow', false)};
  try { await ask('init', {cache: name, tag}); if (lang.tag === tag) speaker = mine; else worker.terminate(); } catch { worker.terminate(); }
}
/* Speaks some words of the list as one clip. The clip looks like a recording. */
async function spoken(from, to, text) {
  const made = await speaker.ask('say', {turn, text, words: list.slice(from, to).map(t => ({w: t.key || t.w, post: ending(t), v: t.v, say: t.say}))}); if (!made) return null;
  // Even getting ready first would take too long. Once can be chance: the phone was locked, or busy.
  if (made.pace) { slowTurns = made.pace < .15 ? slowTurns + 1 : 0; if (slowTurns > 2) store.set('voice-too-slow', speaker.slow = true); }
  return {url: URL.createObjectURL(new Blob([made.wav], {type: 'audio/wav'})), times: made.times, starts: made.starts, ms: (made.wav.byteLength - 44) / made.rate / 2 * 1000};
}
function fetched(path, read, signal) {
  if (!cache.has(path)) cache.set(path, reach(path, signal).then(r => { if (!r.ok) throw Error(path); return read(r); }).catch(e => { cache.delete(path); throw e; }));
  return cache.get(path);
}
const json = path => fetched(path, r => r.json());
// An audio file: 4 bytes of length, a JSON index, then the MP3 recordings end to end.
const unpack = async r => {
  const bytes = await r.arrayBuffer(), size = new DataView(bytes).getUint32(0), index = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, size))), clips = {};
  for (const k in index) { const [from, length, times, starts] = index[k]; const blob = new Blob([new Uint8Array(bytes, 4 + size + from, length)], {type: 'audio/mpeg'}); clips[k] = {url: URL.createObjectURL(blob), blob, times, starts}; }
  return clips;
};
/* One word is wanted at a time. Whoever presses Next quickly does not wait for the files of the words passed by. */
let lone = null;
const audioFile = path => { if (lone?.path === path) lone = null; return fetched(path, unpack); };
function wordFile(path) {
  if (lone && lone.path !== path) { lone.stop.abort(); lone = null; } if (cache.has(path)) return cache.get(path);
  const mine = lone = {path, stop: new AbortController()}, file = fetched(path, unpack, mine.stop.signal); file.catch(() => {}).then(() => { if (lone === mine) lone = null; }); return file;
}
// A module that did not arrive is asked for again under a new address: browsers remember the failure of the first.
let again = 0;
const part = path => import(path).catch(() => import(`${path}?again=${++again}`));
const wordAudio = v => here(v.f ? `audio/${v.f}.bin` : `audio/w${String(v.a).padStart(3, '0')}.bin`); // a lesson brings its words in one file
const here = path => `packs/${lang.tag}/${path}`;

// ---- Interface text. Anything untranslated stays English and is marked as English. ----
const english = key => ui.english.includes(key) || !has(ui.strings, key);
const words = (key, vars = {}) => (ui.strings[key] ?? spare[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
function say_(e, key, vars) { e.textContent = words(key, vars); english(key) ? e.lang = 'en' : e.removeAttribute('lang'); return e; }
const line = (key, vars) => say_(el('span'), key, vars);
function label(e, key, vars) { const t = words(key, vars); e.setAttribute('aria-label', t); if (e.classList.contains('icon')) e.title = t; }
function translate() {
  document.documentElement.lang = ui.lang; document.title = `${words('title')} – ${pack.name}`;
  document.querySelectorAll('[data-ui]').forEach(e => say_(e, e.dataset.ui));
  document.querySelectorAll('[data-ui-label]').forEach(e => label(e, e.dataset.uiLabel));
  // A word of the language with a silent letter at its end, on the two tiles for silent letters.
  const [said, silent] = words('quiet_example').split('·'); ['fadeE', 'slashE'].forEach(id => { $(id).textContent = silent; $(id).previousSibling.data = said; }); $('quietPic').replaceChildren(said, el('span', 'l', silent));
  // The word itself shows the colors, from the lips to the throat.
  const l = [...words('show_colors')]; $('rainbow').replaceChildren(...l.map((c, i) => el('span', 'c' + Math.round(i * 10 / (l.length - 1)), c)));
}
function note(...parts) { $('note').replaceChildren(...parts.flatMap((p, i) => i ? [' ', p] : [p])); }

// ---- Words ----
const wordKey = w => w.normalize('NFC').replace(/\u2019/g, "'").replace(/[\u200c\u200d]/g, '').toLowerCase();
function shardOf(key, shards) { let v = 0x811c9dc5; for (const b of new TextEncoder().encode(key)) v = Math.imul(v ^ b, 0x01000193) >>> 0; return v % shards; }
const shardName = (pack, n) => here(`words/${pack}-${String(n).padStart(3, '0')}.json`);
/* The words come in packs, the most common first. Rarer packs are asked only for words not found before. */
async function lookUp(keys, known = entries) {
  const found = Object.create(null); let left = [...new Set(keys)].filter(k => !has(known, k));
  for (const [i, shards] of pack.shards.entries()) {
    if (!left.length) break; let got;
    try { got = await Promise.all([...new Set(left.map(k => shardOf(k, shards)))].map(n => json(shardName(i + 1, n)))); }
    catch (e) { if (!bundle) throw e; continue; } // each pack works without the others
    for (const g of got) for (const k of left) if (has(g, k)) found[k] = g[k]; left = left.filter(k => !found[k]);
  }
  return found;
}
/* Text from other places brings signs nobody sees, joined letters, and spaces inside numbers. What is shown stays what was typed.
   \ue000 stands for a space that does not end a word: 12 000, 20 °C, z. B. */
const LINK_ = /:\/\/|^www\.|@/, BULLET = /^([-–—*]|[•·▪◦‣])$/;
function tidy(text) {
  const base = lang.tag.split('-')[0];
  text = text.normalize('NFC').replace(/[\ufb00-\ufb06]/g, c => c.normalize('NFKC')).replace(/[\u00ad\u200b\u2060\ufeff\ufe0e\ufe0f]/g, '').replace(/[\u2010\u2011]/g, '-').replace(/(?<=\p{L})[´`‘ʼ′](?=\p{L})/gu, '’')
    .replace(/(?<=\d)[ \u00a0\u202f](?=°\s?[CF](?!\p{L}))/gu, '\ue000').replace(/(?<=(?:^|\s)[$€£]) (?=\d)/g, '\ue000');
  if (base !== 'en') text = text.replace(/(?<![\d.,:/])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)/g, x => x.replace(/\s/g, '\ue000'));
  if (base === 'fr') text = text.replace(/(?<!\d)(\d{1,2})\s?h\s?(\d\d)(?!\d)/g, '$1\ue000h\ue000$2');
  if (base === 'de') text = text.replace(/(?<!\p{L})(z)\.\s(B)\.|(?<!\p{L})(d)\.\s(h)\.|(?<!\p{L})(u)\.\s(a)\.|(?<!\p{L})(v)\.\s(a)\./gu, x => x.replace(/\s/, '\ue000'));
  // Words that touch: nodded—slowly, and/or, wait...what. A web address, 3:45 and 1/2 stay whole.
  return text.replace(/\S+/g, x => LINK_.test(x) ? x : x.replace(/(?<=\p{L}\p{M}*)\/(?=\p{L})/gu, '/ ')
    .replace(/(?<=\S)([—–…]|\.{2,}|-{2,})(?=["“‘'«„(]*[\p{L}\p{N}])/gu, (m, _, i) => /\d$/.test(x.slice(0, i)) && /^\d/.test(x.slice(i + m.length)) ? m : m + ' '));
}
// Marks belong to the word: without \p{M} a Devanagari word loses its last sign.
function parse(text) {
  const out = []; let open = '', fresh = true;
  for (const y of tidy(text).split(/(\s+)/)) {
    if (/^\s/.test(y)) { if (y.includes('\n')) { fresh = true; if (out.length) out.at(-1).gap = y.replace(/[^\n]/g, '').slice(0, 2); } continue; } // a heading ends with its line
    const x = y.replace(/\ue000/g, '\u202f'), m = x.match(/^([^\p{L}\p{N}\p{M}]*)(.*?)([^\p{L}\p{N}\p{M}\u200c\u200d]*)$/u);
    if (m?.[2]) { out.push({pre: open + m[1], w: m[2], post: m[3], v: 0}); open = ''; }
    // French writes a space before ? and !, and inside « »: the mark still belongs to its word. A dash or dot before a line belongs to what follows.
    else if (x) /^[«“„‹(\[]+$/.test(x) || !out.length || fresh && BULLET.test(x) ? open += x + '\u00a0' : (out.at(-1).post += '\u00a0' + x);
    if (x) fresh = false;
  }
  return out;
}
const keyOf = t => t.key || wordKey(t.w); // STRASSE has the key straße
const variants = t => entries[keyOf(t)]?.v || null;
const variant = t => { const v = variants(t); return v && v[Math.min(t.v, v.length - 1)]; };
// German "Weg" and "weg" are one entry with two forms: start with the form that was written.
const pickForm = t => { const v = variants(t), i = v ? v.findIndex(x => (x.w ?? keyOf(t)) === t.w) : -1; if (i > 0) t.v = i; return t; };

// ---- Colors: where in the mouth a consonant is made. Follows data/map_index/IPA_map.csv,
// except that ɹ takes the color of y: the tongue comes closest to the roof of the mouth there. ----
const PLACE = {}; ['pbmʙɸβ', 'ɱⱱfvʋ', 'θð', 'tdnrɾszɬɮl', 'ʃʒɕʑ', 'ʈɖɳɽʂʐɻɭ', 'cɟɲ\u00e7ʝjʎɹ', 'kɡgŋxɣɰʟ', 'qɢɴʀχʁ', 'ħʕ', 'ʔhɦ'].forEach((s, i) => { for (const c of s) PLACE[c] = i; });
function place(sound) {
  const s = sound.normalize('NFD').replace(/c\u0327/g, '\u00e7'), parts = s.split(/[\u0361\u035c]/), last = parts.at(-1);
  if (parts.length === 1 && /^[td][ʃʒszɕʑ]/.test(s)) return PLACE[s[1]]; // j and ch take the sh color
  if (/^[tdnl]\u032a/.test(last)) return 2;
  return PLACE[last[0]] ?? null;
}
function soundsOf(text) { return text.replace(/\b([td]) ([ʃʒ])/g, '$1\u0361$2').split(' ').filter(Boolean); }
const paint = (e, c) => { if (c != null) e.classList.add('c', 'c' + c); return e; };

/* Draws one English, German or French word from vowelMarks() in marks.js. Every tap target is a .b with data-ipa and data-letters, as in drawWord(). */
function drawMarked(box, v, word, scheme = picked('marks'), settings = {heart: picked('heart'), line: picked('pattern')}, tag = lang?.tag) {
  const whole = v.p.map(p => p[0]).join('').length === word.length, breaks = v.b || []; let n = 0;
  const top = (e, mark) => { // the mark on top of a letter
    if (['long', 'short', 'wide', 'heart-below', 'heart-above', 'bar', 'point'].includes(mark)) e.classList.add('t-' + mark);
    else if (mark) { e.classList.add('t-up'); e.dataset.top = mark === 'weak' ? 'ə' : mark; }
  };
  const tail = (e, text) => { if (/[gjpqy]/.test(text)) e.classList.add('tail'); }; // a heart, bar or point under g, j, p, q or y hangs lower
  const dot = () => el('span', 'dot', '·');
  for (const {join, blocks} of vowelMarks(v.p, breaks, scheme, settings, tag)) {
    const holder = join === 'scoop' || join.startsWith('pattern') ? el('span', join) : box, after = document.createDocumentFragment();
    for (const block of blocks) {
      const {letters, ipa, parts} = block;
      const b = el('span', 'b'), ge = el('span', 'g'), row = el('span', 'ipa'), sounds = soundsOf(ipa), colors = sounds.map(place), start = n;
      // Letters n to n + text.length, with the dot of a syllable that ends inside them.
      const write = (e, text) => { let from = 0; for (let i = 1; i <= text.length; i++) if (i === text.length || breaks.includes(n + i)) { e.append(whole ? word.slice(n + from, n + i) : text.slice(from, i)); if (i < text.length) e.append(dot()); from = i; } n += text.length; };
      for (const {text, mark, quiet} of parts) {
        const e = parts.length === 1 ? ge : el('span', 'l'); write(e, text); top(e, mark); tail(e, text); if (quiet) e.classList.add('q');
        if (e !== ge) { e.dataset.s = quiet ? -1 : 0; ge.append(e); }
      }
      // Vowels carry marks, not colors: the glide in a long u ("yū") is part of the vowel.
      if (join !== 'team' && !(/^[aeiou]/i.test(letters) && /^j /.test(ipa))) paint(ge, colors.find(c => c != null));
      if (ipa === 'w') ge.classList.add(...(/^\p{Lu}/u.test(ge.textContent) ? ['two', 'tall'] : ['two'])); // w is made at the lips and at the back at once
      if (/^(line|team)/.test(join)) ge.classList.add('j-' + join);
      b.dataset.ipa = ipa; b.dataset.letters = whole ? word.slice(start, n) : letters;
      sounds.forEach((s, i) => row.append(paint(el('span', 's', s), colors[i])));
      b.append(ge, row); holder.append(b);
      if (n < word.length && breaks.includes(n)) (block === blocks.at(-1) ? after : holder).append(dot());
    }
    if (holder !== box) box.append(holder); box.append(after);
  }
  box.classList.add('mkw');
}

const VIRAMA = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0c4d\u0ccd\u0d4d][\u200c\u200d]?$/; // the sign that joins a letter to the next one
function drawWord(box, t) {
  box.replaceChildren(); box.classList.remove('mkw');
  if (t.pre) box.append(el('span', '', t.pre));
  const v = variant(t);
  if (!v || !v.p) box.append(el('span', '', t.w));
  else if (window.vowelMarks?.knows(lang.tag) && (!t.key || v.p.map(p => p[0]).join('').length === t.w.length)) drawMarked(box, v, t.w);
  else { let n = 0;
    const size = g => t.key ? g.replace(/ß/g, 'ss').length : g.length, whole = size(v.p.map(p => p[0]).join('')) === t.w.length;
    for (const [g, ipa, mark = '', letters] of v.p) {
      const b = el('span', 'b'), sounds = soundsOf(ipa), long = whole ? size(g) : g.length, shown = whole ? t.w.slice(n, n + long) : g; n += long;
      const ge = el('span', 'g'), colors = sounds.map(place), row = el('span', 'ipa');
      if (letters) { // Letters that join are one span: Safari does not join them across spans, so त्यो would fall apart. Their colors blend instead.
        const runs = []; letters.forEach((x, i) => { if (i && VIRAMA.test(letters[i - 1][0])) runs.at(-1).push(x); else runs.push([x]); });
        let m = 0; for (const run of runs) {
          const text = shown.slice(m, m += run.reduce((k, [x]) => k + x.length, 0)), l = el('span', 'l', text), mix = run.map(([, s]) => s < 0 ? null : colors[s] ?? null).filter((c, i, all) => !i || c !== all[i - 1]);
          l.dataset.s = run.map(([, s]) => s).join(' '); ge.append(l);
          if (mix.length < 2) { paint(l, mix[0]); continue; }
          // The hook for a first r sits at the top right, over the letter that is said after it.
          l.classList.add('blend'); l.style.setProperty('--blend', `to bottom ${/^र्/.test(text) ? 'left' : 'right'},` + mix.map((c, i) => `var(--${c == null ? 'ink' : 'c' + c}) ${mix.length === 2 ? 28 + 44 * i : Math.round(15 + 70 * i / (mix.length - 1))}%`).join(','));
        }
      } else { // Vowels carry marks, not colors: the glide in a long u ("yū") is part of the vowel.
        // A syllable may end inside a group: Mut·ter.
        const inside = (v.b || []).map(k => k - n + long).filter(k => k > 0 && k < long); let from = 0;
        for (const k of inside) { ge.append(shown.slice(from, k), el('span', 'dot', '·')); from = k; } ge.append(shown.slice(from)); if (!(/^[aeiou]/i.test(g) && /^j u/.test(ipa))) paint(ge, colors.find(c => c != null)); }
      const m = mark.match(/[lse]/); if (m) ge.classList.add('v', 'v' + m[0]); if (mark.includes('d')) ge.classList.add('dg');
      if (!sounds.length) b.classList.add('mute');
      b.dataset.ipa = ipa; b.dataset.letters = shown; sounds.forEach((s, i) => row.append(paint(el('span', 's', s), colors[i])));
      b.append(ge, row); box.append(b);
      if (v.b?.includes(n) && n < t.w.length) box.append(el('span', 'dot', '·'));
    } }
  if (t.post) box.append(el('span', '', t.post));
}
// Dashed lines from each letter to its sound, as in the desktop app.
/* One arc under each syllable. The syllable dots are in the word all the time, only without width, so an arc runs from dot
   to dot, also when a syllable ends inside a letter group: Mut·ter. */
const VOWEL = /[aeiouyøœæɐɑɒɔəɛɜɝɚɪʊʌʏ](?!\u032f)/;
function drawArcs(svg) {
  if (!document.body.classList.contains('arcs')) return; const o = svg.getBoundingClientRect(), below = document.body.classList.contains('low') ? .66 : .56;
  document.querySelectorAll('#word,#words .near').forEach(w => {
    const b = w.querySelectorAll('.b'), dots = [...w.querySelectorAll('.dot')]; if (!b.length) return;
    // Several vowels but no dot: the list doesn't know the syllables, so nothing is shown.
    if (!dots.length && [...b].filter(x => VOWEL.test(x.dataset.ipa)).length > 1) return;
    const size = parseFloat(getComputedStyle(w).fontSize), g = b[0].querySelector('.g').getBoundingClientRect(), y = (g.top + g.bottom) / 2 - o.top + size * (below + (w.querySelector('.tail:is(.t-heart-below,.t-bar,.t-point)') ? .1 : 0));
    const ends = [g.left, ...dots.map(d => d.getBoundingClientRect().left), [...b].at(-1).querySelector('.g').getBoundingClientRect().right].map(x => x - o.left);
    for (let i = 1; i < ends.length; i++) {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'), l = ends[i - 1] + size * .05, r = ends[i] - size * .05;
      p.setAttribute('d', `M${l} ${y}Q${(l + r) / 2} ${y + size * .34} ${r} ${y}`); if (w.id !== 'word') p.setAttribute('class', 'far'); svg.append(p);
    }
  });
}
function drawLines() {
  const svg = $('lines'); svg.replaceChildren(); drawArcs(svg); if (!$('ipa').checked) return;
  const o = svg.getBoundingClientRect(), range = document.createRange(), c = document.body.classList, arcs = c.contains('arcs') && (c.contains('low') ? .87 : .77); // below the arcs, if there are any
  document.querySelectorAll('#words .b').forEach(b => {
    const g = b.querySelector('.g'), marked = [...g.querySelectorAll('.l')], S = [...b.querySelectorAll('.s')].map(s => s.getBoundingClientRect()); if (!S.length) return;
    let pairs;
    if (marked.length) pairs = marked.flatMap(l => { const r = l.getBoundingClientRect(), all = l.dataset.s.split(' '), w = r.width / all.length; return all.map((s, i) => [{left: r.left + i * w, width: w, bottom: r.bottom}, S[s]]).filter(p => p[1]); });
    else { const L = [...g.childNodes].filter(x => x.nodeType === 3).flatMap(text => [...text.data].map((c, i) => { range.setStart(text, i); range.setEnd(text, i + 1); return range.getBoundingClientRect(); }));
      pairs = S.length === 1 ? [...new Set([0, L.length - 1])].map(i => [L[i], S[0]]) : S.map((s, i) => [L[Math.min(i, L.length - 1)], s]); }
    for (const [a, z] of pairs) {
      const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'), size = parseFloat(getComputedStyle(b).fontSize), low = g.matches('.t-heart-below,.t-bar,.t-point,.j-line,.j-line-below,.j-team') || b.closest('.scoop,.pattern-below'), // the line starts below a heart or a bracket
        y = (marked.length ? a.bottom + (low ? size * .17 : 0) : (a.top + a.bottom) / 2 + size * (low ? .745 : .5)) - o.top + (arcs ? size * (arcs - (low ? .745 : marked.length ? .575 : .5)) : 0);
      for (const [k, x] of Object.entries({x1: a.left + a.width / 2 - o.left, y1: y, x2: z.left + z.width / 2 - o.left, y2: z.top + z.height * .12 - o.top})) l.setAttribute(k, x);
      if (!b.closest('#word')) l.setAttribute('class', 'far'); svg.append(l);
    }
  });
}

// ---- Which voice can say a word ----
// Only voices that work on the device itself are used: others send the text to a company's server.
function deviceVoice() {
  if (!('speechSynthesis' in window) || !pack) return null;
  const all = speechSynthesis.getVoices().filter(v => v.localService), tag = v => v.lang.replace('_', '-').toLowerCase();
  for (const want of pack.deviceVoices) { const w = want.toLowerCase(), v = all.find(x => tag(x) === w || tag(x).startsWith(w + '-')); if (v) return v; }
  return null;
}
const recorded = t => variant(t)?.a != null;
/* Phones let a page speak only after it has spoken in a tap, so a silent word is said in the first one. */
let primed = false, uttering = false, unheard = 0;
function prime() {
  if (primed || speaker || APPLE_PHONE || !list.some(t => !recorded(t)) || !deviceVoice()) return; primed = true;
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.voice = deviceVoice(); speechSynthesis.speak(u); } catch { /* the mouth moves alone */ }
}
/* The device's own voice says a word while the mouth shows its sounds. null: it stayed silent, so nobody waits for it. */
function deviceSay(t) {
  const voice = deviceVoice(), me = turn, sounds = (variant(t)?.p || []).flatMap(p => soundsOf(p[1])); if (!voice || unheard > 1) return null;
  return new Promise(done => {
    const u = new SpeechSynthesisUtterance(t.w); try { u.voice = voice; } catch { /* the language is enough */ } u.lang = voice.lang; u.rate = .9 * alone(); let began = false, over = false, limit;
    const end = heard => { if (over) return; over = true; clearTimeout(limit); if (me === turn) { uttering = false; unlight(); } if (heard) unheard = 0; else if (me === turn) { unheard++; try { speechSynthesis.cancel(); } catch { /* none */ } } done(heard ? me === turn : null); };
    u.onstart = () => { // the mouth follows a guess of the timing
      if (began || over || me !== turn) return; began = true; clearTimeout(limit); limit = setTimeout(() => end(true), 4000 / alone()); if ($('litOn').checked) $('word').classList.add('whole'); const each = 95 / alone(); if (sounds.length) move(sounds.map((p, k) => ({phoneme: p, start_ms: 60 + k * each, end_ms: 60 + (k + 1) * each})), 120 + sounds.length * each); };
    u.onend = () => end(true); u.onerror = () => end(began); limit = setTimeout(() => end(false), 1000); uttering = true; try { speechSynthesis.speak(u); } catch { end(false); }
  });
}

let about = []; // short lines about the word that is shown
const push = (name, run) => { const b = say_(el('button'), name); b.type = 'button'; b.onclick = run; return b; };
function explain() {
  if ($('ask').getAttribute('aria-expanded') === 'true') return show();
  if (playing) stop(); hush(); $('swap').setAttribute('aria-expanded', 'false'); $('ask').setAttribute('aria-expanded', 'true');
  // The Reader says so too, for somebody who cannot read the answer. Only ever on this tap.
  if (about.some(a => a[0] === 'word_guess' || a[0] === 'word_unknown') && pack.says && !silent()) { unlock(); const me = turn; audioFile(here('audio/say.bin')).then(c => { if (me === turn && c.unknown) play(c.unknown); }).catch(() => {}); }
  note(...about.map(a => line(...a)), ...lang.voice && !speaker && sample?.own ? [push('voice_get', openVoice)] : []);
}
// The menu opens at one of its boxes, once both are drawn: before that they still move each other.
const openAt = async id => { if (playing) stop(); hush(); $('menuBtn').onclick(); unfold(id === 'save' ? 'saveUnder' : 'voiceUnder'); await offline(); const box = $(id); box.tabIndex = -1; box.focus({preventScroll: true}); box.scrollIntoView(); };
const openVoice = () => openAt('voiceSet'), openSave = () => openAt('save');
/* Tapping the big word plays the sound of the letters under the finger, or the whole word:
   the reader chooses in the menu. A word whose sounds are not known always plays whole. */
const act = (e, name, vars) => { e.setAttribute('role', 'button'); e.tabIndex = 0; label(e, name, vars); };
function tappable(box, t) {
  const single = picked('tap') === 'sound' && variant(t)?.p;
  if (!single) return act(box, t.sound ? 'sound_of' : 'play_word', t.sound ? {letters: t.w} : {word: t.w});
  box.setAttribute('role', 'group'); box.removeAttribute('tabindex'); box.setAttribute('aria-label', t.w);
  box.querySelectorAll('.b').forEach(b => {
    if (!/\p{L}/u.test(b.dataset.letters)) return; // a hyphen or a dot is no silent letter
    act(b, b.dataset.ipa ? 'sound_of' : 'letters_silent', {letters: b.dataset.letters + (b.dataset.ipa && $('ipa').checked ? ` /${b.dataset.ipa.replace(/ /g, '')}/` : '')});
  });
}

// A long word gets smaller letters, until it and the gaps beside it fit.
function fit() {
  const box = $('word'); box.style.fontSize = ''; const room = $('words').clientWidth - 2 * parseFloat(getComputedStyle($('words')).columnGap) - 4;
  if (box.offsetWidth > room) box.style.fontSize = parseFloat(getComputedStyle(box).fontSize) * room / box.offsetWidth + 'px';
  for (const b of box.querySelectorAll('.b[role=button]')) b.classList.toggle('slim', b.offsetWidth < 32); // i and l get more room for a finger
}
function show() {
  const t = list[at]; if (!t) return;
  const box = $('word'), focus = document.activeElement, held = box.contains(focus); drawWord(box, t); tappable(box, t); fit();
  if (held) (box.tabIndex === 0 ? box : box.querySelector('[role=button]'))?.focus({preventScroll: true}); // drawing a word again must not lose the keyboard's place
  const side = (id, from, to) => $(id).replaceChildren(...list.slice(Math.max(0, from), Math.max(0, to)).map(x => { const e = el('span', 'near'); drawWord(e, x); return e; }));
  side('before', at - 2, at); side('after', at + 1, at + 3); drawLines();
  [...$('text').children].forEach((b, i) => { const now = i === at; b.classList.toggle('now', now); now ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'); });
  // What is worth knowing about a word waits behind the question mark. A choice of pronunciation is always shown.
  const v = variants(t), parts = []; about = [];
  if (!v) { if (!t.say) about.push(['word_unknown']); }
  else {
    // Two ways to say it: a small button, and only where people meet both. A lesson knows which one it means.
    if (v.length > 1 && !v.every(x => x.w && !x.m) && (!pack.choices || entries[keyOf(t)].c || t.unsure || !lesson && variants(t).indexOf(variant(t)))) {
      const m = variant(t).m; if (m) { const e = line('as_in', {meaning: m}); parts.push(e); }
      const b = say_(el('button'), 'other_sound'); b.type = 'button'; b.onclick = () => { t.v = (t.v + 1) % v.length; t.unsure = true; remake(at); show(); $('swap').onclick(); say(at); $('note').querySelector('button')?.focus(); }; parts.push(b);
    }
    if (!variant(t).p) about.push(['word_no_sounds']);
  }
  if (variant(t)?.g) about.push(['word_guess']);
  if (recorded(t) && silent() && !speaker) about.push(['not_saved']);
  if (!recorded(t) && !t.say && !t.sound && !t.made && !speaker && !about.length) about.push(['word_no_recording']);
  $('ask').hidden = !about.length; for (const id of ['ask', 'swap']) $(id).setAttribute('aria-expanded', 'false');
  $('swap').hidden = !parts.length; $('swap').onclick = () => { if ($('swap').getAttribute('aria-expanded') === 'true') return show(); if (playing) stop(); hush(); $('ask').setAttribute('aria-expanded', 'false'); $('swap').setAttribute('aria-expanded', 'true'); note(...parts); };
  if (focus && focus.hidden && (focus === $('ask') || focus === $('swap'))) $('hear').focus({preventScroll: true});
  if (!playing || !$('note').querySelector('progress')) note();
  nameButtons(); $('hear').disabled = false; $('prev').setAttribute('aria-disabled', at === 0); $('next').setAttribute('aria-disabled', at === list.length - 1 && !lesson?.more()); lesson?.shown(at);
}

// ---- Sound ----
const audio = new Audio(); let unlocked = false;
// Phones allow sound only from a tap. A silent clip played in the tap keeps the player open while files load.
function unlock() {
  prime(); if (unlocked) return; unlocked = true;
  const b = new Uint8Array(844), d = new DataView(b.buffer), s = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  s(0, 'RIFF'); d.setUint32(4, 836, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, 800, true); b.fill(128, 44);
  audio.src = URL.createObjectURL(new Blob([b], {type: 'audio/wav'})); audio.play().catch(e => { if (e.name === 'NotAllowedError') unlocked = false; });
}
const stopMouth = () => window.stopVtlAnimation?.();
/* Files can take seconds. What was tapped is marked at once, then it pulses, then the page says so. */
let waits = null;
function free() { if (!waits) return; clearTimeout(waits.soon); clearTimeout(waits.late); waits.e.classList.remove('tapped', 'wait'); if (waits.told?.isConnected) note(); waits = null; }
function busy(e) {
  free(); const me = waits = {e}; e.classList.add('tapped'); me.soon = setTimeout(() => e.classList.add('wait'), 300);
  me.late = setTimeout(() => { if (waits === me && !$('note').textContent) { note(me.told = line('voice_wait')); } }, 1500);
}
function hush() { turn++; free(); now = null; document.querySelectorAll('#word .on').forEach(e => e.classList.remove('on')); document.querySelectorAll('#word .noear').forEach(e => e.remove()); unlight(); audio.onplaying = audio.onended = audio.onerror = null; audio.pause(); if (uttering) { uttering = false; try { speechSynthesis.cancel(); } catch { /* none */ } } stopMouth(); }
let now = null; // the clip that plays, for the mouth
const move = (times, length, clock) => { if (mouthOn()) window.animateVtl?.(times, length, clock); };

/* The letters of the word on the stage light up while their sound is heard (light.js), and with them the tiles, the friends or
   the word of the page that show the same letters (lesson.lights()). The recordings carry the times. Where they don't, as with a voice of the
   device, or where letters and recording don't fit together, the word gets a frame as a whole: nothing is guessed. */
let light = null; const calm = matchMedia('(prefers-reduced-motion: reduce)');
const shiner = () => part('./light.js').then(m => { light = m; }).catch(() => { /* the sound plays all the same */ });
const unlight = () => { light?.catchBall(); document.querySelectorAll('.lit,.glows,.whole').forEach(e => e.classList.remove('lit', 'glows', 'whole')); };
/* What to light at a time of the clip. only: just this letter group. first: the clip is a sentence that begins with this word of the list.
   box: a button with its own letters, when the word is not on the stage. */
function lighter(clip, {only, first, box} = {}) {
  let word = null, groups = [], spans = null, sure = false, lit = '';
  return ms => {
    if (!light) return; const holder = box || $('word'), bs = [...holder.querySelectorAll('.b')], k = first == null ? 0 : at - first;
    if (word !== `${at} ${list.length} ${holder.textContent}`) { word = `${at} ${list.length} ${holder.textContent}`; lit = ''; unlight(); // the word before must not stay lit on the page
      const times = first == null ? clip.times || [] : (clip.times || []).filter(t => t[1] >= clip.starts[k] - 5 && t[1] < (clip.starts[k + 1] ?? Infinity) - 5);
      let n = 0; groups = bs.map(b => [n, n += b.dataset.letters.length]);
      if (clip.joined && !times.length) { spans = []; sure = true; } // nothing of this word is heard
      else if (only) { const i = bs.indexOf(only), end = clip.times?.length ? clip.times.at(-1)[2] + 60 : Infinity; spans = bs.map((b, j) => j === i ? [clip.times?.[0]?.[1] ?? 0, end] : null); sure = i >= 0; }
      else ({spans, sure} = light.plan(bs.map(b => soundsOf(b.dataset.ipa)), times.map(t => t[3] == null ? t : [...t.slice(0, 3), groups.findIndex(g => t[3] >= g[0] && t[3] < g[1])])));
    }
    if (!box && sure && $('ballOn').checked) light.throwBall($('words'), bs, spans, ms, calm.matches); if (!$('litOn').checked) return; // two switches: either, both or none
    if (!sure) return holder.classList.add('whole');
    // With less motion nothing moves along: all letters that are heard in this word are lit together, for as long as it is said.
    const heard = spans.filter(Boolean), all = calm.matches && heard.length && ms >= Math.min(...heard.map(x => x[0])) && ms < Math.max(...heard.map(x => x[1]));
    const on = groups.filter((g, i) => spans[i] && (all || ms >= spans[i][0] && ms < spans[i][1])), key = on.join(';'), fresh = !on.length || holder.querySelector('.lit');
    if (key === lit && fresh) return; lit = key; light.paint([[holder], ...!box && lesson?.lights?.(at) || []], on);
  };
}

/* Plays one clip. Resolves true when it finished, false when something else took over.
   onTime is called while it plays, with the time in milliseconds. */
function play(clip, {rate = 1, from = 0, lone, onTime, glow} = {}) {
  const me = turn, shine = glow && ($('litOn').checked || $('ballOn').checked) && lighter(clip, glow); if (shine && !light) shiner();
  return new Promise(done => {
    let began = false, frame = 0, past = false;
    const over = ok => { past = true; cancelAnimationFrame(frame); if (me === turn) { unlight(); audio.onpause = null; now = null; free(); } done(ok && me === turn); };
    const follow = () => { if (past) return; if (me !== turn) return over(false); if (audio.currentTime > 0) { onTime?.(audio.currentTime * 1000); shine?.(audio.currentTime * 1000); } frame = requestAnimationFrame(follow); };
    // Something outside stopped the sound: a call, or unplugged headphones. The buttons have to know.
    audio.onpause = () => { if (me !== turn) over(false); else if (began && audio.paused && !audio.ended) { if (playing) stop(); hush(); over(false); } };
    audio.src = clip.url; audio.playbackRate = rate; audio.preservesPitch = audio.webkitPreservesPitch = true;
    if (from) { const seek = () => { if (me === turn) audio.currentTime = from / 1000; }; audio.readyState ? seek() : audio.addEventListener('loadedmetadata', seek, {once: true}); }
    audio.onplaying = () => {
      if (began || me !== turn) return; began = true; if (onTime || shine) follow();
      free(); mouthFrom(now = {clip, rate, lone});
    };
    audio.onended = () => over(true); audio.onerror = () => over(true);
    audio.play().catch(() => { if (me === turn) { stop(); note(line('tap_again')); } over(false); });
  });
}
/* The mouth goes on from here in the clip, also after a change of speed. It follows the sound's own clock: an iPhone says
   "playing" before anything is heard, up to a second before when headphones have to wake up. */
function mouthFrom(mine) {
  const {clip, rate} = mine, t0 = audio.currentTime * 1000; let t = null, last = 0;
  const clock = frame => {
    if (now !== mine || audio.ended) return Infinity;
    const heard = (audio.currentTime * 1000 - t0) / rate; if (t === null && heard <= 0) return null;
    // Some browsers move their clock in steps. Between them the mouth goes on by itself, and it never runs back.
    const next = t === null ? heard : t + frame - last; last = frame;
    return t = Math.max(t ?? 0, Math.abs(heard - next) > 90 ? heard : next + (heard - next) * .15);
  };
  move(clip.times.filter(t => t[2] > t0).map(([p, a, b]) => ({phoneme: p, start_ms: Math.max(0, a - t0) / rate, end_ms: (b - t0) / rate})), ((audio.duration || 1) * 1000 - t0) / rate, clock);
}
// The mouth alone, at a slow guess of the timing, when no recording can say it.
async function mime(sounds, pace = 1) {
  const me = turn, each = 190 / pace; free();
  move(sounds.map((p, k) => ({phoneme: p, start_ms: 60 + k * each, end_ms: 60 + (k + 1) * each})), 120 + sounds.length * each);
  await wait(Math.max(500, 120 + sounds.length * each)); return me === turn;
}
/* The clips of the single sounds in a letter group. Not every group has a clip of its own: x is k and s. */
const ALIKE = {'n̩': ['ə', 'n'], 'm̩': ['ə', 'm'], 'l̩': ['ə', 'l'], 'i': ['iː'], 'e': ['eː'], 'y': ['yː'], 'o': ['oː'], 'u': ['uː'], 'i̯': ['j'], 'e̯': ['eː'], 'u̯': ['u'], 'o̯': ['o'], 'ɲ': ['n', 'j'], 'p͡f': ['p', 'f'], 't͡ʃ': ['t', 'ʃ'], 'd͡ʒ': ['d', 'ʒ'], 'ɹ': ['ʁ']};
function soundClips(ipa, sounds) {
  if (!ipa) return []; if (has(sounds, ipa)) return [sounds[ipa]]; const all = soundsOf(ipa), out = [];
  for (let i = 0; i < all.length;) {
    let n = all.length - i; while (n && !has(sounds, all.slice(i, i + n).join(' '))) n--;
    if (n) { out.push(sounds[all.slice(i, i + n).join(' ')]); i += n; continue; }
    const like = ALIKE[all[i].normalize('NFC')] || ALIKE[all[i].normalize('NFD')]; if (!like?.every(x => has(sounds, x))) return []; out.push(...like.map(x => sounds[x])); i++;
  }
  return out;
}
// The same, with the soft ones (th, f, s) louder if the reader wants that. Only single sounds: words stay as they were recorded.
async function softened(ipa, sounds) {
  const clips = soundClips(ipa, sounds); if (!$('softOn').checked || !pack.soft?.length) return clips; const by = new Map(pack.soft.map(s => [sounds[s], s]));
  return Promise.all(clips.map(async c => by.has(c) ? (await part('./join.js')).louder(c, by.get(c), Number($('soft').value)).catch(() => c) : c));
}
/* A silent letter: first a crossed-out ear right below it. A tap on that says it in words, in the same place and aloud. */
function quiet(b, told, me) {
  const about = {letters: b.dataset.letters}, sign = el('span', told ? 'noear told' : 'noear'), unseen = line('letters_silent', about); unseen.classList.add('unseen'); note(unseen);
  if (!told) sign.append($('hear').querySelector('svg').cloneNode(true)); else sign.append(line('letters_silent', about));
  sign.setAttribute('aria-hidden', 'true'); b.append(sign);
  if (!told) return;
  const r = sign.getBoundingClientRect(), wide = document.documentElement.clientWidth; // never past the edge of the screen
  sign.style.translate = Math.round(Math.max(8 - r.left, Math.min(0, wide - 8 - r.right))) + 'px 0';
  if (pack.says && !silent()) audioFile(here('audio/say.bin')).then(c => { const clip = c['silent_' + about.letters.toLowerCase().replace('’', "'")]; if (clip && me === turn) play(clip); }).catch(() => {});
}
async function sayLetters(b, playsOn) {
  const told = b.querySelector('.noear'); // the crossed-out ear is there already: a second tap says it in words
  if (playing && !playsOn) stop(); unlock(); hush(); const me = turn, ipa = b.dataset.ipa;
  if (!ipa) { quiet(b, told, me); return; }
  note(); b.classList.add('on'); busy(b);
  let clip = null, trouble = false;
  if (pack.sounds && !silent()) try {
    const clips = await softened(ipa, await audioFile(here('audio/sounds.bin'))); if (me !== turn) return;
    clip = clips.length > 1 ? await (await part('./join.js')).join([{clips, gap: 0}], 0) : clips[0];
  } catch (e) { trouble = e.message !== 'not saved'; }
  if (me !== turn) return; free(); if (!clip) note(line(silent() ? 'not_saved' : trouble ? 'load_failed' : 'sound_none'));
  if (!trouble) await (clip ? play(clip, {glow: {only: b}}) : mime(soundsOf(ipa))); if (me === turn) b.classList.remove('on'); return me === turn;
}
/* A word without a recording, put together from pieces of recorded words. null: a piece is missing. */
const banks = new WeakMap();
async function pieced(symbols) {
  const [{Bank, lateness}, {decode}, files] = await Promise.all([part('./pieces.js'), part('./join.js'), audioFile(here('audio/pieces.bin'))]);
  if (!banks.has(files)) banks.set(files, (async () => {
    const rows = [], from = []; for (const k in files) if (k !== 'click') for (const w of files[k].times) { rows.push(w); from.push(files[k]); }
    const {data, rate} = await decode(files.click); return {bank: new Bank(rows), from, late: lateness(data, rate)};
  })());
  const {bank, from, late} = await banks.get(files), runs = bank.plan(symbols); if (!runs) return null;
  const sounds = new Map(); let rate; for (const [w] of runs) { const s = await decode(from[w]); sounds.set(w, s.data); rate = s.rate; }
  const {data, times} = bank.join(runs, w => sounds.get(w), rate, late); return {sound: Promise.resolve({data, rate}), times};
}
/* The recordings that say a word: its own, or else pieces of others, or else the single sounds of its letters. */
async function clipsFor(t) {
  // Clips of another word don't know the letter groups of this one.
  const loose = clips => clips.map(({group, ...c}) => c); if (t.like) return loose(await clipsFor(t.like)); if (t.say && !variant(t)) return loose((await Promise.all(t.say.map(w => clipsFor({w, v: 0})))).flat()); // 12: "twelve"
  const v = variant(t); if (!v || silent()) return [];
  if (v.a != null) { const c = (await audioFile(wordAudio(v)))[`${keyOf(t)}~${variants(t).indexOf(v)}`]; if (c) return [c]; }
  if (pack.pieces && v.s) try { const c = await (v.made ??= pieced(v.s)); if (c) return [c]; } catch { v.made = null; } // the single sounds can do it
  if (!pack.sounds || !v.p) return []; const sounds = await audioFile(here('audio/sounds.bin')); let n = 0; return v.p.flatMap(p => { const group = n; n += p[0].length; return soundClips(p[1], sounds).map(c => ({...c, group})); }); // group: the letter it begins with
}
async function joined(from, to, between) {
  const {join} = await part('./join.js'), pause = p => /[.!?:।॥…]/.test(p) ? 60 : /[,;–—]/.test(p) ? 260 : 45;
  // A recording that is not on this device leaves its word out; it does not stop the sentence. One that did not arrive may arrive next time.
  let lost = null; const some = await Promise.all(list.slice(from, to).map(t => clipsFor(t).catch(e => { if (e.message !== 'not saved') lost = e; return []; })));
  if (!some.some(c => c.length)) { if (lost) throw lost; return null; }
  return {...await join(some.map((clips, k) => ({clips, gap: pause(ending(list[from + k])), whole: !!list[from + k].say})), between, between ? 600 : 230), joined: true, partial: !!lost};
}
// An iPhone in silent mode mutes its own voice, but not recordings, and a page cannot tell. So it is not used there.
const APPLE_PHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
// Says a word that is not on the stage, such as the next one of a word ladder. b: the button that was touched.
async function sayAside(t, b) {
  if (playing) stop(); unlock(); hush(); const me = turn; note(); busy(b); let clip = null, made = false;
  try { const clips = await clipsFor(t); if (me !== turn) return false; made = clips.length > 1 || clips[0]?.sound; clip = made ? await (await part('./join.js')).join([{clips, gap: 0}], 90) : clips[0]; } catch { /* said below */ }
  if (me !== turn) return false; if (!clip) { free(); note(line('load_failed')); return false; }
  const ok = await play(clip, {rate: alone(), lone: true, glow: b?.querySelector('.b') ? {box: b} : null}); if (made) URL.revokeObjectURL(clip.url); return ok;
}
async function say(i, passing) {
  hush(); const me = turn, t = list[i]?.like || list[i], v = variant(t); if (!t) return false; let trouble = false; // like: a recorded word with the same sounds
  if (t.sound) return games.letters(0, 99); // a card of a lesson: letters, not a word
  busy($('hear'));
  // With a saved voice, nothing about the reader's own words has to be loaded.
  if (recorded(t) && !silent() && !(sample?.own && live() && !bundle)) {
    const path = wordAudio(v); if (passing && !cache.has(path)) { await wait(250); if (me !== turn) return false; }
    let clip; try { clip = (await wordFile(path))[`${keyOf(t)}~${variants(t).indexOf(v)}`]; }
    catch { if (me === turn) { stop(); free(); note(line('load_failed')); } return false; }
    if (me !== turn) return false;
    if (clip) return play(clip, {rate: alone(), lone: true, glow: {}});
  }
  if (speaker) try { const clip = await spoken(i, i + 1); if (me !== turn) return false; if (clip) { const ok = await play(clip, {rate: alone(), lone: true, glow: {}}); URL.revokeObjectURL(clip.url); return ok; } } catch { if (me !== turn) return false; }
  // The Reader's own voice comes first, also when it has to be put together. The device's voice is only for a language without pieces: two voices in one text sound wrong.
  if (!APPLE_PHONE && !t.made && !(pack.pieces && v?.s && !silent())) { const heard = await deviceSay(t); if (me !== turn) return false; if (heard !== null) return heard; }
  if (passing) { await wait(250); if (me !== turn) return false; }
  try { const clip = await joined(i, i + 1, 90); if (me !== turn) return false; if (clip) { const ok = await play(clip, {rate: alone(), lone: true, glow: {}}); URL.revokeObjectURL(clip.url); return ok; } } catch (e) { if (me !== turn) return false; trouble = e.message !== 'not saved'; }
  // Nobody can say it: let the mouth show the sounds, at a slow guess of the timing.
  free(); $('told').textContent = t.w; if (trouble) note(line('load_failed'));
  return mime((v?.p || []).flatMap(p => soundsOf(p[1])), alone());
}

// ---- Reading on ----
const cased = w => w !== w.toUpperCase() || w !== w.toLowerCase();
// "What a day!" said Mia: the quote ends but the sentence goes on, so only a short pause.
// The dot of "Mr." or of an initial ("J. Smith") does not end a sentence.
const SHORT = {en: /^(mrs?|ms|dr|prof|st|jr|sr|vs|[a-hj-z])$/i, de: /^(hr|fr|dr|prof|nr|st|bzw|ca|[a-z])$/i, fr: /^(m|mm|mr|dr|pr|st|ste|[b-xz])$/i};
const DOTTED = /^\p{L}(\.\s?\p{L})+$/u; // U.S. and z. B. go on; "5 p.m." can end a sentence
const ending = t => t.post.startsWith('.') && (SHORT[lang.tag.split('-')[0]]?.test(t.w) || DOTTED.test(t.w) && !/^[ap]\.m$/i.test(t.w)) ? t.post.slice(1) : t.post;
const MONTH = /^(januar|jänner|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)$/i; // "am 3. Mai"
const goesOn = (tokens, i) => { const w = tokens[i + 1]?.w; return !!w && (cased(w) && /^\p{Ll}/u.test(w) || /^\d{1,2}$/.test(tokens[i].w) && MONTH.test(w)); };
const rate = () => Number($('speed').value);
// One word alone follows the slider just as a sentence does, so it is at least as slow as in the sentence. It is never faster than recorded.
const alone = () => Math.min(1, rate());
const live = () => !!sample?.own && !!speaker && !speaker.slow;
const canRead = () => live() || !silent() && !!(pack.counts.recorded || !sample?.own && sample?.sentences?.length);
// The two buttons say what they really play: in a lesson that can be sounds, words or a story.
const PLAYS = {sound: 'play_sounds', words: 'play_words', heart: 'play_words', board: 'hear_word', ladder: 'hear_word', story: 'play_story', maze: 'play_story', big: 'hear_word'};
function nameButtons() {
  const ear = $('hear'), play_ = $('play'); ear.dataset.uiLabel = list[at]?.sound ? 'hear_sound' : 'hear_word'; label(ear, ear.dataset.uiLabel);
  play_.dataset.uiLabel = playing ? 'pause' : lesson && PLAYS[document.body.dataset.step] || 'play'; label(play_, play_.dataset.uiLabel);
}
function setPlaying(on) { playing = on; nameButtons(); $('play').classList.toggle('playing', on); $('note').setAttribute('aria-live', on ? 'off' : 'polite'); }
// Every start of Play is one run. After a stop, whatever an older run was waiting for is of no use.
let run = 0;
function stop() { run++; setPlaying(false); }

/* A sentence may have a second recording, spoken slowly by the voice: "12@0.7". The one
   nearest the wanted speed is used, so the browser stretches the sound as little as possible. */
let clipPace = 1;
function sentenceClip(clips, from) {
  const far = p => Math.abs(Math.log(rate() / p));
  clipPace = Object.keys(clips).map(k => k.split('@')).filter(([n]) => Number(n) === from).map(([, p]) => Number(p ?? 1)).sort((a, b) => far(a) - far(b))[0];
  return clips[clipPace === 1 ? from : `${from}@${clipPace}`];
}
// The reader's own text, cut into sentences. A very long one is cut at a comma.
// A blank line ends one, and so does the end of a heading or of a line in a list: the same rule as in meanings.js.
function sentencesOf(tokens) {
  const starts = [0]; let row = 0; tokens.forEach((t, i) => {
    const long = i + 1 - starts.at(-1), next = tokens[i + 1]; row += t.pre.length + t.w.length + t.post.length + 1; if (!next) return;
    const ends = t.gap?.length > 1 || t.gap && !/[,;:—-]["'”’)]*$/.test(t.post) && (row <= 40 && /^[\p{Lu}\p{N}]/u.test(next.w) || BULLET.test(next.pre.trim())); if (t.gap) row = 0;
    if (ends || /[.!?…।॥]/.test(ending(t)) && !goesOn(tokens, i) || long >= 40 || long >= 18 && /[,;:]/.test(ending(t))) starts.push(i + 1);
  }); return starts;
}
/* The reader's own text is made ready first, and then plays without a stop. A saved voice speaks the
   sentences; without one, the recordings of the single words are put together. Playing starts as
   soon as the rest is sure to be ready in time, or after three quarters of a minute. */
const JOINED = 1.4; // words said alone are longer than words in a sentence
const makeSentence = async (from, to) => {
  if (live()) try { const c = await spoken(from, to, sample.id_); if (c) return c; } catch (e) { console.warn('voice:', e.message); /* the recordings can do it */ }
  return joined(from, to);
};
/* Sentences are made one at a time, always the next one the reader will need. ready(n) promises its clip. */
function ready(n) {
  const s = sample; s.made ??= new Map(); if (s.sentences[n] == null) return null;
  if (!s.made.has(n)) { const job = {}; job.clip_ = new Promise((ok, no) => Object.assign(job, {ok, no})); job.clip_.catch(() => {}); s.made.set(n, job); make(s); }
  return s.made.get(n).clip_;
}
/* While it plays, the rest is made ready too. Before that, and after Stop, a saved voice goes on for three sentences, and
   recordings are not loaded at all. */
const AHEAD = 3;
async function make(s) {
  if (s.busy) return; s.busy = true;
  for (let next; s === sample;) {
    if (!playing) { const from = s.sentences.findLastIndex(x => x <= at); for (const [n, j] of [...s.made]) if (!j.over && !(live() && n >= from && n < from + AHEAD)) { j.over = j.gone = true; s.made.delete(n); j.ok(null); } }
    const waiting = [...s.made].filter(([, j]) => !j.over).map(([n]) => n).sort((a, b) => a - b), here_ = s.sentences.findLastIndex(from => from <= at);
    if ((next = waiting.find(n => n >= here_) ?? waiting[0]) === undefined) break;
    const n = next, job = s.made.get(n), began = performance.now(), to = s.sentences[n + 1] ?? list.length; let c = null, bad = null;
    try { c = await makeSentence(s.sentences[n], to); } catch (e) { bad = e; }
    job.over = true; if (s !== sample || job.gone) { if (c) URL.revokeObjectURL(c.url); job.ok(null); continue; }
    if (bad) { s.made.delete(n); job.no(bad); continue; }
    const took = performance.now() - began, size = to - s.sentences[n]; if (s.wordsMade && size > 3) s.slowest = Math.max(s.slowest || 0, took / size); s.spent = (s.spent || 0) + took; s.wordsMade = (s.wordsMade || 0) + size; job.clip = c; job.ok(c);
  }
  s.busy = false; if (s !== sample) for (const j of s.made.values()) j.ok(null);
}
// The sentence with this word, or every sentence, has to be made again.
function remake(word) {
  const s = sample; if (!s?.made) return; const only = word == null ? null : s.sentences.findLastIndex(from => from <= word);
  for (const [n, j] of [...s.made]) if (only == null || n === only) { if (j.clip) URL.revokeObjectURL(j.clip.url); j.gone = true; if (!j.over) { j.over = true; j.ok(null); } s.made.delete(n); }
}
const drop = (s, n) => { const j = s.made?.get(n); if (j?.clip) { URL.revokeObjectURL(j.clip.url); s.made.delete(n); } };
const readyFirst = s => { const from = s.sentences.findLastIndex(x => x <= at); for (let n = from; n < Math.min(from + AHEAD, s.sentences.length); n++) ready(n).catch(() => {}); };
// How long the rest will take, at worst: a phone slows down when it is warm or busy. At least three sentences are ready before the first one plays.
const left = (s, count) => count ? 1500 + 2 * count * Math.max(s.slowest || 0, s.spent / Math.max(1, s.wordsMade)) : 0;
async function prepare(n, mine) {
  const s = sample, began = performance.now(), last = s.sentences.length - 1, bar = el('progress'), all = list.length - s.sentences[n]; bar.max = 1; bar.setAttribute('aria-label', words('voice_wait'));
  const showing = setTimeout(() => { if (mine === run) { $('note').setAttribute('aria-live', 'polite'); note(el('span', 'unseen', words('voice_wait')), bar); } }, 400);
  try {
    let have = 0, count = 0;
    for (let k = n; k <= last; k++) {
      const c = await Promise.race([ready(k), wait(Math.max(0, 45000 - (performance.now() - began))).then(() => 'late')]); if (mine !== run || s !== sample) return false; if (c === 'late') return true;
      count += (s.sentences[k + 1] ?? list.length) - s.sentences[k]; bar.value = count / all; have += (c?.ms || 0) / speed(c);
      const long = performance.now() - began; if (left(s, all - count) < have && (k >= n + 2 || k + 1 >= last && have > 4000) || long > 45000) return true;
    }
    return true;
  } finally { s.far = Math.max(AHEAD, (s.made?.size || 0) + 1); clearTimeout(showing); if (bar.isConnected) note(); if (playing) $('note').setAttribute('aria-live', 'off'); }
}
const speed = c => rate() * (c?.joined ? JOINED : 1);
async function playOwn(mine) {
  const s = sample; let heard = false;
  try {
    for (let n = s.sentences.findLastIndex(from => from <= at); mine === run && s.sentences[n] != null; n++) {
      const from = s.sentences[n], skip = Math.max(0, at - from); show();
      // Borrowed recordings leave gaps. Such a sentence is read word by word: a recording, the device's voice, or the mouth alone. No word is passed over.
      const end = s.sentences[n + 1] ?? list.length; if (lang.borrowed && list.slice(from, end).some(t => !recorded(t))) {
        for (heard = true; ; at++) { show(); if (!await say(at) || mine !== run || s !== sample) return; if (at + 1 >= end) break; await wait(60 / rate()); if (mine !== run) return; }
        if (s.sentences[n + 1] == null) return; await wait(250 / rate()); if (mine !== run) return; at = end; continue;
      }
      if (!s.made?.get(n)?.clip && !await prepare(n, mine)) return;
      const clip = await ready(n); if (mine !== run || s !== sample) return;
      // A voice on a slow device needs its lead. Recordings cost data, so only the next few are loaded.
      for (const k of [...s.made.keys()]) if (k < n - 1) drop(s, k);
      for (let k = n + 1; k < (live() ? s.sentences.length : Math.min(s.sentences.length, n + 1 + (s.far || AHEAD))); k++) ready(k)?.catch(() => {});
      if (clip) {
        heard = true; clipPace = clip.joined ? 1 / JOINED : 1; show(); const ok = await play(clip, {rate: speed(clip), glow: {first: from}, from: skip ? Math.max(0, clip.starts[skip] - 40) : 0, onTime(ms) {
          if (audio.seeking) return; let k = skip; while (k + 1 < clip.starts.length && clip.starts[k + 1] <= ms + 30) k++;
          if (from + k !== at) { at = from + k; show(); }
        }}); if (clip.partial) drop(s, n); if (!ok || mine !== run) return;
      }
      if (s.sentences[n + 1] == null) { if (!heard) { stop(); note(line('word_no_recording')); } return; }
      await wait(250 / rate()); if (mine !== run) return; at = s.sentences[n + 1];
    }
  } catch { if (mine === run) { stop(); note(line(speaker ? 'voice_failed' : 'load_failed')); } }
}
// The words and sounds of a lesson, one by one, with a pause to say them too.
async function playEach(mine) {
  for (;;) { show(); if (!await say(at) || mine !== run || at >= list.length - 1) return; await wait(sample.each / rate()); if (mine !== run) return; at++; }
}
async function playSentences(mine) {
  if (sample.each) return playEach(mine);
  if (sample.own || sample.unsaid || !sample.sentences?.length) { clipPace = 1; sample.sentences = sample.sentences?.length ? sample.sentences : sentencesOf(list); return playOwn(mine); }
  const s = sample; let clips; busy($('play')); try { clips = await audioFile(here(`audio/p-${sample.id}.bin`)); } catch { if (mine === run) { stop(); free(); note(line('load_failed')); } return; }
  while (mine === run && s === sample) {
    const k = sample.sentences.findLastIndex(from => from <= at), from = sample.sentences[k], next = sample.sentences[k + 1], clip = sentenceClip(clips, from), skip = at - from;
    show(); hush();
    const ok = await play(clip, {rate: rate() / clipPace, glow: {first: from}, from: skip ? Math.max(0, clip.starts[skip] - 40) : 0, onTime(ms) {
      if (audio.seeking) return; let n = skip; while (n + 1 < clip.starts.length && clip.starts[n + 1] <= ms + 30) n++;
      if (from + n !== at) { at = from + n; show(); }
    }});
    if (!ok || mine !== run || next == null) return;
    await wait(350 / rate()); if (mine !== run) return; at = next;
  }
}
async function playAll() {
  if (playing) { stop(); hush(); return; }
  if (!canRead()) return note(line('sentences_not_saved'));
  hush(); unlock(); const mine = ++run; setPlaying(true); if (at >= list.length - 1) at = 0;
  await playSentences(mine);
  if (mine === run) stop();
}
function go(i) {
  if (playing) stop(); unlock(); hush(); at = Math.max(0, Math.min(list.length - 1, i)); show();
  say(at, true);
}

// ---- Opening a passage, a text or a language ----
function open(tokens, from) {
  stop(); hush(); if (!from.lesson) leaveLesson(); for (const p of sample?.made?.values() || []) if (p.clip) URL.revokeObjectURL(p.clip.url);
  list = tokens; sample = from; at = 0;
  const some = pack.counts.recorded > 0 && !speaker;
  $('text').replaceChildren(...list.map((t, i) => { const b = el('button', some && !recorded(t) && !t.say ? 'none' : '', t.pre + t.w + t.post); b.type = 'button'; b.onclick = () => { closeMenu(); go(i); }; return b; }));
  speedShown(); show(); $('play').disabled = !list.length;
}
async function openPassage(id) {
  const me = ++opening;
  try {
    const p = await json(here(`passages/${id}.json`)); if (me !== opening) return;
    Object.assign(entries, p.entries); open(p.words.map(([pre, w, post, v]) => ({pre, w, post, v})), p); $('passage').value = id;
    // No sound is loaded before the reader asks for one: many people pay for every megabyte.
  } catch { if (me === opening) { $('passage').value = sample && !sample.own ? sample.id : ''; note(line('load_failed')); } } // so that it can be chosen again
}
/* A lesson has its own address, such as /en-us/?lesson=ch, so a teacher can send it. */
/* ?lesson=step-22 opens a lesson, &part=board one of its parts, and &word=sail puts a word on its board: for a link to one thing. */
const lessonAddress = (id, first = {}) => { const u = new URL(location.href); id ? u.searchParams.set('lesson', id) : u.searchParams.delete('lesson'); for (const k of ['part', 'word']) first[k] ? u.searchParams.set(k, first[k]) : u.searchParams.delete(k); if (u.href !== location.href) history.replaceState(null, '', u); };
function leaveLesson() { if (!lesson) return; lesson.leave(); lesson = null; lessonAddress(); markLesson(); }
// The lesson that is open: its button in the menu, and its name beside the title of the closed list.
// Many lessons are listed in groups of about eight. The group of the open lesson is open, or the first one.
function lessonGroups(all) {
  const n = Math.max(1, Math.round(all.length / 8)), size = Math.ceil(all.length / n), box = b => { const d = el('div', 'steps'); d.append(...b); return d; }; if (n === 1) return [box(all)];
  return Array.from({length: n}, (_, i) => { const d = el('details'), part = all.slice(i * size, (i + 1) * size); d.name = 'lessons'; d.append(el('summary', '', `${i * size + 1}–${i * size + part.length}`), box(part)); return d; });
}
function lessonGroup() { const all = [...$('lessons').querySelectorAll('details')], now = all.find(d => d.querySelector('[aria-current]')) || all[0]; all.forEach(d => { d.open = d === now; }); }
function markLesson(id) { $('lessonNow').textContent = pack.lessons?.find(x => x.id === id)?.label ?? ''; document.querySelectorAll('#lessons button').forEach(b => b.dataset.id === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')); }
// What the board, the ladder and the maze of a lesson borrow. Each of them starts from a touch.
const games = {
  // The sounds that begin at letter from or later, and before letter to: one after the other.
  async letters(from, to) {
    let n = 0; for (const b of [...$('word').querySelectorAll('.b')].filter(b => { const at = n; n += b.dataset.letters.length; return b.dataset.ipa && at >= from && at < to; })) if (!await sayLetters(b, true)) return false;
    return true;
  },
  say() { if (playing) stop(); unlock(); return say(at); }, play: () => { if (!playing) playAll(); },
  hear: sayAside, hush() { stop(); hush(); note(); }, put(n) { at = n; show(); },
  async pause(ms) { const me = turn; await wait(ms); return me === turn; }
};
async function openLesson(id, first = {}) {
  const me = ++opening;
  try {
    const [{openLesson: start}, data] = await Promise.all([part('./lesson.js'), json(here(`lessons/${id}.json`))]); if (me !== opening) return;
    leaveLesson(); $('passage').selectedIndex = -1; const after = pack.lessons[pack.lessons.findIndex(x => x.id === id) + 1]; lesson = start({el, open, drawWord, go, entries, part, ...games, at: () => at, close: () => openPassage(pack.passages[0].id), after: after ? () => openLesson(after.id) : null, first}, structuredClone(data)); lessonAddress(id, first); show(); markLesson(id);
    if (bundle && !await bundle.match(new URL(here(`audio/l-${id}.bin`), document.baseURI)) && me === opening) note(line('lessons_not_saved'), push('offline', openSave));
  } catch { if (me === opening) note(line('load_failed')); }
}
/* "read", "live", "lead": the words around one tell which of its pronunciations is meant. The reader can still switch. */
async function chooseMeanings(tokens) {
  const several = tokens.filter(t => variants(t)?.length > 1 && variants(t).every(v => v.m)); if (!pack.meanings || !several.length) return;
  const [data, {choose}] = await Promise.all([json(here('meanings.json')), part('./meanings.js')]);
  let text = ''; for (const t of tokens) { t.at = text.length + t.pre.length; text += t.pre + t.w + t.post + (t.gap || ' '); }
  for (const t of several) { const c = choose(data, keyOf(t), text, t.at, variants(t).length); if (c) { t.v = c.pick; t.unsure = !c.sure; } } // not sure: the other one is offered too
}
/* A small Phonetisaurus model comes with every language that has one. The optional voice brings a larger one. */
const guessers = new Map();
async function guessed(strange) {
  if (!pack.letters || silent()) return [];
  if (!guessers.has(lang.tag)) guessers.set(lang.tag, (async () => {
    const [{Speller}, {load}, r] = await Promise.all([part('./voice/spell.js'), part('./voice/letters.js'), reach(here('letters.bin'))]); if (!r.ok) throw Error('letters');
    return new Speller(lang.tag.split('-')[0], {}, load(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
  })());
  const tag = lang.tag; try { const speller = await guessers.get(tag); return strange.map(w => ({p: speller.pieces(w), s: speller.symbols(w).join('')})); } catch (e) { guessers.delete(tag); throw e; }
}
const allKeys = tokens => tokens.flatMap(t => [keyOf(t), ...t.say || []]);
const NUMBER = /[\d½¼¾⅓⅔]/, LONGEST = 10_000;
async function openText(text) {
  // A very long text is read up to its last whole sentence. The box keeps all of it, and says so.
  if (text.length > LONGEST) { const first = text.slice(0, LONGEST), end = Math.max(first.search(/[.!?…][^.!?…]*$/) + 1, first.lastIndexOf('\n')); text = first.slice(0, end > LONGEST / 2 ? end : first.lastIndexOf(' ')); }
  const tokens = parse(text), me = ++opening, base = lang.tag.split('-')[0]; if (!tokens.length) return note(line('own_empty'));
  note(line('loading'));
  try {
    if (tokens.some(t => NUMBER.test(t.w) || DOTTED.test(t.w))) { const {sayNumbers, sayShort} = await part('./voice/spell.js'); sayNumbers(base, tokens); for (const t of tokens) if (!t.say && sayShort(base, t.w)) t.say = sayShort(base, t.w); }
    // German capitals write ss for ß: STRASSE is Straße.
    const loud = base === 'de' ? tokens.filter(t => /SS/.test(t.w) && t.w === t.w.toUpperCase()) : [], ways = t => { const k = wordKey(t.w); return [...k.matchAll(/ss/g)].map(m => k.slice(0, m.index) + 'ß' + k.slice(m.index + 2)); };
    const got = await lookUp([...allKeys(tokens), ...loud.flatMap(ways)]); if (me !== opening) return; Object.assign(entries, got);
    for (const t of loud) if (!has(entries, wordKey(t.w))) t.key = ways(t).find(k => has(entries, k));
  }
  catch { if (me === opening) note(line('load_failed')); return; }
  // Phonetisaurus gives the letter groups and sounds of words that are not in the list.
  const strange = [...new Set(tokens.flatMap(t => t.say ? t.say : [keyOf(t)]).filter(k => !has(entries, k) && !NUMBER.test(k)))];
  if (strange.length) try { const got = speaker ? await speaker.ask('spell', {words: strange}) : await guessed(strange); if (me !== opening) return; strange.forEach((k, i) => { if (got[i]?.p) entries[k] = {v: [{...got[i], g: 1}]}; }); } catch { /* they stay without colors */ }
  if ($('passage').selectedIndex >= 0) $('passage').selectedIndex = -1;
  tokens.forEach(pickForm); try { await chooseMeanings(tokens); } catch { /* the first one, as before */ } if (me !== opening) return;
  open(tokens, {own: true, id_: me, sentences: sentencesOf(tokens)});
  // A saved voice starts at once. Recordings are not loaded before the reader asks for sound.
  if (live()) readyFirst(sample); if (!$('own').hidden) { toggleOwn(false); $($('readOn').checked ? 'play' : 'hear').focus(); }
  // A language with few recordings: say where the sound comes from, and its size, before anybody saves it.
  if (lang.voice && !speaker && pack.status.includes('voice_needed') && tokens.some(t => !recorded(t))) return note(line('own_needs_voice', {mb: (lang.voice.bytes / 1e6).toLocaleString(ui.lang, {maximumFractionDigits: 1})}), push('voice_get', openVoice));
  const cost = costOf(tokens); if (cost > 1e6) note(line('own_cost', {mb: (cost / 1e6).toLocaleString(ui.lang, {maximumFractionDigits: 1})}), push('own_save', openSave));
}
/* What hearing all of a text would load, in bytes. People who pay for data should know it before they press Play. */
function costOf(tokens) {
  if (bundle || live() || silent() || !pack.bytes) return 0; const paths = new Map();
  const add = t => { const v = variant(t); if (v?.a != null) paths.set(wordAudio(v), pack.bytes.words[v.a]); else if (v) for (const x of ['pieces', 'sounds']) if (pack[x]) { paths.set(here(`audio/${x}.bin`), pack.bytes[x]); break; } };
  for (const t of tokens) t.say && !variant(t) ? t.say.forEach(w => add({w, v: 0})) : add(t);
  return [...paths].reduce((n, [path, size]) => n + (cache.has(path) ? 0 : size || 0), 0);
}
// "Erase my text": the box, the words on the screen and their sounds. The browser then has an empty box to remember.
async function erase() {
  $('ownText').value = ''; $('ownText').defaultValue = ''; ownLength(); if (sample?.own) { hush(); stop(); await openPassage(pack.passages[0].id); }
  note(line('own_erased')); $('ownText').focus();
}
function ownLength() { const n = $('ownText').value.length; $('ownLong').hidden = n <= LONGEST; if (n > LONGEST && ui) say_($('ownLong'), 'own_long', {n: LONGEST.toLocaleString(ui.lang)}); $('erase').disabled = !n && !sample?.own; }
function match(wanted) {
  const w = String(wanted || '').replace('_', '-').toLowerCase(); if (!w) return null;
  return languages.find(l => l.tag.toLowerCase() === w) || languages.find(l => l.tag.toLowerCase().split('-')[0] === w.split('-')[0]) || null;
}
async function openLanguage(next, wished = true) {
  const me = ++opening; if (playing) stop(); hush(); const before = lang; lang = next; showLanguage();
  try { bundle = await savedBundle(next.tag); await openSpeaker(); } catch { bundle = null; } if (me !== opening) return;
  let p, u;
  try { [p, u] = await Promise.all([json(here('pack.json')), json(here('ui.json'))]); }
  catch {
    if (me !== opening) return; lang = before; if (before) showLanguage();
    if (ui) return note(line('load_failed')); canSay(); if (location.protocol === 'file:') return note('This page must be opened from a web address. Opening the file directly does not work.');
    // Another language may be saved on this device. Without a language in the address it opens by itself; otherwise it is offered.
    const others = []; for (const l of languages) if (l !== next && await savedBundle(l.tag).catch(() => null)) others.push(l); if (me !== opening) return;
    if (others.length && !asked) return openLanguage(others[0], false);
    const button = (text, run, tag) => { const b = el('button', '', text); b.type = 'button'; b.onclick = run; if (tag) b.lang = tag; return b; }, d = $('note').dataset;
    return note(d.failed, button(d.again, () => location.reload()), ...others.map(l => button(l.name, () => goTo(l), l.tag)));
  }
  if (me !== opening) return;
  pack = p; ui = u; entries = Object.create(null);
  if (Object.keys(u.strings).length < Number($('languages').dataset.texts)) spare = await fetch('strings.json').then(r => r.json()).catch(() => ({})); // a language that was saved before the page
  if (me !== opening) return; if (wished) store.set('language', next.tag);
  $('softRow').hidden = !pack.soft?.length; if ($('softRow').hidden) unfold('softUnder', false); translate(); canSay(); applySyllables(); applyMarks(); applyFacing();
  for (const id of ['words', 'text', 'ownText']) { const e = $(id); e.lang = pack.tag; e.dir = pack.dir; e.classList.toggle('deva', pack.script === 'Deva'); }
  $('passage').lang = pack.tag;
  pack.fonts ? document.documentElement.style.setProperty('--script', pack.fonts + ',') : document.documentElement.style.removeProperty('--script');
  const status = pack.status.map(s => 'status_' + s); if (ui.lang === 'en' && !/^en/.test(pack.tag)) status.push('ui_english'); if (ui.status === 'draft') status.push('ui_draft');
  $('status').replaceChildren(...status.flatMap(s => [line(s), ' ']), ...lang.note ? [el('span', '', lang.note)] : []);
  $('counts').replaceChildren(line('counts', {words: pack.counts.words.toLocaleString(ui.lang), recorded: pack.counts.recorded.toLocaleString(ui.lang)}));
  $('credits').replaceChildren(...(pack.voice ? [line('voice'), `: ${pack.voice.name} (${pack.voice.licence}).`] : []));
  $('passage').replaceChildren(...pack.passages.map(x => new Option(x.title, x.id)));
  $('lessonSet').hidden = !pack.lessons?.length;
  $('lessons').replaceChildren(...lessonGroups((pack.lessons || []).map(x => { const b = el('button', '', x.label); b.type = 'button'; b.lang = pack.tag; b.dataset.id = x.id; b.onclick = () => { closeMenu(); openLesson(x.id); }; return b; })));
  const asked = new URL(location.href).searchParams, wanted = asked.get('lesson');
  if (pack.lessons?.some(x => x.id === wanted)) { await openLesson(wanted, {part: asked.get('part'), word: asked.get('word')}); if (lesson) return; }
  await openPassage(pack.passages[0].id);
}
const closeMenu = () => { if ($('menu').open) $('menu').close(); };
function toggleOwn(on) { $('own').hidden = !on; $('ownBtn').setAttribute('aria-expanded', on); ownLength(); if (on) $('ownText').focus(); }

// ---- Every line of the menu can be heard, by people who cannot read it yet. Hearing never changes a setting. ----
const mouthOn = () => $('mouthOn').checked;
/* One button at the top of the menu turns it on: then a tap on anything says what it is called and changes
   nothing, for people who cannot read it yet. */
let saying = null, telling = false;
function tell(on) { telling = on; $('tell').setAttribute('aria-pressed', on); $('menu').classList.toggle('telling', on); if (saying) { saying.classList.remove('said'); saying = null; hush(); } }
async function sayName(e) {
  if (playing) stop(); hush(); saying?.classList.remove('said'); unlock(); saying = e; e.classList.add('said'); const me = turn, d = e.dataset;
  const [file, key] = d.name ? ['names.bin', d.name] : [here('audio/say.bin'), d.title != null ? 'title:' + $('passage').value : d.say];
  try { const clip = (await audioFile(file))[key]; if (clip && me === turn) await play({...clip, times: []}); } catch { /* no connection: the text is still there */ }
  if (saying === e) { saying = null; e.classList.remove('said'); }
}
$('menu').addEventListener('click', e => {
  if (!telling || e.target.closest('#tell,#close') || e.target === $('menu')) return; e.preventDefault(); e.stopPropagation();
  const named = '[data-say],[data-name],[data-title]', on = e.target.closest(named) || e.target.closest('fieldset,section')?.querySelector(named); if (on) sayName(on);
}, true);
$('menu').addEventListener('keydown', e => {
  if (!telling || !e.target.matches('input,select') || /^(Tab|Escape)$/.test(e.key) || e.ctrlKey || e.metaKey) return; e.preventDefault(); e.stopPropagation();
  const way = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key]; // the arrows only move, and choose nothing
  if (way && e.target.type === 'radio') { const all = [...document.querySelectorAll(`[name=${e.target.name}]`)]; all[(all.indexOf(e.target) + way + all.length) % all.length].focus(); return; }
  const on = /^( |Enter)$/.test(e.key) && e.target.closest('[data-say],[data-name],[data-title]'); if (on) sayName(on);
}, true);
const canSay = () => document.body.classList.toggle('nosay', !pack?.says || silent());

// ---- Settings ----
function speedShown() {
  const hint = $('ownHint').firstElementChild; hint.hidden = !!speaker && !speaker.slow || !lang.voice; if (lang.voice) say_(hint, speaker?.slow ? 'voice_slow' : 'own_words_voice');
  $('speedOut').textContent = rate().toFixed(1) + '×';
  const s = $('speed'), dots = [...$('pace').children], n = Math.round((rate() - s.min) * 10); dots.forEach((d, i) => { d.classList.toggle('on', i <= n); d.classList.toggle('now', i === n); });
  $('slower').setAttribute('aria-disabled', n <= 0); $('faster').setAttribute('aria-disabled', n >= dots.length - 1);
}
// One step slower or faster: the turtle, the rabbit and the up and down keys. The same setting as in the menu.
function pace(way) { const s = $('speed'), was = s.value; s.value = Number(was) + .1 * way; if (s.value !== was) s.oninput(); }
$('pace').append(...Array.from({length: 9}, () => el('i')));
[['slower', -1], ['faster', 1]].forEach(([id, way], i) => { $(id).append(document.querySelectorAll('#speedBox .beast')[i].cloneNode(true)); $(id).onclick = () => { pace(way); $('told').textContent = $('speedOut').textContent; }; });
// Opens or closes what is behind an arrow in the menu.
function unfold(id, on = true) {
  const box = $(id); if (box.hidden !== on) return; box.hidden = !on; document.querySelector(`[aria-controls=${id}]`).setAttribute('aria-expanded', on);
  if (on && box.querySelector('canvas')) mouth(true); if (on && id === 'aboutSources') sources(); if (on && id === 'aboutVersions') versions();
}
function radios(name, fallback, change) {
  const saved = store.get(name, fallback);
  document.querySelectorAll(`[name=${name}]`).forEach(r => { r.checked = r.value === saved; r.onchange = () => { store.set(name, r.value); change(); }; });
  if (!document.querySelector(`[name=${name}]:checked`)) document.querySelector(`[name=${name}]`).checked = true;
}
const shown = store.get('show', {}), off = {col: 'nocol', ipa: 'noipa', vow: 'novow', dots: 'nodots', readOn: 'noplay', quietOn: 'noquiet', mouthOn: 'nomouth', litOn: 'nolit', ballOn: 'noball'};
if (store.get('drawing') === 'none') { store.set('drawing', 'line'); shown.mouthOn = false; store.set('show', shown); } // "no mouth" was a picture until 2026-12-30
/* Syllables as dots or as arcs: chosen for each language. German starts with arcs, as in its schools, the others with dots. */
const syllables = store.get('syllables', {}), arcsFirst = ['de'];
function applySyllables() {
  if (!lang) return; const how = syllables[lang.tag] ?? (arcsFirst.includes(lang.tag.split('-')[0]) ? 'arcs' : 'dots'), arcs = $('dots').checked && how === 'arcs';
  document.querySelectorAll('[name=syllables]').forEach(r => { r.checked = r.value === how; r.onclick = () => { syllables[lang.tag] = r.value; store.set('syllables', syllables); $('dots').checked = shown.dots = true; store.set('show', shown); applyShow(); if (list.length) show(); }; });
  document.body.classList.toggle('arcs', arcs); document.body.classList.toggle('low', arcs && !!window.vowelMarks?.knows(lang.tag)); // low: under the hearts, bars and brackets
  const dotted = (e, parts) => e.replaceChildren(...parts.flatMap((p, i) => i ? [el('i', '', '·'), p] : [p])), arched = (e, parts) => e.replaceChildren(...parts.map(p => el('span', '', p)));
  const name = words('syllables_dotted').split('·'), parts = words('syllables_example').split('·'), [one, two] = $('sylSet').querySelectorAll('.pic'); dotted($('dotsPic'), name); arched($('arcsPic'), name); dotted(one, parts); arched(two, parts);
}
function applyShow() {
  applySyllables();
  for (const id in off) document.body.classList.toggle(off[id], !$(id).checked);
  document.body.classList.toggle('haslines', $('ipa').checked); // lines lead from the letters to their sounds
}
for (const id in off) { if (id in shown) $(id).checked = shown[id]; $(id).onchange = () => { shown[id] = $(id).checked; store.set('show', shown); applyShow(); if (id === 'col') drawMouth(); if (id === 'mouthOn') { if (mouthOn()) mouth(); else { stopMouth(); drawMouth(); } } if (list.length) show(); }; }
applyShow();
$('speed').value = store.get('speed', $('speed').value);
$('speed').oninput = () => { if (telling) { $('speed').value = store.get('speed', .7); return; } store.set('speed', $('speed').value); speedShown(); if (playing || now?.lone) { audio.playbackRate = playing ? rate() / clipPace : alone(); stopMouth(); if (now && !audio.paused) { now.rate = audio.playbackRate; mouthFrom(now); } } };
radios('tap', 'sound', () => show());
// Soft sounds louder: a switch, and behind its arrow how much. Moving the slider says nothing by itself; the ear says "th" as it is now.
$('softOn').checked = store.get('soft-on', false); $('soft').value = store.get('soft', 9);
$('softOn').onchange = () => { store.set('soft-on', $('softOn').checked); if ($('softOn').checked) unfold('softUnder'); };
$('soft').oninput = () => { if (telling) { $('soft').value = store.get('soft', 9); return; } store.set('soft', $('soft').value); $('softOn').checked = true; store.set('soft-on', true); };
$('softHear').onclick = async () => {
  if (telling) return; if (playing) stop(); unlock(); hush(); const me = turn;
  try { const [clip] = await softened('θ', await audioFile(here('audio/sounds.bin'))); if (me === turn) await play(clip); } catch { if (me === turn) note(line('load_failed')); }
};
radios('drawing', 'line', () => { if (!mouthOn()) $('mouthOn').click(); else mouth(); });
// The background follows the device. Checked, it is always light or always dark. '' is stored for the device, as before.
const themeNow = store.get('theme', ''), applyTheme = () => { const t = $('themeOn').checked ? picked('theme') : ''; t ? document.documentElement.dataset.theme = t : delete document.documentElement.dataset.theme; store.set('theme', t); const c = $('themePic'); c.className = 'chip ' + ({light: 'day', dark: 'night'}[t] || 'sys'); c.textContent = t ? 'T' : 'SYS'; drawMouth(); };
const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
document.querySelectorAll('[name=theme]').forEach(r => { r.checked = r.value === themeNow; r.onclick = () => { $('themeOn').checked = true; applyTheme(); }; });
$('themeOn').checked = !!themeNow; $('themeOn').onchange = () => { const other = matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark'; document.querySelectorAll('[name=theme]').forEach(r => { r.checked = $('themeOn').checked && r.value === other; }); applyTheme(); if ($('themeOn').checked) unfold('theme'); }; if (themeNow) applyTheme();
// The Reader's letters or the device's. A word is measured again when the letters change, or arrive.
const refit = () => { if (list.length) { fit(); drawLines(); } };
// Vowel marks, behind the arrow in the menu. English: the simple ones with hearts, or one for every vowel (marks);
// where the heart (heart) and the line under regular patterns (pattern) go in the simple ones.
// The menu pictures are drawn by the same rule, so they always show what the marks look like.
const SAID = [{p: [['s', 's'], ['ai', 'ɛ'], ['d', 'd']]}, 'said'], COW = [{p: [['c', 'k'], ['ow', 'a ʊ']]}, 'cow'];
const TOGETHER = {de: [{p: [['B', 'b'], ['u', 'uː'], ['ch', 'x']]}, 'Buch'], fr: [{p: [['ch', 'ʃ'], ['a', 'a'], ['t', '']]}, 'chat']}; // German and French have only the bracket to choose
// The small picture beside "Vowel marks": the marks in use now, as chosen. short, long, learned by heart, belonging together.
const SMALL = {en: [['a', 'æ'], ['a', 'e ɪ'], ['ai', 'ɛ'], ['ow', 'a ʊ']], de: [['a', 'aː'], ['a', 'a'], ['ch', 'x']], fr: [['e', 'ə'], ['ch', 'ʃ'], ['ou', 'u']]};
function applyMarks() {
  const tag = lang?.tag || 'en', small = window.vowelMarks?.knows(tag) && SMALL[tag.split('-')[0]]; document.querySelector('[aria-controls=vowSet]').hidden = !small; if (!small) $('vowSet').hidden = true;
  $('vowPic').replaceChildren(...small ? small.map(piece => { const e = el('span'); drawMarked(e, {p: [piece]}, piece[0], undefined, undefined, tag); return e; }) : ['ă ē ĭ ō']);
  const own = TOGETHER[lang?.tag.split('-')[0]];
  const draw = (set, word, choice) => $(set).querySelectorAll('.tile').forEach(t => { const e = t.querySelector('.pic'); e.replaceChildren(); const [scheme, settings = {}] = choice(t.querySelector('input').value); drawMarked(e, ...word, scheme, settings, word === own ? lang.tag : 'en'); });
  draw('marksSet', SAID, scheme => [scheme]); draw('heartSet', SAID, heart => ['simple', {heart}]); draw('patternSet', own || COW, line => ['simple', {line}]);
  $('marksSet').hidden = !!own; $('heartSet').hidden = !!own || picked('marks') === 'full'; $('patternSet').hidden = !own && picked('marks') === 'full'; // the full set has neither
}
for (const [name, first] of [['marks', 'simple'], ['heart', 'below'], ['pattern', 'below']]) radios(name, first, () => { applyMarks(); if (list.length) show(); lesson?.redraw(); });
applyMarks();
// Silent letters (English): faded, or with a line through them.
const applyQuiet = () => document.body.classList.toggle('slash', picked('quiet') === 'slash'); radios('quiet', '', () => { applyQuiet(); if (!$('quietOn').checked) $('quietOn').click(); }); applyQuiet();
radios('letters', '', () => { picked('letters') ? document.documentElement.dataset.letters = 'device' : delete document.documentElement.dataset.letters; refit(); });
document.fonts?.addEventListener('loadingdone', refit);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => drawMouth());
// Which colors the places in the mouth wear. theme.js sets it before the page is drawn.
const applyColors = () => { const d = document.documentElement.dataset, p = picked('palette'); p === 'bright' ? delete d.palette : d.palette = p; drawMouth(); };
radios('palette', 'bright', applyColors); applyColors();
// Choosing colors also turns them on, as with the syllables.
document.querySelectorAll('[name=palette]').forEach(r => { r.onclick = () => { if (!$('col').checked) $('col').click(); }; });
// The mouth looks to the left, and to the right in a language read from right to left, unless the reader chose. Each color stays at its place in the mouth.
function applyFacing() {
  const way = store.get('facing') ?? (pack?.dir === 'rtl' ? 'right' : 'left'); document.documentElement.dataset.facing = way;
  document.querySelectorAll('[name=facing]').forEach(r => { r.checked = r.value === way; r.onchange = () => { store.set('facing', r.value); applyFacing(); }; });
}
applyFacing();

// The mouth is optional: its files are fetched only when it is shown.
let mouthAsked = false;
async function mouth(always) {
  if (mouthAsked || !always && !mouthOn()) return drawMouth(); mouthAsked = true;
  try {
    const [shapes] = await Promise.all([fetch('mouth-shapes.json').then(r => { if (!r.ok) throw Error(); return r.json(); }), window.vtlMouth || new Promise((ok, no) => { const s = el('script'); s.src = 'mouth.js'; s.onload = ok; s.onerror = no; document.head.append(s); })]);
    vtlMouth.load(shapes); drawMouth();
  } catch { mouthAsked = false; if (ui) note(line('mouth_failed')); }
}
/* The 3D mouth brings about 600 KB, so its files are fetched only when it is chosen. Until then, and without 3D, the line drawing shows. */
let threeAsked = false;
function three(on) {
  if (window.mouth3d) return mouth3d.choose(on); if (!on || threeAsked) return; threeAsked = true;
  const s = el('script'); s.src = 'mouth3d.js'; s.onload = () => drawMouth(); s.onerror = () => { threeAsked = false; }; document.head.append(s);
}
/* Skin tone: a round swatch at the corner of the picture, for every mouth with skin. A tap opens the slider; one choice for all of them, kept on the device. */
let skinBox = null;
function skin(on) {
  const v = store.get('skin', null), put = x => { vtlMouth.tone(x); window.mouth3d?.tone(x ?? .4); if (skinBox) skinBox.querySelector('i').style.background = vtlMouth.swatch(x); };
  if (!skinBox && on) {
    skinBox = el('div'); skinBox.id = 'skin'; const b = el('button'), s = el('input'), i = el('i'); b.type = 'button'; b.append(i); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'skinTone'); s.type = 'range'; s.id = 'skinTone'; s.min = 0; s.max = 100; s.value = (v ?? .4) * 100; s.hidden = true; skinBox.append(s, b);
    const open = o => { s.hidden = !o; b.setAttribute('aria-expanded', o); if (o) s.focus({preventScroll: true}); };
    b.onclick = () => open(s.hidden); s.oninput = () => { store.set('skin', s.value / 100); put(s.value / 100); }; skinBox.onkeydown = e => { if (e.key === 'Escape' && !s.hidden) { e.stopPropagation(); open(false); b.focus(); } };
    document.addEventListener('pointerdown', e => { if (!s.hidden && !skinBox.contains(e.target)) open(false); }); $('mouth').append(skinBox);
  }
  if (skinBox) { skinBox.hidden = !on; for (const e of skinBox.querySelectorAll('button,input')) e.setAttribute('aria-label', words('skin_tone')); } put(v);
}
function drawMouth() {
  if (!window.vtlMouth) return; const c = $('mouthView'), real = picked('drawing') === 'real', style = real ? 'line' : picked('drawing'), views = mouthOn() ? [{canvas: c, style, dark: dark()}] : [];
  if (views.length) { c.parentElement.style.setProperty('--shape', vtlMouth.ratio(style)); vtlMouth.edge(c.nextElementSibling, style); }
  $('realNote').hidden = !real; three(real && mouthOn()); skin(mouthOn() && picked('drawing') !== 'line');
  // The small pictures in the menu are drawn once, by the same code as the real mouth. They stay still.
  if ($('menu').open) vtlMouth.show([...views, ...[...document.querySelectorAll('canvas[data-style]')].map(canvas => ({canvas, style: canvas.dataset.style, dark: dark()}))]);
  vtlMouth.show(views);
}

const hear = () => { if (playing) stop(); unlock(); if (list.length) say(at); };
$('word').onclick = e => { const b = e.target.closest('.b[role=button]'); b ? sayLetters(b) : hear(); };
$('ask').onclick = explain; $('hear').onclick = hear;
// The "?" at the top right: three short lessons without words (help.js).
$('help').onclick = async () => { if (playing) stop(); hush(); show(); try { (await part('./help.js')).open({say: b => sayLetters(b), hear: () => { unlock(); return list.length ? say(at) : null; }, hush, label}); } catch { note(line('load_failed')); } }; $('before').onclick = () => { if (at) go(at - 1); }; $('after').onclick = () => { if (at < list.length - 1) go(at + 1); };
// The part of the menu that saves a language is loaded when the menu is first opened.
let offlineAsked = null;
// Resolves when both boxes are drawn, also when they were asked for before.
function offline() { return !ui || !pack ? undefined : offlineAsked ||= fillOffline(); }
async function fillOffline() {
  if (!window.caches || !navigator.serviceWorker) return $('saveBox').replaceChildren(line(window.isSecureContext ? 'off_none' : 'off_http'));
  try { if (!window.readerOffline) await new Promise((ok, no) => { const s = el('script'); s.src = 'offline.js'; s.onload = ok; s.onerror = no; document.head.append(s); }); }
  catch { offlineAsked = null; return $('saveBox').replaceChildren(line('load_failed')); }
  const parts = {lang, line, words, el, store, own: () => !!sample?.own, async changed() {
    bundle = await savedBundle(lang.tag); cache.clear(); try { pack = await json(here('pack.json')); } catch { /* the one in use still works */ } canSay(); store.set('voice-too-slow', false); slowTurns = 0; await openSpeaker();
    // The reader's own text stays as it is, also while it is read aloud. Words that are new on this device join in.
    const s = sample; if (s?.own) try { const got = await lookUp(allKeys(list), {}); if (s === sample) Object.assign(entries, got); } catch { /* what is known still works */ }
    if (playing || s !== sample) return; if (s?.own) { remake(); if (live()) readyFirst(s); } speedShown(); show();
  }};
  $('voiceSet').hidden = !lang.voice; if (store.get('saving-' + lang.tag)) unfold('saveUnder'); if (store.get('saving-voice-' + lang.tag)) unfold('voiceUnder'); // a stopped download shows itself
  await Promise.all([readerOffline({...parts, box: $('saveBox')}), lang.voice && readerOffline({...parts, voice: lang.voice, box: $('voiceBox')})]);
}
$('thrifty').checked = store.get('thrifty', false); $('thrifty').onchange = () => { store.set('thrifty', $('thrifty').checked); canSay(); if (playing) stop(); hush(); if (list.length) { speedShown(); show(); } };
$('menuBtn').onclick = () => { { const none = !lang || !window.vowelMarks?.knows(lang.tag); $('quietRow').hidden = none; if (none) unfold('quiet', false); } $('menu').showModal(); offline(); mouth(true); lessonGroup(); }; $('menu').addEventListener('close', () => { openLanguages(false); tell(false); });
$('tell').onclick = () => tell(!telling);

// ---- About: a page of its own over the menu, so the text and the place in it stay. The browser's Back closes it. ----
$('aboutBtn').onclick = () => { $('about').showModal(); $('about').scrollTop = 0; history.pushState({about: true}, '', location.href); };
$('aboutClose').onclick = () => $('about').close();
$('about').addEventListener('close', () => { if (history.state?.about) history.back(); });
addEventListener('popstate', () => { if ($('about').open && !history.state?.about) $('about').close(); });
// The credits are the page licenses.html, shown here. Without a connection the link to it stays, and saved copies hold it too.
let sourced = false;
async function sources() {
  if (sourced) return; sourced = true;
  try {
    const r = await fetch('licenses.html'); if (!r.ok) throw Error(); const doc = new DOMParser().parseFromString(await r.text(), 'text/html').querySelector('main'); if (!doc) throw Error();
    doc.querySelector('h1')?.remove(); doc.querySelector('a[href="index.html"]')?.closest('p').remove(); doc.lang = 'en';
    doc.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; }); $('sources').replaceChildren(...doc.childNodes); $('sources').lang = 'en';
  } catch { sourced = false; }
}
async function versions() {
  try { const v = (await json(`packs/${lang.tag}/files.json`)).versions; $('versions').replaceChildren(line('ver_language', {words: v.words || '?', sounds: v.sounds || '?', page: v.page || '?'})); } catch { $('versions').replaceChildren(); }
}
// The arrows in the menu: each opens the choices that belong to its line, and changes nothing.
document.querySelectorAll('.more[aria-controls]').forEach(b => { b.onclick = () => unfold(b.getAttribute('aria-controls'), $(b.getAttribute('aria-controls')).hidden); });
// On a large screen a small flag opens the languages, too.
$('flagBtn').onclick = () => { $('menuBtn').onclick(); openLanguages(true); $('language').querySelector('[aria-current]')?.focus(); }; $('close').onclick = closeMenu;
$('menu').onclick = e => { if (e.target === $('menu') && e.clientX > $('menu').getBoundingClientRect().right) closeMenu(); }; // a tap beside it
const forward = () => { if (at < list.length - 1) go(at + 1); else if (lesson?.more()) lesson.next(); };
$('prev').onclick = () => { if (at) go(at - 1); }; $('next').onclick = () => forward(); $('play').onclick = playAll;
/* A finger moves the words sideways: a short swipe one word, a long or very fast one several, five at the most. The words pass
   under the finger, and nothing is said, not even at the end: the reader may want to go on, or a word back. The ear or a tap says it. */
{
  const box = $('words'), calm = matchMedia('(prefers-reduced-motion:reduce)'); let swipe = null, swiped = 0;
  const words = d => { const far = Math.abs(d); return far < 28 ? 0 : Math.min(5, 1 + Math.max(0, Math.floor((far - 70) / 60))); };
  const to = (from, n) => Math.max(0, Math.min(list.length - 1, from + n));
  const place = x => { box.style.transform = x && !calm.matches ? `translateX(${x}px)` : ''; };
  const look = i => { if (i !== at) { at = i; show(); } };
  const end = () => { const s = swipe; swipe = null; place(0); return s; };
  box.addEventListener('pointerdown', e => {
    if (swipe) { const s = end(); if (s.on && list === s.list) look(s.from); return; } // a second finger: a pinch
    // From the very edge a phone goes back a page, so that is left alone.
    if (e.pointerType === 'mouse' || !e.isPrimary || !list.length || e.clientX < 24 || e.clientX > innerWidth - 24) return;
    swipe = {id: e.pointerId, x: e.clientX, y: e.clientY, from: at, list, on: false, trail: [[e.timeStamp, e.clientX]]};
  });
  box.addEventListener('pointermove', e => {
    const s = swipe; if (!s || e.pointerId !== s.id) return; if (list !== s.list) return void end();
    const x = e.clientX - s.x, y = e.clientY - s.y;
    s.trail.push([e.timeStamp, e.clientX]); while (s.trail.length > 2 && e.timeStamp - s.trail[0][0] > 100) s.trail.shift();
    if (!s.on) { // a shaky tap stays a tap, and up and down scrolls the page
      if (Math.abs(y) > 14 && Math.abs(y) > Math.abs(x) / 1.5) return void end();
      if (Math.abs(x) < 16 || Math.abs(x) < 1.5 * Math.abs(y)) return;
      s.on = true; s.from = at; if (playing) stop(); hush(); try { box.setPointerCapture(s.id); } catch { /* the finger is gone */ }
      return;
    }
    const n = words(x), want = to(s.from, x < 0 ? n : -n), moved = Math.abs(want - s.from); look(want);
    // Between two words the row follows the finger a little.
    const rest = Math.abs(x) - (moved > 1 ? 100 + 60 * (moved - 1) : moved * 79); place(Math.sign(x) * Math.max(-30, Math.min(30, rest * .5)));
  });
  box.addEventListener('pointerup', async e => {
    if (!swipe || e.pointerId !== swipe.id) return; const s = end(); if (!s.on || list !== s.list) return; swiped = performance.now();
    const x = e.clientX - s.x, [t0, x0] = s.trail[0], pace = (e.clientX - x0) / Math.max(16, e.timeStamp - t0), way = x < 0 ? 1 : -1;
    let n = words(x); if (n && Math.sign(pace) === Math.sign(x)) n = Math.min(5, n + (Math.abs(pace) > 2.4 ? 3 : Math.abs(pace) > 1.4 ? 2 : 0));
    const goal = to(s.from, way * n); if (goal === s.from) return look(s.from);
    const me = turn; // after a fast swipe the words run on to the last one
    while (at !== goal && !calm.matches) { look(at + Math.sign(goal - at)); if (at !== goal) await wait(80); if (me !== turn || swipe || list !== s.list) return; }
    look(goal);
  });
  box.addEventListener('pointercancel', e => { if (!swipe || e.pointerId !== swipe.id) return; const s = end(); if (s.on && list === s.list) look(s.from); });
  // The end of a swipe is not a tap on a letter.
  box.addEventListener('click', e => { if (performance.now() - swiped < 400 && e.detail) { e.stopPropagation(); e.preventDefault(); } }, true);
}
$('passage').onchange = () => openPassage($('passage').value);
// Every language has its own address, such as /de-de/, so a link opens in the right one.
const flag = l => { const f = el('img'); f.src = `flag-${l.flag}.svg`; f.alt = ''; f.width = 42; f.height = 28; return f; };
const goTo = l => { location.href = new URL(`${l.folder}/`, document.baseURI); };
// Languages of one group, such as Spanish of Latin America and of Spain, are one line here and a switch under it.
const regionsOf = l => l?.group ? languages.filter(x => x.group === l.group) : [];
const shortName = l => regionsOf(l).length > 1 ? l.name.replace(` (${l.region})`, '') : l.name;
languages.forEach(l => {
  if (l.group && regionsOf(l)[0] !== l) return;
  const row = el('div', 'it'), b = el('button', 'one'), name = el('span', '', shortName(l)); name.lang = l.tag; b.type = 'button'; b.dataset.tag = l.tag; if (l.flag) b.append(flag(l)); b.append(name);
  if (l.draft) { const d = el('small', 'draft', 'Beta'); d.lang = 'en'; b.append(d); }
  b.onclick = () => goTo(l.group ? regionsOf(l).find(x => x === lang) || regionsOf(l).find(x => x.tag === store.get('region-' + l.group, '')) || l : l);
  row.append(b); if (l.said) row.dataset.name = l.tag; $('language').append(row);
});
const openLanguages = on => { $('language').hidden = !on; $('langBtn').setAttribute('aria-expanded', on); };
$('langBtn').onclick = () => openLanguages($('language').hidden);
const regionNote = el('p'); regionNote.id = 'regionNote'; regionNote.hidden = true; $('langBtn').after(regionNote);
const regions = el('div'); regions.id = 'regions'; regions.hidden = true; regions.setAttribute('role', 'group'); $('langBtn').after(regions);
// Without loading the page again: the lesson and its open part, the passage or the reader's own text stay.
async function switchRegion(l) {
  if (l === lang) return;
  const before = lang, was = lesson && new URL(location.href).searchParams.get('lesson'), tabs = () => [...document.querySelectorAll('#lessonSteps button')], n = tabs().findIndex(b => b.hasAttribute('aria-current'));
  const own = sample?.own ? $('ownText').value : '', passage = !was && !own && sample?.id;
  await openLanguage(l); if (lang !== l || pack?.tag !== l.tag) return; // it could not load: the page has said so and kept the other one
  store.set('region-' + l.group, l.tag); document.documentElement.dataset.language = l.tag; document.title = document.title.replace(before.name, l.name);
  const u = new URL(`${l.folder}/`, document.baseURI); u.search = location.search; history.replaceState(null, '', u);
  // A second story ("step-7-more") that only one region has: its first lesson opens in the other.
  const near = was && !lesson && was.replace(/-more$/, ''); if (near && pack.lessons?.some(x => x.id === near)) return void await openLesson(near);
  if (was) { if (n > 0) tabs()[n]?.click(); } else if (own.trim()) await openText(own); else if (passage && pack.passages.some(p => p.id === passage) && sample?.id !== passage) await openPassage(passage);
}
function showRegions() {
  regionNote.textContent = lang.note || ''; regionNote.lang = lang.noteLang || lang.tag; regionNote.hidden = !lang.note;
  const all = regionsOf(lang); regions.hidden = all.length < 2; if (regions.hidden) return;
  if (regions.dataset.group !== lang.group) { regions.dataset.group = lang.group; regions.replaceChildren(...all.map(l => { const b = el('button', '', l.region); b.type = 'button'; b.lang = l.tag; b.dataset.tag = l.tag; b.onclick = () => switchRegion(l); return b; })); }
  regions.setAttribute('aria-label', shortName(lang)); for (const b of regions.children) b.setAttribute('aria-pressed', b.dataset.tag === lang.tag);
}
// A language in early development says so at the top, in the language itself. A tap shows the whole message with the English below it, and says it.
const topNote = $('preview'), betaText = el('div'); betaText.id = 'beta'; betaText.hidden = true; topNote.after(betaText);
const openBeta = on => { betaText.hidden = !on; topNote.querySelector('button')?.setAttribute('aria-expanded', on); };
function showBeta() {
  openBeta(false); const b = lang.beta; topNote.classList.toggle('beta', !!b); if (!b) return;
  const go = el('button', '', b.label), said = el('p', '', b.text), plain = el('p', 'english', b.english); go.type = 'button'; go.lang = said.lang = lang.tag; plain.lang = 'en'; go.title = b.short; go.setAttribute('aria-controls', 'beta');
  go.onclick = () => {
    if (!betaText.hidden) { openBeta(false); hush(); return; }
    if (playing) stop(); hush(); unlock(); openBeta(true); const me = turn;
    audioFile(here('audio/beta.bin')).then(c => { if (me === turn && c.beta) play({...c.beta, times: []}); }).catch(() => {});
  };
  topNote.removeAttribute('data-ui'); topNote.replaceChildren(go); betaText.replaceChildren(said, plain); openBeta(false);
}
document.addEventListener('click', e => { if (!betaText.hidden && !e.target.closest('#preview,#beta')) openBeta(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !betaText.hidden) { openBeta(false); hush(); topNote.querySelector('button')?.focus(); } });
function showLanguage() {
  showRegions(); showBeta();
  $('flagBtn').replaceChildren(...lang.flag ? [flag(lang)] : []); $('langName').textContent = shortName(lang); $('langName').lang = lang.tag; $('langFlag').replaceChildren(...lang.flag ? [flag(lang)] : []);
  $('language').querySelectorAll('.one').forEach(b => b.dataset.tag === (regionsOf(lang)[0] || lang).tag ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
}
$('ownBtn').onclick = () => toggleOwn($('own').hidden);
$('ownText').oninput = ownLength; $('erase').onclick = erase;
$('ownAsk').onclick = () => { const on = $('ownMore').hidden; $('ownMore').hidden = !on; $('ownAsk').setAttribute('aria-expanded', on); };
$('own').onsubmit = e => { e.preventDefault(); if (pack) openText($('ownText').value); };
// As in the desktop app: space plays the word, left and right step, up and down change the speed.
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || !list.length || $('menu').open) return;
  if (e.target.closest?.('input,textarea,select,[contenteditable]') || e.isComposing) return; // typing: every key belongs to the box
  if (e.key === ' ' || e.key === 'Enter') {
    if (e.target.closest('button')) return; const on = e.target.closest('#word [role=button],#word[role=button]');
    if (on) { e.preventDefault(); if (!e.repeat) on.click(); } else if (e.key === ' ') { e.preventDefault(); if (!e.repeat) hear(); }
    return;
  }
  const faster = {ArrowUp: 1, ArrowDown: -1}[e.key], step = {ArrowRight: 1, ArrowLeft: -1}[e.key];
  if (faster && document.documentElement.scrollHeight <= innerHeight + 1) { e.preventDefault(); pace(faster); note(el('span', '', $('speedOut').textContent)); }
  if (step) { e.preventDefault(); const way = pack.dir === 'rtl' ? -step : step; if (way > 0 && at === list.length - 1 && lesson?.more()) lesson.next(); else go(at + way); }
});
// A phone's keyboard lies over the page: fit the screen above it, so the buttons stay in reach.
const seen = window.visualViewport;
seen?.addEventListener('resize', () => {
  const typing = seen.scale < 1.05 && innerHeight - seen.height > 80;
  typing ? document.documentElement.style.setProperty('--view', `${seen.height}px`) : document.documentElement.style.removeProperty('--view');
  if (typing) scrollTo(0, 0);
});
new ResizeObserver(refit).observe($('reader'));
new ResizeObserver(() => window.vtlMouth?.repaint()).observe($('mouthView'));
if ('speechSynthesis' in window) speechSynthesis.addEventListener?.('voiceschanged', () => { if (pack && !playing) show(); });

applyTheme();
const asked = document.documentElement.dataset.language || new URL(location.href).searchParams.get('lang'); // the address names the language
const wish = [asked, store.get('language', null), ...(navigator.languages || [])];
openLanguage(wish.map(match).find(Boolean) || languages[0]).then(() => {
  try { if (sessionStorage.getItem('reader-renewed') && ui) { sessionStorage.removeItem('reader-renewed'); note(line('off_current')); } } catch { /* private window */ } mouth();
  shiner(); // small, and here before the first sound, so that nothing is loaded while somebody reads
});
}
