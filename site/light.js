/* Letters light up while their own sound is heard. Every recording says when each of its sounds begins and ends (the mouth moves
   by the same times). Here those times are matched with the letter groups of the word. A group whose sound is not in the
   recording gets no time and stays dark: a silent letter, or a sound that is missing. No browser parts in plan(), so tests can run it in Node. */
const VOWEL = /^[aeiouyæøœɐɑɒɔəɚɝɛɜɪʊʌʏɨᵻ]/;
const bare = s => s.normalize('NFD').replace(/\u0303/g, '~').replace(/[\u0300-\u036f]/g, '').replace(/[ːˑʰʲ~]/g, '').replace('ᵻ', 'ɪ').replace('g', 'ɡ');
const NEAR = ['tɾdʔ', 'əʌɐ', 'əɪɨ', 'əɚɝɜɹɐ', 'ɑɔɒa', 'ɛæe', 'iɪj', 'uʊw', 'oɔʊ', 'lɫ', 'ɹrʁʀɾ', 'sz', 'θð', 'fv', 'ʃʒ', 'td', 'pb', 'kɡ', 'xçh', 'bβv', 'ɡɣ', 'ŋn', 'nɲ', 'jʝ', 'ɐɾʁɜ', 'ɥyw', 'ʈtɖd'].map(x => new Set(x));
function unlike(a, b) {
  a = bare(a); b = bare(b); if (a === b) return 0; if (NEAR.some(s => s.has(a[0]) && s.has(b[0]))) return .3;
  return VOWEL.test(a) && VOWEL.test(b) ? .8 : 2.5; // a vowel never stands for a consonant, nor t for m
}
// t͡ʃ, "aɪ" and an r-colored vowel are one sound in one list and two in the other.
const split = s => { const p = s.normalize('NFD').split(/[\u0361\u035c]/); return p.length > 1 ? p : s.normalize('NFC').replace(/([̩̯])/g, '$1').match(/^(?:[aeoɔ][ɪʊøi]$)/) ? [...s] : [s]; };

/* groups: the sounds of each letter group, [["m"], ["e", "ɪ"], ["l"]]. times: [sound, from, to] in ms.
   Gives [from, to] or null for each group. sure: false when recording and letters do not fit together well enough to tell. */
export function plan(groups, times) {
  const want = groups.flatMap((g, k) => g.flatMap(split).map(s => [s, k])), n = want.length, m = times.length, spans = groups.map(() => null);
  if (!n || !m) return {spans, sure: false};
  // Made from single clips that know their letter group: nothing to match.
  if (times.every(t => groups[t[3]])) { times.forEach(([, a, b, k], j) => { const next = times[j + 1]?.[1] ?? b, end = next - b < 160 ? Math.max(b, next) : b; spans[k] = spans[k] ? [spans[k][0], end] : [a, end]; }); return {spans, sure: true}; }
  const GAP = 1, cost = Array.from({length: n + 1}, (_, i) => Array.from({length: m + 1}, (_, j) => i && j ? 0 : (i + j) * GAP));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) cost[i][j] = Math.min(cost[i - 1][j - 1] + unlike(want[i - 1][0], times[j - 1][0]), cost[i - 1][j] + GAP, cost[i][j - 1] + GAP);
  const at = Array(m).fill(null); let same = 0;
  for (let i = n, j = m; i || j;) {
    if (i && j && Math.abs(cost[i][j] - cost[i - 1][j - 1] - unlike(want[i - 1][0], times[j - 1][0])) < 1e-9) { at[--j] = want[--i][1]; same++; }
    else if (j && Math.abs(cost[i][j] - cost[i][j - 1] - GAP) < 1e-9) j--; else i--;
  }
  // One sound goes over into the next: a group stays lit until the next sound begins, but not through a pause.
  times.forEach(([, a, b], j) => {
    const k = at[j]; if (k == null) return; const next = times[j + 1]?.[1] ?? b, end = next - b < 160 ? Math.max(b, next) : b;
    spans[k] = spans[k] ? [Math.min(spans[k][0], a), Math.max(spans[k][1], end)] : [a, end];
  });
  // "er" is written as two sounds here and there, but said and timed as one.
  want.forEach(([s, k], i) => { if (spans[k] || !NEAR[3].has(bare(s)[0])) return; const next = want[i + 1]; if (next && /^ɹ/.test(next[0]) && spans[next[1]] && times.some(t => /[ɚɝ]/.test(t[0]) && t[1] >= spans[next[1]][0] && t[1] <= spans[next[1]][1])) spans[k] = spans[next[1]]; });
  return {spans, sure: same / Math.max(n, m) >= .5};
}

