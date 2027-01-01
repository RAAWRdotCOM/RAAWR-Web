'use strict';
/* The realistic 3D mouth: front and side view together on a wide screen, one that turns on a narrow one. Loaded only when it is chosen in the menu.
   It makes no sound and has no clock: mouth.js passes on the mixture of positions it would draw, with its air and voice, so the 3D mouth moves exactly
   with the words. Until its files are here, or where the browser can't draw 3D, mouth.js goes on with the line drawing.
   Head: GNM Head 4.0 by Google, Apache 2.0, reduced to the mouth and posed by this project. */
(() => {
  const box = document.getElementById('mouth'), wide = matchMedia('(min-width:700px)'), $ = s => box.querySelector(s);
  // the Reader's positions, by those of the 3D head
  const NEAR = {'@': {rest: 1}, a: {A: 1}, E: {E: 1}, e: {e: 1}, i: {ee: 1}, I: {I: 1}, o: {o: 1}, O: {O: 1}, u: {u: 1}, U: {U: 1}, '6': {V: 1}, w: {w: 1}, 'front-open': {ae: 1}, y: {u: .7, ee: .3},
    'll-labial-closure(a)': {b: 1}, 'll-dental-fricative(a)': {f: 1}, 'tt-dental-fricative(a)': {th: 1}, 'tt-alveolar-closure(a)': {t: 1}, 'tt-alveolar-fricative(a)': {s: 1}, 'tt-alveolar-lateral(a)': {l: 1},
    'tt-postalveolar-fricative(a)': {sh: 1}, 'tt-postalveolar-closure(a)': {ch: 1}, 'drawn-r-arched': {r: 1}, 'drawn-r-tip-up': {r: 1}, 'tb-palatal-fricative(i)': {ee: 1}, 'tb-velar-closure(a)': {k: 1}};
  const SCHWA = {uh: 1}, TEXT = {en: ['Turn the head', 'Inside'], fr: ['Tourner la tête', 'Intérieur'], de: ['Kopf drehen', 'Innen'], es: ['Girar la cabeza', 'Interior'], ne: ['टाउको घुमाउनुहोस्', 'भित्र']};
  let M = null, head = null, asked = null, on = false, mix = {rest: 1}, turn = 0, near = null, signs = null, tone = .4, moved = false, from = null, x = null, t0 = 0;
  const paper = () => { const c = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g); return c && c.length < 4 ? c.slice(0, 3).map(v => v / 255) : [.984, .98, .957]; };
  const one = () => !wide.matches, script = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
  const style = () => new Promise((ok, no) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'mouth3d.css'; l.onload = ok; l.onerror = no; document.head.append(l); });
  const load = () => asked ||= Promise.all([fetch('mouth3d-head.json').then(r => { if (!r.ok) throw Error('head'); return r.json(); }), window.Mouth3D || script('mouth3d-view.js'), style()]).then(([D]) => { head = D; build(); }).catch(() => { asked = M = null; state(); });
  function build() {
    $('#m3')?.remove(); const m = document.createElement('div'); m.id = 'm3'; m.innerHTML = '<div class="pics"><canvas role="img"></canvas><canvas role="img"></canvas></div><div class="turn"><input type="range" min="0" max="100" step="0.25" value="0"><button type="button" aria-pressed="false"></button></div>'; box.append(m);
    const [a, b] = m.querySelectorAll('canvas'), bg = paper(); M = [new Mouth3D(a, head, {bg}), new Mouth3D(b, head, {bg})]; M[1].turn = 1; M.forEach(m => m.tone(tone));
    // a phone may take the drawing surface away while another app is open
    for (const c of [a, b]) c.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!M) return; M = null; state(); setTimeout(() => { if (on && head) try { build(); } catch { M = null; state(); } }, 300); });
    const s = m.querySelector('input'), i = m.querySelector('button'), done = f => { if (M && near === null) Mouth3D.settle(turn, f, look); };
    s.oninput = e => { cancelAnimationFrame(Mouth3D.gl); from ??= turn; look(e.target.value / 100); }; s.onchange = () => { done(from ?? turn); from = null; };
    i.onclick = inside;
    const way = () => document.documentElement.dataset.facing === 'right' ? -1 : 1;
    a.onpointerdown = e => { if (!one()) return; cancelAnimationFrame(Mouth3D.gl); x = e.clientX; t0 = turn; moved = false; a.setPointerCapture(e.pointerId); }; a.onpointermove = e => { if (x !== null && (moved ||= Math.abs(e.clientX - x) > 8)) look(t0 - way() * (e.clientX - x) / 220); }; a.onpointerup = () => { if (x === null) return; x = null; moved ? done(t0) : inside(); }; a.onpointercancel = () => { if (x !== null) { x = null; if (moved) done(t0); } }; // across turns the head, up and down scrolls the page, a tap opens or closes the near side
    state();
  }
  // Inside: seen from the side, the near half of the face opens or closes, and the head stays as it is. From the front it turns to the side first.
  function inside() {
    if (!M) return; cancelAnimationFrame(Mouth3D.gl); const a = turn, side = turn >= Mouth3D.at(2), p = near ?? Mouth3D.gone(turn), to = side ? p > .5 ? 0 : 1 : 1;
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) { if (side) near = to; return look(side ? a : 1); }
    let t1 = null; const go = n => { t1 ??= n; const q = Math.min(1, (n - t1) / (side ? 220 : 600)), e = q * q * (3 - 2 * q); if (side) { near = p + (to - p) * e; look(a); } else look(a + (1 - a) * e); if (q < 1) Mouth3D.gl = requestAnimationFrame(go); }; Mouth3D.gl = requestAnimationFrame(go);
  }
  function texts() { const l = document.documentElement.lang.slice(0, 2), t = TEXT[l] || TEXT.en, c = box.querySelectorAll('#m3 canvas'), label = document.getElementById('mouthView').getAttribute('aria-label') || ''; $('#m3 input').setAttribute('aria-label', t[0]); $('#m3 button').textContent = t[1]; c.forEach(e => e.setAttribute('aria-label', label)); }
  // On a dark page the ground behind dark skin gets a little lighter, so that the profile stays clear and its outline can stay darker than the skin.
  const lift = bg => { const u = bg[1] > .5 ? 0 : Math.max(0, Math.min(1, (tone - .62) / .3)); return bg.map((v, i) => v + ([.29, .33, .37][i] - v) * u); };
  function paint() { if (!M || !on || box.clientHeight < 80) return; const bg = lift(paper()); M[0].turn = one() ? turn : 0; M[0].cut = one() ? near : 0; Mouth3D.natural = document.body.classList.contains('nocol'); for (const m of one() ? [M[0]] : M) if (m.cv.clientWidth > 20) { m.bg = bg; m.signs = signs; m.mix(mix); } }
  function look(t) { if (!M) return; turn = Math.max(0, Math.min(1, t)); if (turn < Mouth3D.at(2)) near = null; /* towards the front the face is always whole */ $('#m3 input').value = turn * 100; $('#m3 button').setAttribute('aria-pressed', (near ?? Mouth3D.gone(turn)) > .5); paint(); }
  function state() { const ready = on && !!M; box.classList.toggle('real', ready); box.classList.toggle('turns', ready && one()); if (ready) { texts(); look(turn); } window.vtlMouth?.repaint(); }
  window.mouth3d = {
    tone(v) { if (v !== tone) { tone = v; M?.forEach(m => m.tone(v)); paint(); } },
    choose(v) { if (v && box.clientHeight > 80 && !asked) load(); if (v !== on) { on = v; state(); } else if (on && M) texts(); },
    // called by mouth.js for every picture. true: the big mouth is drawn, only other pictures are left
    show(names, weights, speaking, air) {
      if (!on) return false; signs = air;
      const o = {}; let sum = 0; const add = (k, w) => { o[k] = (o[k] || 0) + w; sum += w; };
      names.forEach((n, i) => { const w = weights[i]; if (w < .004) return; if (n === '@') { add('rest', w * (1 - speaking)); for (const k in SCHWA) add(k, w * speaking * SCHWA[k]); } else for (const [k, v] of Object.entries(NEAR[n] || {E: 1})) add(k, w * v); });
      // contacts are made fully, also in quick words: lips shut, lip or tongue at the teeth
      for (const k of ['b', 'f', 'th']) if (sum && o[k] > .45 * sum && o[k] < sum) { const q = o[k] / sum, x = Math.min(1, (q - .45) / .37), to = Math.max(q, q + (1 - q) * x * x * (3 - 2 * x)), f = q < 1 ? (1 - to) / (1 - q) : 0; for (const j in o) o[j] *= j === k ? to / q : f; break; }
      if (sum) { for (const k in o) if (o[k] / sum < .004) delete o[k]; sum = Object.values(o).reduce((a, b) => a + b, 0); for (const k in o) o[k] /= sum; mix = o; }
      if (!M) return false; paint(); return true;
    }
  };
  wide.addEventListener('change', state); new ResizeObserver(() => { if (!on || box.clientHeight <= 80) return; if (!asked) load(); else paint(); }).observe(box);
})();
