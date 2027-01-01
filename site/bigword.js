/* Build a big word. Small friends each say their own part. Then they join hands, one more at a time, until the whole word stands there.
   They stay as they are inside the long word, and each can still be touched: something big is made of small ones.
   Loaded when somebody opens it. Nothing sounds before a touch. */
const JOIN = '<path d="M2 12h12M10 7.500 14.500 12 10 16.500M38 12H26M30 7.500 25.500 12 30 16.500"/>';
const AGAIN = '<path d="M5 12a7.500 7.500 0 1 1 2.300 5.400M5 6v6h6"/>';
const SHIRTS = ['#e0a03a', '#7fa65a', '#5f97c4', '#a08cc4', '#cf7f5f'];
// A friend: a round head, arms and legs. The letters stand on the shirt, which is the button itself.
const friend = n => `<g stroke="var(--ink)" stroke-width="2.200"><path class="arm" d="M12 62C3 58 1 48 5 41"/><path d="M68 62c9 4 10 14 6 21M29 98v13h-7M51 98v13h7"/><path fill="${SHIRTS[n % 5]}" d="M22 23a18 18 0 0 1 36 0c0 11-8 18-18 18s-18-7-18-18z"/><path d="M33 29q7 6 14 0"/></g><g fill="#1d2126" stroke="none"><circle cx="33" cy="20" r="2.400"/><circle cx="47" cy="20" r="2.400"/></g>`;

/* r: what lesson.js lends. data.words: [{w, parts, grows, art}]; a part or a group: {w, p (letters and sounds), s (what the voice reads), b (where beats end), like (a recorded word with the same sounds)}. */
export function start(r, box, data) {
  const {el, picture} = r, done = new Set(); let word, met, joined, alone = 0, turn = 0;
  const picks = el('div', 'bigs'), row = el('div', 'friends'), join = el('button', 'join'), prize = el('div', 'prize'), foot = el('div', 'foot'); join.type = 'button';
  foot.append(join, prize); box.replaceChildren(picks, row, foot);

  const token = e => { const key = `#g${e.w}${e.p.map(p => p[1]).join('')}`; r.entries[key] ??= {v: [{p: e.p, s: e.s, ...e.b && {b: e.b}}]}; return {pre: '', w: e.w, post: '', v: 0, key, made: true, like: e.like && {pre: '', w: e.like, post: '', v: 0}}; };
  const whole = () => ({pre: '', w: word.w, post: '', v: 0, made: r.entries[word.w].v[0].a == null});
  const built = () => joined === word.parts.length ? whole() : token(word.grows[joined - 2]);
  data.words.forEach((x, n) => {
    const b = el('button'); b.type = 'button'; b.setAttribute('aria-label', `Word ${n + 1}, ${x.parts.length} parts`);
    b.append(...x.parts.map(() => el('i'))); b.onclick = () => { r.hush(); choose(n); }; picks.append(b);
  });

  function choose(n) {
    turn++; alone = 0; word = data.words[n]; met = new Set(); joined = 1; prize.replaceChildren(); row.style.setProperty('--n', Math.max(3, word.parts.reduce((k, p) => k + Math.max(1.7, p.w.length), 0)));
    [...picks.children].forEach((b, i) => i === n ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
    row.replaceChildren(...word.parts.map((p, i) => {
      const b = el('button', 'friend'), shirt = el('span', 'shirt'); b.type = 'button'; b.style.setProperty('--w', Math.max(1.7, p.w.length)); b.setAttribute('aria-label', p.w);
      b.append(picture(friend(i), '0 0 80 112'), shirt); b.onclick = () => meet(i); return b;
    }));
    r.open([token(word.parts[0])]); draw();
  }
  function draw() {
    const all = joined === word.parts.length;
    [...row.children].forEach((b, i) => { r.drawWord(b.lastChild, token(word.parts[i])); b.classList.toggle('met', met.has(i)); b.classList.toggle('held', joined > 1 && i < joined); b.classList.toggle('last', i === joined - 1); });
    row.classList.toggle('all', all); join.replaceChildren(picture(all ? AGAIN : JOIN, all ? '0 0 24 24' : '0 0 40 24')); join.setAttribute('aria-label', all ? 'Start again' : joined > 1 ? 'One more joins' : 'Join up');
    join.classList.toggle('ready', !all && met.size === word.parts.length);
    document.body.classList.toggle('isword', all); [...picks.children].forEach((b, i) => b.classList.toggle('done', done.has(i)));
  }
  function wave(b) { b.classList.remove('hi'); void b.offsetWidth; b.classList.add('hi'); }
  function meet(i) { turn++; alone = i; met.add(i); r.open([token(word.parts[i])]); draw(); document.body.classList.remove('isword'); wave(row.children[i]); r.say(); }
  join.onclick = async () => {
    if (joined === word.parts.length) { r.hush(); return choose(data.words.indexOf(word)); }
    const me = ++turn; joined++; alone = null; r.open([built()]); draw(); [...row.children].slice(0, joined).forEach(wave);
    if (joined < word.parts.length) return r.say();
    done.add(data.words.indexOf(word)); draw(); const art = picture(word.art.svg, '0 0 320 180'); art.setAttribute('class', 'art'); art.setAttribute('role', 'img'); art.removeAttribute('aria-hidden'); art.setAttribute('aria-label', word.art.alt);
    await r.say(); if (me === turn) { prize.replaceChildren(art); art.scrollIntoView({block: 'nearest'}); }
  };
  choose(0);
  // The friends that say what stands on the stage: one alone, or those who have joined.
  return {lights: () => [alone == null ? [...row.children].slice(0, joined).map(b => b.lastChild) : [row.children[alone].lastChild]], redraw: draw, leave() { turn++; document.body.classList.remove('isword'); }};
}
