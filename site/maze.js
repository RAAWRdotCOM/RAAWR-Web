/* The maze of a lesson. Every step is a word, and the way through is a small story. There can be a fork in the road: each way
   gives a different end, and the picture of the fork in the finished text leads back to it. A side path makes no sense, so
   the walker turns around there. Only the words next to the walker can be seen: the land glides under a small window, so that
   every step is read and nobody looks ahead. Loaded when somebody opens it. Nothing sounds before a touch. */
const ARMS = ['M15 18C15 12 6 13 6 4M2.500 7.500 6 3.500l3.500 4', 'M15 18c0-6 9-5 9-14M20.500 7.500 24 3.500l3.500 4'];
const AGAIN = '<path d="M5 12a7.500 7.500 0 1 1 2.300 5.400M5 6v6h6"/>', EAR = '<path d="M6.5 10C6 5.5 9 3 12.5 3 16.4 3 19 5.900 19 9.400c0 4.300-3.600 5-4.300 8.600-.5 2.400-2.300 3.300-4.100 3C9 20.700 8 19.500 8 17.900"/><path d="M15.200 9.800C15.200 8 14 7 12.700 7 11 7 9.900 8.400 10.100 10.200c.1 1 .9 1.500.9 2.600 0 .8-.4 1.300-1 1.700"/>';
const LEAD = '<path d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3"/>', TURN = '<path d="M19 19v-7a5 5 0 0 0-10 0v5M5 13.500 9 17.500l4-4"/>';

