// Turns the reader's own text into speech on this device. It reads only files the reader saved,
// and sends nothing anywhere.
import * as ort from './engine.js';
import {load} from './letters.js';
import {Speller} from './spell.js';

let about, speller, session, queue = Promise.resolve(), wanted = 0, text = 0;
const MARKS = 'ˈˌ^$_', STOPS = ' .,?!;:';

async function init({cache, tag}) {
  const box = await caches.open(cache), root = new URL('../', import.meta.url);
  const bytes = async path => { const r = await box.match(new URL(path, root)); if (!r) throw Error('not saved: ' + path); return r; };
  // Large files are stored in parts of 1 MB, so that a stopped download loses little.
  const whole = async path => { const n = about.cut?.[path]; return n ? new Blob(await Promise.all(Array.from({length: n}, async (_, i) => (await bytes(`${path}.${String(i).padStart(2, '0')}`)).blob()))).stream() : (await bytes(path)).body; };
  const open = async path => new Response((await whole(path)).pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  about = await (await bytes(`voice/${tag}/voice.json`)).json();
  speller = new Speller(tag.split('-')[0], about.words, load(await open(`voice/${tag}/letters.bin`)));
  about.allowed = new Set(Object.keys(about.ids));
  about.start = async () => {
    const [engine, ...parts] = await Promise.all([open('voice/engine.bin'), ...about.parts.map(p => open(`voice/${tag}/${p}`))]);
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) : 1; ort.env.wasm.wasmBinary = engine;
    session = await ort.InferenceSession.create(new Uint8Array(await new Blob(parts).arrayBuffer()), {executionProviders: ['wasm']});
  };
}

async function speak(symbols) {
  if (!session) await about.start();
  const ids = [about.ids['^'], about.ids._]; for (const s of symbols) ids.push(about.ids[s], about.ids._); ids.push(about.ids.$);
  const n = ids.length, o = await session.run({
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]), input_lengths: new ort.Tensor('int64', BigInt64Array.of(BigInt(n)), [1]),
    scales: new ort.Tensor('float32', Float32Array.from(about.scales), [3])});
  const [sound, frames] = session.outputNames.map(k => o[k].data), times = []; let at = (frames[0] + frames[1]) * about.hop;
  symbols.forEach((s, i) => { const long = (frames[2 + 2 * i] + frames[3 + 2 * i]) * about.hop; times.push([s, at, at + long]); at += long; }); // in samples
  return {sound, times};
}

const silent = t => MARKS.includes(t[0]) || STOPS.includes(t[0]);
function smooth(sound, wide, power) { const out = new Float32Array(sound.length); let sum = 0; for (let i = 0; i < sound.length + (wide >> 1); i++) { if (i < sound.length) sum += power ? sound[i] ** 2 : Math.abs(sound[i]); if (i >= wide) sum -= power ? sound[i - wide] ** 2 : Math.abs(sound[i - wide]); if (i >= wide >> 1) out[i - (wide >> 1)] = Math.max(0, sum) / wide; } return out; }
const percentile = (a, p) => { const step = Math.max(1, a.length >> 13), b = []; for (let i = 0; i < a.length; i += step) b.push(a[i]); b.sort((x, y) => x - y); return b[Math.min(b.length - 1, b.length * p / 100 | 0)]; };

// The voice sometimes runs straight through a comma. Make every comma a pause of at least a fifth of a second.
function openPauses({sound, times}, rate) {
  const level = smooth(sound, rate / 100 | 0, true), limit = .0144 * percentile(level, 90), cuts = [];
  times.forEach((t, i) => {
    if (!',;:.?!'.includes(t[0]) || i === times.length - 1) return;
    const before = times.slice(0, i).findLast(x => !silent(x)), after = times.slice(i + 1).find(x => !silent(x)); if (!before || !after) return;
    const low = Math.max(0, before[2] - .06 * rate | 0), high = Math.min(sound.length, after[1] + .04 * rate | 0); let quiet = 0, best = low;
    for (let k = low; k < high; k++) { if (level[k] < limit) quiet++; if (level[k] < level[best]) best = k; }
    const missing = (',;:'.includes(t[0]) ? .2 : .4) * rate - quiet | 0; if (missing > 0) cuts.push({at: best, missing, from: Math.min(best, after[1])});
  });
  if (!cuts.length) return {sound, times};
  const out = new Float32Array(sound.length + cuts.reduce((n, c) => n + c.missing, 0)), fade = .015 * rate | 0; let from = 0, to = 0;
  for (const c of cuts) {
    for (let k = Math.max(from, c.at - fade); k < c.at; k++) sound[k] *= (c.at - k) / fade;
    for (let k = c.at; k < Math.min(sound.length, c.at + fade); k++) sound[k] *= (k - c.at) / fade;
    out.set(sound.subarray(from, c.at), to); to += c.at - from + c.missing; from = c.at;
  }
  out.set(sound.subarray(from), to);
  const moved = x => x + cuts.reduce((n, c) => n + (x >= c.from ? c.missing : 0), 0);
  return {sound: out, times: times.map(t => [t[0], moved(t[1]), Math.max(moved(t[1]), moved(t[2] - 1) + 1)])};
}

