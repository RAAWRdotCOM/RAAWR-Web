/* The blending board and the word ladder of a lesson. Both have the word on the Reader's stage and rows of letters under it: three, or two in lessons with whole beats and endings.
   The board is for trying things out. On the ladder each word is one small change from the last: hear it, then change that part.
   Loaded when somebody opens one of them. Nothing sounds before a touch. */
const SOUND_OUT = '<path stroke-width="1.8" d="M5 16.500C7 3 15 3 17 16.500 19 3 27.500 3 29.500 16.500 31.500 3 39 3 41.500 11"/><path stroke-width="2.600" d="M2 21.500h6M14 21.500h6M26.500 21.500h6M39 21.500h6"/><circle cx="42" cy="14.500" r="3.400" fill="currentColor" stroke="none"/>';
const EAR = '<path d="M6.5 10C6 5.5 9 3 12.5 3 16.4 3 19 5.900 19 9.400c0 4.300-3.600 5-4.300 8.600-.5 2.400-2.300 3.300-4.100 3C9 20.700 8 19.500 8 17.900"/><path d="M15.200 9.800C15.200 8 14 7 12.700 7 11 7 9.900 8.400 10.100 10.200c.1 1 .9 1.500.9 2.600 0 .8-.4 1.300-1 1.700"/>';
// An ear with a pointing hand: this is no word in our list, but it sounds like one.
const LIKE = EAR + '<path transform="translate(23.500 0)" d="M24.500 6.800C19.800 6.800 19 2.700 13.200 2.700c-2.700 0-3 3.100-.6 3.700l2.400.8H3.700a2.300 2.300 0 0 0 0 4.600H11.500a2 2 0 0 0 .4 3.700 1.900 1.900 0 0 0 1 3.500 1.800 1.800 0 0 0 1.800 2.500h3.600c2.400 0 3.200-1.500 6.200-1.500"/>';
// Two arrows in an oval: another spelling sounds the same (sail, sale).
const TWIN = '<ellipse cx="17" cy="12" rx="15.500" ry="10.500"/><path d="M9 11.500c1.500-4.500 9-6 14-2.500M23.500 4.800V9.300H19M25 12.500c-1.500 4.500-9 6-14 2.500M10.500 19.200V14.700H15"/>';
const BULB = '<path d="M9 17c0-2-3-3.500-3-7.500a6 6 0 0 1 12 0c0 4-3 5.500-3 7.500zM9.800 21h4.400"/>';
const CUBE = '<g transform="rotate(16 17.5 18.5)"><path class="k4" d="M17.5 6.4L26.9 11.8L17.5 17.2L8.1 11.8z"/><path class="k0" d="M7.0 13.7L16.4 19.1L16.4 30.0L7.0 24.6z"/><path class="k7" d="M18.6 19.1L28.0 13.7L28.0 24.6L18.6 30.0z"/></g><path d="M1.800 11.500C3 7.300 5.500 4.300 9 2.500M33.200 25.500C32 29.700 29.500 32.700 26 34"/>';
const AGAIN = '<path d="M5 12a7.500 7.500 0 1 1 2.300 5.400M5 6v6h6"/>';
const PLACES = ['First sound', 'Vowel', 'Last sound'];

