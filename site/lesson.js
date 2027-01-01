/* A lesson: the letters and their sound, words, a blending board, a word ladder, words learned by heart, a story, a maze and a big word,
   on the Reader's own stage. The board, the ladder, the maze and the big word are files of their own, loaded when somebody opens them.
   It is loaded when somebody opens a lesson. app.js draws the words, plays them and moves the mouth, so a lesson has
   the same letters, marks and settings as everything else. Opening a lesson or a step makes no sound. */
const $ = id => document.getElementById(id);
const ICONS = {
  words: '<rect x="2.5" y="4" width="19" height="6.5" rx="1.5"/><rect x="2.5" y="13.500" width="12" height="6.5" rx="1.5"/>',
  board: '<rect x="2" y="7.500" width="6" height="9" rx="1.5"/><rect x="9" y="7.500" width="6" height="9" rx="1.5"/><rect x="16" y="7.500" width="6" height="9" rx="1.5"/><path d="M10 4.500 12 2.500l2 2M10 19.500l2 2 2-2"/>',
  ladder: '<path d="M7 2.500v19M17 2.500v19M7 6.500h10M7 12h10M7 17.500h10"/>',
  maze: '<path d="M3 21V3h18v18H8M8 16.500V8h8.500v8.500h-4M12.500 12v4.500"/>',
  big: '<path fill="#e0a03a" d="M2 9.500h6.500v11H2z"/><path fill="#7fa65a" d="M8.500 9.500h7v11h-7z"/><path fill="#5f97c4" d="M15.500 9.500H22v11h-6.500z"/><circle fill="#e0a03a" cx="5.250" cy="5.500" r="2.500"/><circle fill="#7fa65a" cx="12" cy="5.500" r="2.500"/><circle fill="#5f97c4" cx="18.750" cy="5.500" r="2.500"/>', // the friends, in the colors of their shirts
  heart: '<path d="M12 20C5.500 15 3 11.800 3 8.300a4.600 4.600 0 0 1 9-1.300 4.600 4.600 0 0 1 9 1.300c0 3.500-2.500 6.700-9 11.700z"/>',
  story: '<path d="M12 6.500C10 5 7 4.500 3 4.500v14c4 0 7 .5 9 2 2-1.500 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.500v14"/>'
};
const picture = (inside, view = '0 0 24 24') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', view); s.setAttribute('aria-hidden', 'true'); s.innerHTML = inside; return s; };

const GAMES = {board: './board.js', ladder: './board.js', maze: './maze.js', big: './bigword.js'};

