/* Says a word that has no recording, with pieces of words that have one: "Rogers" from "rods" and "passengers".
   The pieces come from pieces.bin (tools/pieces.py). No browser parts here, so tests can run it in Node. */
const VOWEL = /[aeiouyæøœɐɑɒɔəɚɛɜɪʊʌʏᵻ]/, GLIDES = new Set(['eɪ', 'aɪ', 'oʊ', 'aʊ', 'ɔɪ', 'ɔø']);
const CODE = Array.from({length: 92}, (_, i) => String.fromCharCode(35 + i)).filter(c => !'\\"&<>\'@'.includes(c)).join('');

// The sounds of a spelling, and whether each is a stressed vowel. tools/pieces.py has the same rule.
export function phones(symbols) {
  const out = []; let stress = 0;
  for (let c of symbols.normalize('NFD')) {
    if (c === 'ˈ' || c === 'ˌ') stress = +(c === 'ˈ');
    else if (out.length && (c === 'ː' || /\p{Mn}/u.test(c))) out.at(-1)[0] += c;
    else if (/\p{L}/u.test(c)) {
      if (c === 'ᵻ') c = 'ɪ'; const vowel = VOWEL.test(c);
      if (vowel && out.length && GLIDES.has(out.at(-1)[0] + c)) { out.push([c, out.at(-1)[1]]); continue; }
      out.push([c, vowel ? stress : 0]); if (vowel) stress = 0;
    }
  }
  return out;
}

const short = p => p.replace(/[012]$/, ''), shorter = p => short(p).replace('ː', '').replace('ɾ', 'r');
/* rows: for each word [[symbol, stressed, start, cut, pitch, loudness], ..., [end]]. A pair is the way from the
   middle of one sound to the middle of the next; "#" is the silence around a word. */