/* r: what lesson.js lends. data: cols (lists of [letters, pieces, voice symbols]), beats (after which tiles a beat ends: sun|set), start, real (words that exist), twins (those that sound the same), offer (words for the cube); for the ladder also rungs. */
export function start(r, box, data) {
  const say = data.labels ?? {}, {el, picture} = r, ladder = data.kind === 'ladder', split = {}; let picks = [], step = 1, hint = 0, last = '';
  const all = data.cols.reduce((rows, col) => rows.flatMap(p => col.map(t => [...p, t])), [[]]), N = data.cols.length, places = say.places ?? (N === 3 && !data.beats ? PLACES : ['First part', 'Middle', 'Last part'].filter((x, i) => N > 2 || i !== 1));
  for (const p of all) split[p.map(x => x[0]).join('')] ??= p;
  const word = () => picks.map(x => x[0]).join(''), sounds = p => p.map(x => x[2]).join(''), real = new Set(data.real), known = [...real].filter(w => split[w]);
  // data.dim: words that can be built and are said like all others, but that no tile leads to. tools/lessons.py makes the numbers.
  const short = w => [...w].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 16777213, 7), leads = w => real.has(w) && !data.dim?.includes(short(w));
  // Spellings that sound alike (pach, patch) share one recording. tools/lessons.py chose it: data.says.
  // The strong beat is marked in the tiles, or else comes after the first tile. tools/lessons.py does the same.
  const voiced = p => { const v = p.map(x => x[2]); return v.join('').includes('ˈ') ? v.join('') : v[0] + 'ˈ' + v.slice(1).join(''); }, long = (p, n) => p.slice(0, n).reduce((k, x) => k + x[0].length, 0);
  const token = w => {
    const like = data.says[w] && {pre: '', w: data.says[w], post: '', v: 0};
    if (real.has(w)) { const v = data.v?.[w] ?? 0; return {pre: '', w: data.shown?.[w] ?? w, post: '', v, made: r.entries[w].v[v].a == null && !data.device, like}; } // v: "wind" on the board of kind and find
    const p = split[w], key = `#b${w}`; r.entries[key] ??= {v: [{...data.sounds?.[w] ? {p: data.sounds[w][0], s: data.sounds[w][1]} : {p: p.flatMap(x => x[1]), s: voiced(p)}, ...data.beats && {b: data.beats.map(i => long(p, i + 1))}}]};
    return {pre: '', w, post: '', v: 0, key, made: true, like};
  };
  const goal = () => ladder && step < data.rungs.length ? data.rungs[step] : null;
  const button = (name, label, art, view, press) => { const b = el('button', name); b.type = 'button'; b.setAttribute('aria-label', label); b.append(picture(art, view)); b.onclick = press; return b; };

  // ---- What stands on the page ----
  const tools = el('div', 'tools'), rows = el('div', 'rows'), rail = el('ol', 'rail'), tiles = [];
  const like = button('like', say.like ?? 'It sounds like a word in our list', LIKE, '0 0 50 24', () => r.say());
  const twin = button('twin', '', TWIN, '0 0 34 24', () => { const l = twins(); choose(split[l[(l.indexOf(word()) + 1) % l.length]]); });
  tools.append(button('out', say.out ?? 'Sound it out', SOUND_OUT, '0 0 48 24', soundOut), like, twin);
  if (ladder) tools.append(button('bulb', say.hint ?? 'Hint', BULB, '0 0 24 24', () => { hint = Math.min(2, hint + 1); draw(); }), button('again', say.again ?? 'Start again', AGAIN, '0 0 24 24', () => { step = 1; hint = 0; r.hush(); put(split[data.start]); draw(); }));
  else tools.append(button('any', say.any ?? 'Another word', CUBE, '0 0 35 35', () => { const from = data.offer.filter(w => w !== word() && w !== last); last = word(); if (from.length) put(split[from[Math.random() * from.length | 0]]); r.say(); }));
  data.cols.forEach((col, i) => {
    const row = el('div', 'letters'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', places[i]);
    for (const t of col) { const b = el('button', 'pick'); b.type = 'button'; r.drawWord(b, {pre: '', w: t[0], post: '', v: 0, key: tileKey(t, i)}); b.onclick = () => tap(i, t); row.append(b); tiles.push({i, t, b}); }
    // Long tiles beside a ladder stand in two lines rather than in small print.
    if (col.length > (ladder ? 2 : 3) && col.reduce((n, t) => n + t[0].length + .6, 0) > (ladder ? 13 : 19)) { row.classList.add('wrap'); row.style.setProperty('--n', Math.ceil(col.length / 2)); }
    const most = Math.max(...col.map(t => t[0].length)), per = row.classList.contains('wrap') ? Math.ceil(col.length / 2) : col.length; if (most > 5) for (const b of row.children) b.style.fontSize = `min(23px, calc((${ladder ? 58 : 92}vw / ${per} - 16px) / ${(most * .6).toFixed(1)}))`;
    rows.append(row);
  });
  box.replaceChildren(tools, el('div', 'field')); if (ladder) box.lastChild.append(rail); box.lastChild.append(rows);

  function tileKey(t, i) { const key = `#t${i}${t[0]}`; r.entries[key] = {v: [{p: t[1]}]}; return key; }
  function put(p) { picks = [...p]; r.open([token(word())]); draw(); }

  function draw() {
    const now = word(), aim = goal() && split[goal()], isWord = real.has(now);
    document.body.classList.toggle('isword', isWord);
    for (const {i, t, b} of tiles) {
      const on = picks[i][0] === t[0], next = picks.map((x, k) => k === i ? t : x).map(x => x[0]).join(''), off = !ladder && !on && !leads(next), wrong = aim && aim[i][0] !== picks[i][0];
      b.setAttribute('aria-pressed', on); b.classList.toggle('off', off); b.setAttribute('aria-label', t[0] + (off ? say.none ?? ', makes no word in our list' : ''));
      b.classList.toggle('aim', !!wrong && (hint === 1 || hint === 2 && t[0] === aim[i][0])); b.classList.toggle('away', !!wrong && hint === 2 && t[0] !== aim[i][0] && !on);
    }
    like.hidden = isWord || !(data.sounds ? data.sounds[now]?.[2] : known.some(w => sounds(split[w]) === sounds(picks)));
    // On the ladder the arrows come only when the sound is right and the next word is spelled another way.
    const same = twins(); twin.hidden = !same.length; twin.setAttribute('aria-label', (say.twin ?? 'Same sound, other spelling') + ': ' + same.filter(w => w !== now).join(', '));
    if (!ladder) return;
    tools.querySelector('.bulb').disabled = !aim || hint > 1;
    rail.replaceChildren(...data.rungs.map((w, n) => {
      const li = el('li'); if (n > step || n === step && !aim) return li;
      const b = el('button', n === step ? 'goal' : ''); b.type = 'button';
      if (n === step) { b.append(picture(EAR, '0 0 24 24')); b.setAttribute('aria-label', say.next ?? 'Hear the next word'); } else { r.drawWord(b, token(w)); b.setAttribute('aria-label', data.shown?.[w] ?? w); }
      b.onclick = () => r.hear(token(w), b); if (w.length > 8) b.style.fontSize = `${Math.round(82 * 8 / w.length)}%`; li.append(b); return li;
    }).reverse());
    const top = rail.children[data.rungs.length - 1 - Math.min(step, data.rungs.length - 1)]; rail.scrollTop = top.offsetTop - 43; // the next rung, one above it, and what is done below
  }
  // The words that sound like this one, itself among them.
  function twins() { const l = data.twins?.find(l => l.includes(word())) ?? []; return !ladder || goal() && word() !== goal() && l.includes(goal()) ? l : []; }
  function choose(p) { picks = [...p]; r.open([token(word())]); if (goal() && word() === goal()) { step++; hint = 0; } draw(); r.say(); }
  // The letters go in and say their sound. A word of the ladder is said as a whole when it is right.
  async function tap(i, t) {
    const right = () => goal() && word() === goal(); picks[i] = t; r.open([token(word())]);
    const got = right(); if (got) { step++; hint = 0; } draw();
    const ok = await part(i); if (ok && got) r.say();
  }
  const part = i => r.letters(long(picks, i), long(picks, i + 1));
  async function soundOut() { for (let i = 0; i < N; i++) { if (!await part(i)) return; if (!await r.pause(170)) return; } r.say(); }

  put(split[data.start]);
  return {lights: () => [picks.map((p, i) => tiles.find(x => x.i === i && x.t[0] === p[0]).b)], redraw() { tiles.forEach(({i, t, b}) => r.drawWord(b, {pre: '', w: t[0], post: '', v: 0, key: tileKey(t, i)})); draw(); }, leave() { document.body.classList.remove('isword'); }};
}