// Quiet, faded edges, and the loudness of the recordings.
function finish({sound, times}, rate) {
  const said = times.filter(t => !silent(t)), at = ms => ms * rate / 1000 | 0, first = Math.max(0, said[0][1] - at(80)), last = said.at(-1)[2];
  const level = smooth(sound, rate / 100 | 0), top = level.reduce((a, b) => Math.max(a, b), 0); let loud = level.length - 1; while (loud > 0 && level[loud] <= top * .004) loud--;
  const end = Math.min(sound.length, Math.max(last + at(30), Math.min(loud, last + at(220))) + at(40)), part = sound.slice(first, end);
  const edge = (n, k) => (1 - Math.cos(Math.PI * k / n)) / 2, a = at(20), z = at(40);
  for (let k = 0; k < a; k++) part[k] *= edge(a, k); for (let k = 0; k < z; k++) part[part.length - 1 - k] *= edge(z, k);
  let gain = .16 / Math.max(Math.sqrt(percentile(smooth(part, rate / 20 | 0, true), 90)), 1e-4); gain *= Math.min(1, .9 / Math.max(gain * part.reduce((m, x) => Math.max(m, Math.abs(x)), 0), 1e-6));
  const wav = new DataView(new ArrayBuffer(44 + 2 * (part.length + at(200)))), text = (o, s) => [...s].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, wav.byteLength - 8, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, 'data'); wav.setUint32(40, wav.byteLength - 44, true);
  for (let k = 0; k < part.length; k++) wav.setInt16(44 + 2 * (k + at(40)), Math.max(-1, Math.min(1, part[k] * gain)) * 32767, true);
  return {wav: wav.buffer, ms: x => Math.round((x - first) * 1000 / rate + 40)};
}

async function sentence({words}) {
  const {symbols, starts} = speller.sentence(words, about.allowed); if (starts.every(s => s < 0)) return null;
  const began = performance.now(), waited = !session; let made = await speak(symbols); const spent = performance.now() - began, long = made.sound.length / about.rate;
  made = openPauses(made, about.rate); const {wav, ms} = finish(made, about.rate), mouth = [];
  for (const [s, a, b] of made.times) {
    if (/\p{Mn}|ː/u.test(s)) { if (mouth.length) { if (s !== 'ː') mouth.at(-1)[0] = (mouth.at(-1)[0] + s).normalize('NFC'); mouth.at(-1)[2] = ms(b); } }
    else if (!silent([s])) mouth.push([s === 'ᵻ' ? 'ɪ' : s, ms(a), ms(b)]);
  }
  // Where each word starts. A word that cannot be said gets the time of the next one.
  const at = starts.map(k => k < 0 ? null : ms(made.times.slice(k).find(t => !silent(t))[1])); for (let i = at.length - 1; i >= 0; i--) at[i] ??= at[i + 1] ?? wav.byteLength / 2 / about.rate * 1000;
  return {wav, rate: about.rate, times: mouth, starts: at, pace: waited ? null : long / (spent / 1000)};
}

onmessage = ({data}) => {
  const {id, type} = data; if (type === 'say') data.text ? text = Math.max(text, data.text) : wanted = data.turn; // a word that is waited for, or a sentence made ready
  queue = queue.then(async () => {
    try {
      const answer = type === 'init' ? await init(data) : type === 'warm' ? await speak([...'aː.'].filter(c => c in about.ids)).then(() => true)
        : type === 'spell' ? data.words.map(w => ({p: speller.pieces(w), s: speller.symbols(w).join('')})) : (data.text ? data.text < text : data.turn < wanted) ? null : await sentence(data);
      postMessage({id, answer}, answer?.wav ? [answer.wav] : []);
    } catch (e) { postMessage({id, error: String(e?.message || e)}); }
  });
};