/* data.mazes: name -> {size: [rows, columns], start, at: {"row,column": word}, roads: "0,0>1,0 ...", go: {tile: next maze}, fork: tile, end: name of the picture} */
export function start(r, box, data) {
  const say = data.labels ?? {}, {el, picture} = r, M = data.mazes; let trail = [], done = [], shown = null, moved = 0, told = [];
  for (const m of Object.values(M)) {
    m.near = {}; m.links = [];
    for (const road of m.roads.split(' ')) { const c = road.split('>'); for (let i = 1; i < c.length; i++) { (m.near[c[i - 1]] ??= []).push(c[i]); (m.near[c[i]] ??= []).push(c[i - 1]); m.links.push([c[i - 1], c[i]]); } }
  }
  const mended = new Set(), maze = el('div', 'maze'), land = el('div', 'land'), shelf = el('div', 'shelf'), tools = el('div', 'tools');
  const again = el('button', 'again'); again.type = 'button'; again.setAttribute('aria-label', say.again ?? 'Start again'); again.append(picture(AGAIN, '0 0 24 24')); again.onclick = () => { r.hush(); trail = []; shown = null; stage(trail); draw(); };
  // The way back to the last fork, when that is out of sight.
  const fork = el('button', 'tofork'); fork.type = 'button'; fork.append(picture(ARMS.map(d => `<path d="${d}"/>`).join('') + '<path d="M15 27v-9"/>', '0 0 30 30'));
  maze.append(land); tools.append(fork, again); box.replaceChildren(shelf, maze, tools);

  const last = () => trail.at(-1), nameNow = () => { const l = last(); return l ? M[l[0]].go?.[l[1]] ?? l[0] : data.first; };
  const hereNow = () => { const l = last(); return l ? M[l[0]].go?.[l[1]] ? M[M[l[0]].go[l[1]]].start : l[1] : null; };
  const endOf = t => { const l = t.at(-1); return l && M[l[0]].end && M[l[0]].last === l[1] ? M[l[0]].end : null; };
  // "raft." is the word raft with a full stop.
  const token = text => { const m = text.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u); return {pre: m[1], w: m[2], post: m[3], v: data.v?.[m[2].toLowerCase()] ?? 0}; };
  const tokens = t => t.map(([m, k]) => token(M[m].at[k]));
  const stage = t => { const list = tokens(t); r.open(list, list.map((x, i) => !i || /[.!?…]/.test(list[i - 1].post) ? i : -1).filter(i => i >= 0)); };

  function draw() {
    const name = nameNow(), m = M[name], here = hereNow(), [R, C] = m.size, over = endOf(trail);
    const xy = k => { const [a, b] = k.split(',').map(Number); return [b * 100 + 60, a * 88 + 54]; }, line = (a, b) => `M${xy(a)}L${xy(b)}`;
    const mine = trail.filter(t => t[0] === name).map(t => t[1]); if (here && mine[0] !== m.start) mine.unshift(m.start);
    const held = maze.contains(document.activeElement);
    maze.hidden = !!over; shelf.hidden = !over; again.hidden = !trail.length; fork.hidden = true; document.body.classList.toggle('mazeover', !!over);
    if (over) return cards(over);
    let leaf = ''; for (let i = 0; i < R * C * 5; i++) { const x = i * 73.7 % (C * 100 + 20), y = (i * 47.3 + i * i * 3.1) % (R * 88 + 20); leaf += `M${x.toFixed(0)} ${y.toFixed(0)}q6-8 12 0q-6 8-12 0`; }
    let walked = ''; for (let i = 1; i < mine.length; i++) walked += line(mine[i - 1], mine[i]);
    const gold = m.links.filter(([, b]) => mended.has(name + b)).map(([a, b]) => { const [x, y] = xy(a), [u, v] = xy(b), p = (f, s) => [x + (u - x) * f + (v - y) * s, y + (v - y) * f + (u - x) * s]; return `M${p(.3, 0)}L${p(.42, .05)}L${p(.52, -.05)}L${p(.62, .04)}L${p(.7, 0)}`; }).join('');
    const floor = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); floor.setAttribute('viewBox', `0 0 ${C * 100 + 20} ${R * 88 + 20}`); floor.setAttribute('aria-hidden', 'true');
    floor.innerHTML = `<path class="leaf" d="${leaf}"/><path class="road" d="${m.links.map(l => line(...l)).join('')}"/>${walked && `<path class="walk" d="${walked}"/>`}${gold && `<path class="gold" d="${gold}"/>`}`;
    land.replaceChildren(floor);
    // One unit of the drawing is --u wide. The word where the walker stands is in the middle of the window.
    const [mx, my] = xy(here || m.start), units = n => `calc(var(--u)*${n})`; land.classList.toggle('still', shown !== name); shown = name;
    Object.assign(land.style, {width: units(C * 100 + 20), height: units(R * 88 + 20), transform: `translate(${units(150 - mx)},${units(138 - my)})`}); if (land.classList.contains('still')) { land.getBoundingClientRect(); }
    const near = k => { const [x, y] = xy(k); return Math.abs(x - mx) < 101 && Math.abs(y - my) < 89; };
    // The first word waits in the middle of turning rays.
    if (!here) { const [x, y] = xy(m.start), rays = el('div', 'rays'); rays.append(el('i')); Object.assign(rays.style, {width: `${210 / (C * 100 + 20) * 100}%`, left: `${(x - 105) / (C * 100 + 20) * 100}%`, top: `${(y - 105) / (R * 88 + 20) * 100}%`}); rays.setAttribute('aria-hidden', 'true'); land.append(rays); }
    const leads = here ? backs(name, here) : [], next = here ? m.near[here].filter(k => !mine.includes(k)) : [m.start];
    // From the top row down, so that a screen reader and the Tab key meet the words in order.
    for (const k of Object.keys(m.at).sort()) {
      const [x, y] = xy(k), b = el('button', k === here ? 'here' : next.includes(k) ? 'next' : mine.includes(k) ? 'been' : 'far', m.at[k]); b.type = 'button'; b.dataset.k = k; const size = m.at[k].length, wide = size > 9 ? 94 : 76; if (size > 4) b.style.fontSize = `calc(var(--u)*${Math.min(size > 5 ? 20.5 : 21.5, wide * 1.55 / size).toFixed(1)})`; b.classList.toggle('long', m.at[k].length > 5); b.classList.toggle('longer', m.at[k].length > 7);
      Object.assign(b.style, {width: `${wide / (C * 100 + 20) * 100}%`, height: `${76 / (R * 88 + 20) * 100}%`, left: `${(x - wide / 2) / (C * 100 + 20) * 100}%`, top: `${(y - 38) / (R * 88 + 20) * 100}%`});
      if (k === here && !next.length) { b.append(picture(TURN, '0 0 24 24')); b.setAttribute('aria-label', `${m.at[k]}, ${say.turn ?? 'turn around'}`); }
      if (leads.includes(k)) { b.classList.add('lead'); b.append(picture(LEAD, '0 0 24 24')); b.setAttribute('aria-label', `${m.at[k]}, ${say.back ?? 'go back here'}`); }
      if (b.classList.contains('far')) { b.tabIndex = -1; b.setAttribute('aria-disabled', 'true'); } if (k === here) b.setAttribute('aria-current', 'true');
      if (!near(k)) { b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); } // out of sight, also for the keyboard and a screen reader
      land.append(b);
    }
    if (held) maze.querySelector('.here,.next')?.focus({preventScroll: true});
    const far = leads.find(k => !near(k)); fork.hidden = !far; if (far) { fork.setAttribute('aria-label', `${say.tofork ?? 'Go back to the fork in the road'}: ${m.at[far]}`); fork.onclick = () => { back(name, here, far); r.go(trail.length - 1); }; }
  }
  // Every end that was found stays: its picture, its text, and the fork that leads back.
  function cards(over) {
    done = [{end: over, trail}, ...done.filter(x => x.end !== over)];
    shelf.replaceChildren(...done.map(d => {
      const card = el('section', 'card'), art = data.art?.[d.end], text = el('p');
      if (art) { const s = picture(art.svg, '0 0 320 180'); s.setAttribute('role', 'img'); s.removeAttribute('aria-hidden'); s.setAttribute('aria-label', art.alt); s.classList.add('art'); card.append(s); }
      const ear = el('button', 'hearall'); ear.type = 'button'; ear.setAttribute('aria-label', say.all ?? 'Hear all of it'); ear.append(picture(EAR, '0 0 24 24')); ear.onclick = () => { stage(d.trail); r.play(); }; text.append(ear);
      const mine = []; if (d === done[0]) told = mine; ear.addEventListener('click', () => { told = mine; }, true);
      tokens(d.trail).forEach((t, i) => {
        const b = el('button'); b.type = 'button'; r.drawWord(b, t); b.setAttribute('aria-label', t.w); b.onclick = () => { told = mine; stage(d.trail); r.go(i); }; mine.push(b); text.append(b, ' ');
        const [m, k] = d.trail[i], ways = M[m].fork === k ? Object.keys(M[m].go) : null;
        if (ways && d.trail[i + 1]) {
          const f = el('button', 'fork'), took = ways.indexOf(d.trail[i + 1][1]); f.type = 'button'; f.setAttribute('aria-label', say.fork ?? 'Fork in the road: go back here and take another way');
          f.append(picture(ARMS.map((a, n) => `<path class="${n === took ? 'took' : ''}" d="${a}"/>`).join('') + '<path stroke-width="4" d="M15 27v-9"/>', '0 0 30 30'));
          f.onclick = () => { r.hush(); trail = d.trail.slice(0, i + 1); stage(trail); r.at(trail.length - 1); draw(); maze.querySelector('.here')?.focus({preventScroll: true}); }; text.append(f);
        }
      });
      card.append(text); return card;
    })); box.scrollTop = 0;
  }

  // The words that lead back: the one before, and the last one where the road parted. Not further, so a wrong touch costs little.
  function backs(name, here) {
    const m = M[name], mine = trail.filter(t => t[0] === name).map(t => t[1]); if (mine[0] !== m.start) mine.unshift(m.start); const past = mine.slice(0, mine.lastIndexOf(here));
    return [past.at(-1), past.findLast(k => m.near[k].length > (k === m.start && name === data.first ? 1 : 2))].filter(Boolean);
  }
  // Back along the way takes words off again. A side path that was tried is mended with gold.
  function back(name, here, to) {
    const m = M[name]; if (m.near[here].length === 1 && here !== m.start) mended.add(name + here);
    let i = trail.findIndex(t => t[0] === name && t[1] === to); if (i < 0) i = trail.findIndex(t => M[t[0]].go?.[t[1]] === name);
    trail = trail.slice(0, i + 1); r.hush(); stage(trail); r.at(trail.length - 1); draw();
  }
  function walk(k, drag) {
    const name = nameNow(), m = M[name], here = hereNow(); if (endOf(trail) || !m.at[k]) return;
    if (!here) { if (k !== m.start) return; trail = [[name, k]]; }
    else {
      const mine = trail.filter(t => t[0] === name);
      if (k === here) { if (drag) return; if (m.near[here].length === 1 && mine.length > 1 && here !== m.start) return back(name, here, mine.at(-2)[1]); return r.go(trail.length - 1); }
      if (mine.some(t => t[1] === k) || k === m.start && name !== data.first) {
        if (drag && !m.near[here].includes(k)) return;
        if (drag || backs(name, here).includes(k)) return back(name, here, k);
        return r.go(trail.findIndex(t => t[0] === name && t[1] === k)); // any other word of the way is only said, so nothing is lost
      }
      if (!m.near[here].includes(k)) return; trail = [...trail, [name, k]];
    }
    stage(trail); draw(); r.go(trail.length - 1);
  }
  // The window never scrolls. A quick second touch is not a step: the land has moved, and another word is under the finger.
  maze.addEventListener('scroll', () => { maze.scrollTop = maze.scrollLeft = 0; });
  maze.addEventListener('click', e => { const k = e.target.closest('button')?.dataset.k; if (!k || e.isTrusted && e.detail && (e.detail > 1 || e.timeStamp - moved < 350)) return; moved = e.timeStamp; walk(k); });
  maze.addEventListener('keydown', e => {
    const v = {ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]}[e.key]; if (!v) return; e.preventDefault(); e.stopPropagation();
    const h = hereNow(); if (!h) return walk(M[data.first].start); const [a, b] = h.split(',').map(Number); walk(`${a + v[0]},${b + v[1]}`, true);
  });
  draw();
  // In a finished text the word that is heard lights up there too.
  return {lights: at => endOf(trail) && told[at] ? [[told[at]]] : null, over: () => !!endOf(trail), redraw() { if (endOf(trail)) cards(endOf(trail)); }, leave() { document.body.classList.remove('mazeover'); }};
}
