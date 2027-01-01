/* Puts single recordings together into one clip, so a reader's own text plays as whole sentences
   without a voice on the device. A word is a list of clips: one recording, or its single sounds. */
let decoder; const kept = []; // decoded recordings, the latest 400: a long text would fill a small phone
export async function decode(clip) {
  if (!clip.sound) clip.sound = (async () => {
    decoder ??= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 24000);
    const made = await decoder.decodeAudioData(await clip.blob.arrayBuffer()); return {data: made.getChannelData(0), rate: made.sampleRate};
  })();
  if (clip.blob && !kept.includes(clip)) { kept.push(clip); if (kept.length > 400) kept.shift().sound = null; }
  return clip.sound.catch(e => { clip.sound = null; throw e; });
}
/* A sound file with these pieces of sound in it: [first sample, samples]. */
function wavOf(n, rate, pieces) {
  const wav = new DataView(new ArrayBuffer(44 + 2 * n)), text = (o, s) => [...s].forEach((c, i) => wav.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); wav.setUint32(4, wav.byteLength - 8, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); text(36, 'data'); wav.setUint32(40, 2 * n, true);
  for (const [o, data] of pieces) for (let k = 0; k < data.length && o + k < n; k++) wav.setInt16(44 + 2 * (o + k), Math.max(-1, Math.min(1, data[k])) * 32767, true);
  return new Blob([wav], {type: 'audio/wav'});
}
/* A soft single sound (th, f, s), louder by so many decibels, for whoever hears it badly. The device's volume cannot do that: an iPhone
   ignores it for one sound, and it ends at 1. Never louder than a vowel, hissing sounds stay under that, and nothing is cut off at the top. */
let fine;
export async function louder(clip, sound, more) {
  if (clip.loud?.more === more) return clip.loud;
  fine ??= new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 44100); // hiss lives high up: more than the 24,000 a second of a joined word
  const made = await fine.decodeAudioData(await clip.blob.arrayBuffer()), data = made.getChannelData(0), rate = made.sampleRate, step = rate / 100 | 0, power = []; let top = 0;
  for (let i = 0; i + 2 * step <= data.length; i += step) { let sum = 0; for (let k = i; k < i + 2 * step; k++) { sum += data[k] * data[k]; top = Math.max(top, Math.abs(data[k])); } power.push(sum / 2 / step); }
  const most = Math.max(...power), said = power.filter(x => x > most / 10), db = x => 10 * Math.log10(x), now = db(said.reduce((a, b) => a + b) / said.length);
  const gain = 10 ** (Math.max(0, Math.min(more, ('sʃzʒ'.includes(sound) ? -23 : -20) - now, -3 - 2 * db(top))) / 20), blob = wavOf(data.length, rate, [[0, data.map(x => x * gain)]]);
  if (clip.loud) URL.revokeObjectURL(clip.loud.url); return clip.loud = {url: URL.createObjectURL(blob), blob, times: clip.times, more, gain};
}
/* parts: [{clips, gap, whole}], gap in milliseconds after the word. whole: the clips are words ("twenty" "two"), not sounds. between: the pause between the single sounds of a word. */
export async function join(parts, between = 10, most = Infinity) {
  const pieces = [], times = [], starts = []; let at = 40, rate = 24000;
  for (const {clips, gap, whole} of parts) {
    const from = at; let first = null;
    for (const clip of clips) {
      let got; try { got = await decode(clip); } catch { continue; } // one bad recording leaves out its word, not the sentence
      const {data, rate: r} = got; rate = r;
      const t = clip.times || [], a = Math.max(0, (t.length ? t[0][1] : 0) - 25);
      // The end of a word may ring on after its last sound: keep it while it can be heard, up to a fifth of a second.
      const said = t.length ? t.at(-1)[2] : data.length / r * 1000; let end = Math.min(data.length, (said + 200) * r / 1000 | 0);
      const least = Math.min(end, (said + 25) * r / 1000 | 0); let top = 0; for (const x of data) top = Math.max(top, Math.abs(x)); const still = Math.min(.012, top / 20); // a soft sound (th, f) is quieter altogether
      while (end > least && Math.abs(data[end - 1]) < still) end--;
      if (clips.length > 1 && !whole) end = Math.min(end, Math.floor((a + most) * r / 1000)); // (not "| 0": that makes no limit a limit of nothing) single sounds are held long; in a sentence they are shortened
      const cut = data.slice(a * r / 1000 | 0, end), n = Math.min(cut.length >> 1, r * (most < end ? .02 : .008) | 0);
      for (let k = 0; k < n; k++) { cut[k] *= k / n; cut[cut.length - 1 - k] *= k / n; }
      pieces.push([at, cut]); for (const [s, x, y] of t) { const z = at + cut.length / r * 1000; times.push([s, Math.round(Math.min(z, at + x - a)), Math.round(Math.min(z, at + y - a))]); first ??= at + x - a; }
      at += cut.length / r * 1000 + between;
    }
    starts.push(Math.round(first ?? from)); at += clips.length ? gap - between : 250;
  }
  const n = Math.ceil((at + 60) * rate / 1000), blob = wavOf(n, rate, pieces.map(([ms, data]) => [Math.round(ms * rate / 1000), data]));
  return {url: URL.createObjectURL(blob), times, starts, ms: n / rate * 1000};
}