/* reader: what app.js lends: el, open(tokens, from), drawWord(box, token), go(i), close() and more. data: lessons/<id>.json. */
export function openLesson(reader, data) {
  const {el} = reader, nav = $('lesson'), page = $('page'), tabs = $('lessonSteps'), toggle = $('pageBtn'); let step = 0, paged = false, boxes = [], game = null, tried = 0;
  const box = el('div'); box.id = 'game'; box.hidden = true; page.after(box);
  // On a small screen this button stands for the row of parts while a game is open.
  const parts = el('button'); parts.type = 'button'; parts.id = 'partsBtn'; parts.setAttribute('aria-controls', 'lesson'); $('menuBtn').after(parts);
  const fold = on => { document.body.classList.toggle('parts', on); parts.setAttribute('aria-expanded', on); }; parts.onclick = () => fold(parts.getAttribute('aria-expanded') !== 'true');

  function tokensOf(s) {
    if (s.cards) return s.cards.map((p, n) => ({pre: '', w: p.map(x => x[0]).join(''), post: '', v: 0, key: `#${data.id}${n}`, sound: true}));
    return s.words.map(([pre, w, post, v, gap]) => ({pre, w, post, v, ...gap && {gap: '\n'.repeat(gap)}}));
  }
  // The whole page of words. In a story the first line is its title.
  function fill(s, list) {
    let line = el('p', 'title'); const lines = [line]; boxes = [];
    if (s.kind !== 'story') line.className = 'cards';
    list.forEach((t, i) => {
      const b = el('button'); b.type = 'button'; reader.drawWord(b, t); b.setAttribute('aria-label', t.w); b.onclick = () => reader.go(i);
      boxes.push(b); line.append(b, ' '); if (t.gap && i < list.length - 1) lines.push(line = el('p'));
    });
    page.replaceChildren(...lines); page.scrollTop = 0;
  }
  function turnPage(on) {
    paged = on && !!data.steps[step].words && !(data.steps[step].kind in GAMES); page.hidden = !paged; document.body.classList.toggle('paged', paged); toggle.setAttribute('aria-pressed', paged);
    if (paged) shown(reader.at());
  }
  function openStep(n) {
    step = n; const s = data.steps[n], kept = paged; closeGame();
    [...tabs.children].forEach((b, i) => i === n ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'));
    toggle.classList.toggle('none', !s.words || s.kind in GAMES); document.body.dataset.step = s.kind; fold(false);
    parts.replaceChildren(s.cards ? el('b', '', s.cards[0].map(x => x[0]).join('')) : picture(ICONS[s.kind]), el('span', '', s.name), picture('<path d="M5 9l7 7 7-7"/>')); parts.lastChild.setAttribute('class', 'turn'); parts.setAttribute('aria-label', `${s.name}, ${data.labels?.parts ?? 'all parts of the lesson'}`);
    if (GAMES[s.kind]) { turnPage(false); paged = kept; return openGame(s); }
    const list = tokensOf(s);
    // A story plays in whole sentences: recorded ones, or put together from its words. Everything else plays one by one.
    reader.open(list, {id: `lesson-${data.id}`, lesson: true, ...s.sentences ? {sentences: s.sentences, unsaid: !s.spoken} : {each: 900}});
    fill(s, list); turnPage(paged);
  }
  const lone = w => ({pre: '', w, post: '', v: 0});
  async function openGame(s) {
    const mine = ++tried, at = {id: `lesson-${data.id}`, lesson: true}; box.replaceChildren(); box.hidden = false; document.body.classList.add('game');
    reader.open([lone(s.start)], {...at, each: 900});
    try {
      const {start} = await reader.part(GAMES[s.kind]); if (mine !== tried) return;
      // The maze is read in sentences, as far as somebody has walked.
      game = start({...reader, picture, at: reader.put, open: (list, sentences) => reader.open(list.length ? list : [lone(s.start)], {...at, ...sentences?.length ? {sentences, unsaid: true} : {each: 900}})}, box, s);
    } catch { if (mine === tried) { const b = el('button', 'retry'); b.type = 'button'; b.append(picture('<path d="M5 12a7.500 7.500 0 1 1 2.300 5.400M5 6v6h6"/>')); b.setAttribute('aria-label', data.labels?.retry ?? 'Try again'); b.onclick = () => openGame(s); box.replaceChildren(b); } }
  }
  function closeGame() { tried++; game?.leave(); game = null; box.hidden = true; box.replaceChildren(); document.body.classList.remove('game'); }
  function shown(at) {
    boxes.forEach((b, i) => i === at ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
    const b = boxes[at]; if (!paged || !b) return;
    const a = b.getBoundingClientRect(), p = page.getBoundingClientRect(); // only the page moves, never the screen
    if (a.top < p.top + 8 || a.bottom > p.bottom - 8) page.scrollTop += a.top - p.top - p.height / 3;
  }

  tabs.replaceChildren(...data.steps.map((s, n) => {
    const b = el('button'); b.type = 'button';
    b.append(s.cards ? el('b', s.cards[0].map(x => x[0]).join('').length > 3 ? 'tight' : '', s.cards[0].map(x => x[0]).join('')) : picture(ICONS[s.kind]), el('span', '', s.name)); if (s.kind === 'big') b.className = 'big'; b.onclick = () => openStep(n); return b;
  }));
  data.steps.forEach((s, n) => s.cards?.forEach((p, k) => { data.entries[`#${data.id}${k}`] = {v: [{p}]}; }));
  Object.assign(reader.entries, data.entries);
  toggle.onclick = () => turnPage(!paged); $('lessonClose').onclick = () => reader.close();
  nav.hidden = false; document.body.classList.add('inlesson');
  // An address can ask for one part of the lesson, and for a word on its board.
  const wanted = Math.max(0, data.steps.findIndex(s => s.kind === reader.first?.part)), at = data.steps[wanted]; if (at.kind === 'board' && at.real.includes(reader.first.word)) at.start = reader.first.word;
  openStep(wanted);

  return {
    shown,
    // After the last word the arrow goes on to the next step, and from the last step to the next lesson: from a maze only when it is finished.
    more: () => step < data.steps.length - 1 || !!reader.after && (data.steps[step].kind !== 'maze' || !!game?.over()),
    next: () => { if (step === data.steps.length - 1) return reader.after(); openStep(step + 1); tabs.children[step].scrollIntoView?.({block: 'nearest', inline: 'nearest'}); },
    redraw() { if (GAMES[data.steps[step].kind]) return game?.redraw(); fill(data.steps[step], tokensOf(data.steps[step])); shown(reader.at()); },
    // The same letters elsewhere: the tiles of a game, or the word on the page.
    lights: at => game ? game.lights?.(at) : paged && boxes[at] ? [[boxes[at]]] : null,
    leave() { closeGame(); fold(false); parts.remove(); box.remove(); nav.hidden = page.hidden = true; document.body.classList.remove('inlesson', 'paged'); delete document.body.dataset.step; }
  };
}
