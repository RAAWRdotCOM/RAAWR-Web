// Which "read" is meant? Picks the pronunciation of a word from the words around it.
// A very small network trained by this project; how it was made is in training/README.md. Runs offline, needs nothing else.
const TOKEN = /[A-Za-z0-9À-ÿ]+(?:['’][A-Za-z]+)*|[.,;:!?"“”()—-]/g, SIDE = 20, REACH = 260, START = '.!?":';
const ready = new WeakMap();
// Every weight is stored as one printable character. Each row has its own scale.
function open(data) {
  const t = {};
  for (const [name, [rows, cols, scale, text]] of Object.entries(data.net)) {
    const a = new Float32Array(rows * cols);
    for (let i = 0; i < a.length; i++) { let c = text.charCodeAt(i); if (c > 92) c--; if (c > 34) c--; a[i] = (c - 63) * scale[(i / cols) | 0]; }
    t[name] = a;
  }
  const ids = new Map(data.vocabulary.split(' ').map((w, i) => [w, i + 1]));
  return {...t, ids, size: data.size, words: data.words, spare: ids.size + 1};
}
function bucket(word) { let h = 0; for (const c of word.slice(-3)) h = (h * 31 + c.charCodeAt(0)) % 509; return h; }
function tokens(text) { return [...text.matchAll(TOKEN)].map(m => ({t: m[0].replaceAll('’', "'").replace(/[“”]/, '"'), at: m.index})); }
// A heading or label has no full stop, so its line break ends it. A blank line always does. A break inside running text does not.
function lines(text) {
  return text.replace(/\n/g, (c, at) => {
    const before = text.slice(0, at).trimEnd(), after = text.slice(at + 1), line = before.slice(before.lastIndexOf('\n') + 1);
    if (/^\s*[-–—*•·▪◦‣]\s/.test(after) && before && !/[.!?]["'”’)]*$/.test(before)) return '.'; // the next line of a list
    if (!before || /[.!?,;:—-]["'”’)]*$/.test(before)) return c;
    return /^[^\S\n]*\n/.test(after) || line.length < 40 && /^\s*["'“‘(]*[\p{Lu}\p{N}]/u.test(after) ? '.' : c;
  });
}
// How many other words the word's own sentence or label has, and whether a mark closes it.
function company(text, at, word) {
  const t = lines(text.slice(Math.max(0, at - REACH), at + REACH)), i = at - Math.max(0, at - REACH), left = t.slice(0, i).split(/[.!?]/).at(-1), rest = t.slice(i + word.length), end = rest.search(/[.!?]/);
  const count = x => (x.match(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu) || []).length;
  return {others: count(left) + count(end < 0 ? rest : rest.slice(0, end)), closed: end >= 0 && text[at + word.length + end] !== '\n'};
}
const capital = c => c !== c.toLowerCase() && c === c.toUpperCase();
// The chance of each pronunciation, in the order of the word's list, or null when this word is not one of them.
export function chances(data, word, text, at) {
  if (!Object.hasOwn(data.words, word)) return null; const entry = data.words[word];
  let n = ready.get(data); if (!n) ready.set(data, n = open(data));
  let from = Math.max(0, at - REACH); if (from) { const s = text.indexOf(' ', from); if (s > 0 && s < at) from = s + 1; }
  const list = tokens(lines(text.slice(from, at + REACH))), k = list.findIndex(x => x.at <= at - from && at - from < x.at + x.t.length); if (k < 0) return null;
  const [d, h, m, heads] = n.size, T = 2 * SIDE + 1, x = new Float32Array(T * d), used = new Uint8Array(T); used[SIDE] = 1;
  const upper = i => capital(list[i].t[0]) && i > 0 && !START.includes(list[i - 1].t);
  for (let p = 0; p < T; p++) {
    const i = k - SIDE + p;
    if (p === SIDE) { for (let j = 0; j < d; j++) x[p * d + j] = n.t[j]; continue; }
    if (i < 0 || i >= list.length) continue;
    let w = list[i].t.toLowerCase(); if (/^\d/.test(w)) w = '0';
    const e = (n.ids.get(w) ?? n.spare + bucket(w)) * d, c = upper(i); used[p] = 1;
    for (let j = 0; j < d; j++) x[p * d + j] = n.e[e + j] + (c ? n.c[j] : 0);
  }
  const y = new Float32Array(T * h);
  for (let p = 0; p < T; p++) if (used[p]) for (let u = 0; u < h; u++) {
    let s = n.vb[u]; for (let o = 0; o < 3; o++) { const q = p + o - 1; if (q >= 0 && q < T && used[q]) for (let j = 0; j < d; j++) s += x[q * d + j] * n.v[(u * d + j) * 3 + o]; }
    y[p * h + u] = s > 0 ? s : 0;
  }
  const z = new Float32Array((heads + 2) * h + 6 * d + 2);
  for (let a = 0; a < heads + 2; a++) {
    const q = a < heads ? n.q : n.w, row = a < heads ? a * h : (2 * entry.n + a - heads) * h, s = new Float32Array(T); let top = -1e9, sum = 0;
    for (let p = 0; p < T; p++) if (used[p]) { let v = n.pos[a * T + p]; for (let u = 0; u < h; u++) v += y[p * h + u] * q[row + u]; s[p] = v; if (v > top) top = v; }
    for (let p = 0; p < T; p++) if (used[p]) sum += s[p] = Math.exp(s[p] - top);
    for (let p = 0; p < T; p++) if (used[p]) for (let u = 0; u < h; u++) z[a * h + u] += s[p] / sum * y[p * h + u];
  }
  let o = (heads + 2) * h; for (const p of [-3, -2, -1, 1, 2, 3]) for (let j = 0; j < d; j++) z[o++] = x[(SIDE + p) * d + j];
  const big = capital(text[at]); if (big) z[o + (k === 0 || START.includes(list[k - 1].t) ? 1 : 0)] = 1;
  const r = new Float32Array(m); for (let u = 0; u < m; u++) { let s = n.db[u]; for (let j = 0; j < z.length; j++) s += z[j] * n.d[u * z.length + j]; r[u] = Math.tanh(s); }
  const out = Array.from({length: entry.of}, (_, i) => { let s = n.ob[entry.at + i]; for (let u = 0; u < m; u++) s += r[u] * n.o[(entry.at + i) * m + u]; return s; });
  const best = Math.max(...out), e = out.map(v => Math.exp(v - best)), all = e.reduce((a, b) => a + b); return e.map(v => v / all);
}
// A scrap such as "Close" or "Record now" gives little to go on, so it takes more to be sure.
function needed(data, word, text, at) {
  const {others, closed} = company(text, at, word); return !others ? data.bare : others < 5 && !closed ? data.scrap : data.sure;
}
// The number of the pronunciation, or null when this word is not one of them. The same call as before.
export function meaning(data, word, text, at, count) { return choose(data, word, text, at, count)?.pick ?? null; }
// The same, with how sure it is. "sure: false" means: keep the pick, but offer the other pronunciation as well.
export function choose(data, word, text, at, count) {
  const p = chances(data, word, text, at); if (!p || count !== undefined && count !== p.length) return null;
  const pick = p.indexOf(Math.max(...p)); return {pick, chance: p[pick], sure: p[pick] >= needed(data, word, text, at), chances: p};
}