export class Bank {
  constructor(rows) {
    this.rows = rows; this.pairs = [new Map(), new Map(), new Map()];
    rows.forEach((r, w) => { const q = ['#', ...r.slice(0, -1).map(x => x[0] + x[1]), '#'];
      for (let i = 0; i < q.length - 1; i++) [q.slice(i, i + 2), [short(q[i]), short(q[i + 1])], [shorter(q[i]), shorter(q[i + 1])]].forEach((k, level) => {
        const m = this.pairs[level], key = k.join(' '); m.has(key) ? m.get(key).push([w, i]) : m.set(key, [[w, i]]); }); });
    this.loud = rows.map(r => r.slice(0, -1).map(x => Float32Array.from(x[5], c => CODE.indexOf(c) / 4)));
  }
  find(a, b) { return this.pairs[0].get(`${a} ${b}`) || this.pairs[1].get(`${short(a)} ${short(b)}`) || this.pairs[2].get(`${shorter(a)} ${shorter(b)}`); }
  // How much a listener would notice the step from one piece to the next.
  step([v, i], [w, j]) {
    if (v === w && j === i + 1) return 0; const f = this.loud[v][i], g = this.loud[w][j - 1]; if (!f || !g) return 0;
    let sum = 0; for (let k = 0; k < f.length; k++) sum += (f[k] - g[k]) ** 2; const p = this.rows[v][i][4], q = this.rows[w][j - 1][4];
    return .6 + Math.sqrt(sum / f.length) + 4 * (p && q ? Math.abs(Math.log2(p / q)) : p || q ? .15 : 0);
  }
  // [[word, first pair, last pair + 1], ...] for the symbols of a word, or null.
  plan(symbols) {
    const said = phones(symbols); if (!said.length) return null; const q = ['#', ...said.map(x => x[0] + x[1]), '#'], layers = [];
    for (let i = 0; i < q.length - 1; i++) {
      const found = this.find(q[i], q[i + 1]); if (found) { layers.push(found); continue; }
      const off = this.find(q[i], '#'), on = this.find('#', q[i + 1]); if (!off || !on) return null; layers.push(off, on); // never heard together: a tiny stop between them
    }
    // Pieces that go on for long come first. 150 for each place are enough.
    const sets = layers.map(l => new Set(l.map(([w, i]) => w * 100 + i))), run = (n, [w, i]) => { let m = 0; for (let d = 1; sets[n + d]?.has(w * 100 + i + d); d++) m++; for (let d = 1; sets[n - d]?.has(w * 100 + i - d); d++) m++; return m; };
    const best = layers.map((l, n) => l.length > 150 ? l.map(x => [run(n, x), x]).sort((a, b) => b[0] - a[0]).slice(0, 150).map(x => x[1]) : l);
    let cost = best[0].map(() => 0); const back = [];
    for (let n = 1; n < best.length; n++) { const from = [], next = best[n].map(q => { let low = Infinity, at = 0; best[n - 1].forEach((p, k) => { const c = cost[k] + this.step(p, q); if (c < low) { low = c; at = k; } }); from.push(at); return low; }); back.push(from); cost = next; }
    let k = cost.indexOf(Math.min(...cost)); const path = [best.at(-1)[k]]; for (let n = back.length - 1; n >= 0; n--) { k = back[n][k]; path.unshift(best[n][k]); }
    const runs = []; for (const [w, i] of path) { const last = runs.at(-1); if (last && last[0] === w && last[2] === i) last[2] = i + 1; else runs.push([w, i, i + 1]); }
    return runs;
  }
  // In ms: where pair i of word w begins.
  cut(w, i) { const r = this.rows[w]; return i === 0 ? r[0][2] - 20 : i === r.length ? r.at(-1)[0] + 30 : r[i - 1][3]; }
  /* sound: gives the samples of a word. late: how many ms its decoder adds in front. */
  join(runs, sound, rate, late = 0) {
    const n9 = rate * .009 | 0, times = []; let out = new Float32Array(0);
    for (const [w, i, j] of runs) {
      const r = this.rows[w], a = this.cut(w, i), data = sound(w); let x = data.slice(Math.max(0, (a + late) * rate / 1000 | 0), Math.max(0, (this.cut(w, j) + late) * rate / 1000 | 0)), n = 0, skip = 0;
      if (out.length && i) {
        n = n9; if (out.length < n + rate / 80 || x.length < n + rate / 80) n = Math.min(out.length, x.length, rate * .003 | 0);
        else { // slide by up to one swing of the voice, so that the waves meet
          let best = -9; const t = out.subarray(out.length - n);
          for (let l = 0; l < rate * .011; l += 4) { let c = 0, e = 1e-6; for (let k = 0; k < n; k++) { c += t[k] * x[l + k]; e += x[l + k] ** 2; } c /= Math.sqrt(e); if (c > best) { best = c; skip = l; } }
        }
      }
      x = x.subarray(skip); const from = out.length - n, both = new Float32Array(from + x.length); both.set(out); for (let k = 0; k < x.length; k++) both[from + k] = k < n ? both[from + k] * (1 - k / n) + x[k] * k / n : x[k];
      const at = ms => Math.max(0, Math.round(from / rate * 1000 + ms - a - skip / rate * 1000));
      // A sound cut in its middle belongs half to each piece.
      for (let k = i; k < Math.min(j + 1, r.length); k++) { if (k === 0) continue; const p = r[k - 1], start = k === i ? at(p[3]) : at(p[2]), end = k === j ? at(p[3]) : at(k < r.length - 1 ? r[k][2] : r.at(-1)[0]), name = p[0].replace('ː', '').normalize('NFC'); if (k === i && times.length) times.at(-1)[2] = Math.max(times.at(-1)[1], end); else times.push([name, start, end]); }
      out = both;
    }
    const edge = Math.min(out.length >> 1, rate * .006 | 0); for (let k = 0; k < edge; k++) { out[k] *= k / edge; out[out.length - 1 - k] *= k / edge; }
    return {data: out, times};
  }
}
// The click of pieces.bin stands at 150 ms. Every decoder adds its own few ms in front.
export function lateness(data, rate) { let top = 0; for (let k = 1; k < data.length; k++) if (Math.abs(data[k]) > Math.abs(data[top])) top = k; return Math.max(0, Math.min(80, top / rate * 1000 - 150.5)); }