/* Lights the letters from letter a to b in every box: a list of elements that hold the letter groups of the word in order.
   A tile, a friend or a word of the page is only brighter where its own letters are said. */
export function paint(boxes, ranges) {
  for (const list of boxes) {
    let n = 0;
    for (const box of list) { let any = false;
      for (const b of box.querySelectorAll('.b')) {
        const from = n, to = n += b.dataset.letters.length, on = !!b.dataset.ipa && ranges.some(([x, y]) => x < to && y > from);
        if (b.classList.contains('lit') !== on) b.classList.toggle('lit', on); any ||= on;
      }
      if (list.length > 1 || box.matches('.pick,.shirt')) box.classList.toggle('glows', any); }
  }
}

/* The bouncing ball: it lands on each letter group when its sound begins, and stays there until shortly before the next one.
   It is an own element over the word, so nothing in the word changes. spans: from plan(). A group without a sound is jumped over.
   Over Devanagari it is larger and higher, or it would look like the dot that is written there (ं).
   With less motion it lies still over the middle of the word. */
let ball = null, way = null;
export function catchBall() { ball?.remove(); ball = way = null; }
export function throwBall(words, letters, spans, ms, still) {
  if (!ball || !ball.isConnected || way.first !== letters[0] || way.wide !== words.clientWidth) {
    const o = words.getBoundingClientRect(), size = letters[0] && parseFloat(getComputedStyle(letters[0]).fontSize), stops = []; if (!size) return;
    // Over everything that stands above the letters: the marks for long, short and ə, hearts and brackets, signs of other scripts.
    let top = Infinity;
    for (const b of letters) { const g = b.querySelector('.g') || b, has = q => g.matches(q) || !!b.querySelector(q) || !!b.closest(q);
      top = Math.min(top, b.getBoundingClientRect().top, g.getBoundingClientRect().top - size * (has('.t-up,.ve') ? .56 : has('.t-heart-above,.j-line-above,.pattern-above') ? .3 : has('.t-short,.vl,.vs') ? .2 : has('.t-long,.t-wide') ? .16 : 0)); }
    letters.forEach((b, i) => { if (spans[i]) { const x = b.getBoundingClientRect(); stops.push([spans[i][0], x.left + x.width / 2 - o.left]); } });
    if (!stops.length) return catchBall();
    stops.sort((a, b) => a[0] - b[0]);
    if (!ball?.isConnected) { ball = document.createElement('i'); ball.id = 'ball'; ball.setAttribute('aria-hidden', 'true'); words.append(ball); }
    const deva = words.classList.contains('deva'), wide = Math.max(11, size * (deva ? .25 : .17)), box = letters[0].parentElement.getBoundingClientRect();
    way = {first: letters[0], wide: words.clientWidth, stops, floor: Math.max(1, top - o.top - wide - (deva ? size * .1 : 2)), high: size * .34, middle: box.left + box.width / 2 - o.left, half: wide / 2}; ball.style.width = ball.style.height = wide + 'px';
  }
  const {stops, floor, high, middle, half} = way; let k = 0; while (k < stops.length - 1 && ms >= stops[k + 1][0]) k++;
  let [t, x] = stops[k], y = floor; const next = stops[k + 1];
  if (still) x = middle;
  else if (next && ms > t) { // up and over, so that it lands just when the next sound begins
    const away = Math.max(t, next[0] - 300), part = Math.max(0, (ms - away) / (next[0] - away)); x += (next[1] - x) * part; y -= Math.min(high, floor) * 4 * part * (1 - part);
  }
  ball.style.transform = `translate(${(x - half).toFixed(1)}px,${y.toFixed(1)}px)`;
}
