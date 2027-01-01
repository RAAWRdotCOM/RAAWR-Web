// Reads a Phonetisaurus (OpenFst vector) model and finds the most likely pronunciation of a word.
export function load(buf) {
  const v = new DataView(buf), u = new Uint8Array(buf), dec = new TextDecoder(); let p = 0;
  const i32 = () => (p += 4, v.getInt32(p - 4, true)), i64 = () => (p += 8, Number(v.getBigInt64(p - 8, true))), str = () => { const n = i32(); p += n; return dec.decode(u.subarray(p - n, p)); };
  if (i32() !== 2125659606) throw Error('not an FST'); const type = str(), arc = str(); i32(); const flags = i32(); i64(); const start = i64(), states = i64(); i64();
  const table = () => { if (i32() !== 2125658996) throw Error('symbols'); str(); i64(); const n = i64(), a = []; for (let k = 0; k < n; k++) { const s = str(); a[i64()] = s; } return a; };
  const inp = flags & 1 ? table() : [], out = flags & 2 ? table() : [];
  const at = new Uint32Array(states + 1), fin = new Float32Array(states); for (let s = 0; s < states; s++) { fin[s] = v.getFloat32(p, true); p += 4; const n = i64(); at[s] = p; p += n * 16; } at[states] = p + 12;
  const ids = new Map(inp.map((s, i) => [s, i])); const longest = Math.max(...inp.filter(Boolean).map(s => s.split('|').length));
  return {v, type, arc, start, states, fin, at, inp, out, ids, longest};
}
export function say(m, word) {
  const L = [...word], best = L.map(() => new Map()); best.push(new Map()); best[0].set(m.start, {c: 0});
  for (let i = 0; i <= L.length; i++) {
    const here = best[i], queue = [...here.keys()], want = new Map();
    for (let n = 1; n <= m.longest && i + n <= L.length; n++) { const id = m.ids.get(L.slice(i, i + n).join('|')); if (id !== undefined) want.set(id, n); }
    while (queue.length) { const s = queue.pop(), from = here.get(s), end = m.at[s + 1] - 12; if (from.done === from.c) continue; from.done = from.c;
      for (let q = m.at[s]; q < end; q += 16) { const il = m.v.getInt32(q, true), n = il === 0 ? 0 : want.get(il); if (n === undefined) continue;
        const c = from.c + m.v.getFloat32(q + 8, true), t = m.v.getInt32(q + 12, true), ol = m.v.getInt32(q + 4, true), old = best[i + n].get(t);
        if (!old || c < old.c - 1e-6) { best[i + n].set(t, {c, from, il, ol}); if (n === 0) queue.push(t); } } }
  }
  let win = null; for (const [s, x] of best[L.length]) { const c = x.c + m.fin[s]; if (Number.isFinite(c) && (!win || c < win.c)) win = {c, x}; } if (!win) return null;
  const pieces = []; for (let x = win.x; x.from; x = x.from) if (x.il) pieces.unshift([m.inp[x.il].split('|').join(''), m.out[x.ol].split('|').filter(s => s !== '_').join(' ')]);
  return {score: win.c, sounds: pieces.map(q => q[1]).filter(Boolean).join(' '), pieces};
}
