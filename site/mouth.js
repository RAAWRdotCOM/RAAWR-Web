/* Moving mouth view, test version.
   Tongue, palate, teeth and lip opening come from the VocalTractLab JD3 speaker (GPL-3.0).
   Head, nose passage, soft-palate movement, throat, voice box and airflow are drawn by us.
   Same entry points as viewer.js: animateVtl(timings, ms), stopVtlAnimation(), setVtlVoicing(state, note). */
(() => {
  const VOICE_Y = -6.4, WALL = -3, REST = '@';
  const VIEW = {face: [10.2, 7.9, 17.2, 16.4], line: [9.7, 5.8, 14.2, 13.7], anatomy: [9.7, 5.8, 14.6, 13.9]}; // left, top, width, height in model cm
  const THEME = {
    face: [
      {bg: '#e9f3f7', skin: '#c98f68', skin2: '#b57a54', cav: '#5a2530', tongue: '#ea7d8f', tooth: '#fffdf6', tline: '#c9b9a8', ink: '#3a211a', air: '#cdebff', out: '#3d8fc6', voice: '#00857d', hair: '#3a241e', pal: '#e8ab98', pad: '#e8ab98'},
      {bg: '#1f2a33', skin: '#b97f59', skin2: '#a26b48', cav: '#4a1d26', tongue: '#e8778a', tooth: '#fffaf0', tline: '#c9b9a8', ink: '#2a1712', air: '#bfe6ff', out: '#9fd4f7', voice: '#4fe0d0', hair: '#2b1a16', pal: '#e2a08e', pad: '#e2a08e'}],
    line: [
      {bg: '#fbfaf4', skin: '#f3f1ea', cav: '#fbfaf4', tongue: '#e27385', tooth: '#ffffff', tline: '#6f757d', ink: '#2a3038', air: '#2b86c5', out: '#2b86c5', voice: '#007f77', pal: '#cfcabc', pad: '#8a9099'},
      {bg: '#15171a', skin: '#282c32', cav: '#15171a', tongue: '#d96a7c', tooth: '#f6f3ea', tline: '#8b8f96', ink: '#d9dde3', air: '#7cc4f2', out: '#7cc4f2', voice: '#45d6c6', pal: '#59606b', pad: '#8b929c'}],
    anatomy: [
      {bg: '#f7f4ee', skin: '#eebfa6', skin2: '#d99c80', cav: '#4d1c2a', cav2: '#6d2f3e', tongue: '#d9697a', tdk: '#9c3a4e', tooth: '#fffaec', tline: '#a99b84', flesh: '#db968a', ink: '#4a2a26', air: '#d3efff', out: '#2f83bb', voice: '#007f77', pal: '#d68f88', pad: '#d68f88', bone: '#f3e6cb', shelf: '#bf6a70'},
      {bg: '#191b20', skin: '#d9a48a', skin2: '#c28669', cav: '#3a1420', cav2: '#54222f', tongue: '#cf5f6e', tdk: '#8f2f42', tooth: '#fbf4e2', tline: '#a99b84', flesh: '#c97b70', ink: '#f0ddd2', air: '#c8ebff', out: '#8fcdf5', voice: '#4fe0d0', pal: '#c77e78', pad: '#c77e78', bone: '#ecdcbd', shelf: '#a8525c'}]};
  /* Skin tone from 0 to 1, chosen with the round swatch on the picture; null keeps the drawing's own. Skin, then lips. The eye, the tongue and the air stay as they are. */
  const TONES = [[[.96,.80,.72],[.87,.57,.54]],[[.93,.75,.65],[.84,.53,.49]],[[.78,.57,.44],[.71,.43,.38]],[[.60,.41,.31],[.64,.34,.31]],[[.44,.29,.22],[.57,.28,.26]],[[.30,.20,.16],[.52,.24,.23]]];
  let tone = null, natural = false; const rgb = a => `rgb(${a.map(v => Math.round(255 * v))})`, light = h => parseInt(h.slice(3, 5), 16) / 255;
  function toned(v) { const x = Math.max(0, Math.min(1, v)) * (TONES.length - 1), i = Math.min(TONES.length - 2, Math.floor(x)); return TONES[i].map((c, a) => c.map((m, b) => m + (TONES[i + 1][a][b] - m) * (x - i))); }
  function dress(T, style) {
    const [s, l] = toned(tone ?? .4), R = {...T, lip: rgb(l)}; if (tone === null || style === 'line') return R; const day = light(T.bg) > .5;
    R.skin = rgb(s); R.skin2 = rgb(s.map(v => v * .88)); if (style === 'face') R.seam = R.skin; if (s[1] < .4) R.hair = '#140d0b';
    R.rim = rgb(s.map(v => v * .78)); if (s[1] < .5) R.mark = rgb(s.map(v => v * .45)); // the outline is always a little darker than the skin, and so are the lines at eye and ear
    if (!day) { const u = Math.max(0, Math.min(1, (tone - .62) / .3)), to = style === 'face' ? [.27, .37, .43] : [.29, .33, .37]; R.bg = rgb([1, 3, 5].map((k, i) => { const v = parseInt(T.bg.slice(k, k + 2), 16) / 255; return v + (to[i] - v) * u; })); } // on a dark page the ground behind dark skin gets a little lighter instead
    return R;
  }
  const motion = window.vtlMotion = Object.assign({stiffness: 50, leadMs: 40, gapHoldMs: 140, closureBoost: 1.2}, window.vtlMotion || {});
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const views = [], SAMPLES = 12;
  // Place colour, then where its zone starts on the lower and upper edge of the palate (1 = one outline point).
  const ZONES = [[2, 0, 0], [3, .08, 1.65], [4, .62, 2.25], [6, 1.45, 2.75], [7, 3.17, 4.07], [8, 4.75, 5.4]];
  let shapes = null, names = [], index = {}, weights = null, velocity = null, pose = null, run = 0, colors = {}, colorsAt = -1e9;

  // ---- Small geometry helpers. Points are [x, y] in model cm, front of the face at high x. ----
  const lerp = (a, b, t) => a + (b - a) * t, mix = (P, Q, t) => P.map((p, i) => [lerp(p[0], Q[i][0], t), lerp(p[1], Q[i][1], t)]);
  function samples(pts) {
    const out = [], n = pts.length, g = i => pts[Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < SAMPLES; k++) {
      const t = k / SAMPLES, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
      const z = j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([z(0), z(1)]);
    }
    out.push(pts[n - 1]); return out;
  }
  const heightAt = (pts, x) => { // y of a front-to-back line at x
    for (let i = 1; i < pts.length; i++) if (x <= pts[i - 1][0] && x >= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (pts[i - 1][0] - x) / (pts[i - 1][0] - pts[i][0] || 1));
    return null;
  };

  // ---- What moves besides the mouth shape. Each value follows its target without overshoot. ----
  const soft = {velum: [1, 0], voice: [0, 0], throat: [0, 0], mouth: [0, 0], open: [1, 0], nose: [0, 0]};
  const goal = {velum: 1, voice: 0, throat: 0, mouth: 0, open: 1, nose: 0};
  let closeX = 5.7, flow = 0, clock = 0, rates = {velum: 28, voice: 30, air: 26};
  function follow(dt) {
    for (let left = Math.min(600, Math.max(0, dt)) / 1000; left > 1e-6;) {
      const h = Math.min(.004, left); left -= h;
      for (const k in soft) { const s = soft[k], w = rates[k] ?? rates.air; s[1] += (w * w * (goal[k] - s[0]) - 2 * w * s[1]) * h; s[0] += s[1] * h; }
    }
    const moving = Math.max(soft.mouth[0] * soft.open[0], soft.nose[0]);
    if (!still.matches) { flow += dt / 1000 * 5.5 * Math.max(0, Math.min(1, moving)); clock += dt / 1000; }
  }
  const calmNow = () => Object.keys(soft).every(k => Math.abs(soft[k][0] - goal[k]) < .005 && Math.abs(soft[k][1]) < .02);

  // ---- Mouth shape: the same blended spring as viewer.js ----
  function advance(target, dt) {
    const g = index[target] ?? index[REST], w = Math.max(1, +motion.stiffness || 50) * (/closure/.test(target) ? Math.max(1, +motion.closureBoost || 1) : 1);
    for (let left = Math.min(600, Math.max(0, dt)) / 1000; left > 1e-6;) {
      const h = Math.min(.004, left); left -= h;
      for (let i = 0; i < weights.length; i++) { velocity[i] += (w * w * ((i === g ? 1 : 0) - weights[i]) - 2 * w * velocity[i]) * h; weights[i] += velocity[i] * h; }
    }
  }
  const settled = target => { const g = index[target] ?? index[REST]; return weights.every((w, i) => Math.abs(w - (i === g ? 1 : 0)) < .004 && Math.abs(velocity[i]) < .05); };
  function blend() {
    let sum = 0; for (const w of weights) sum += w; if (Math.abs(sum) < 1e-6) { weights[index[REST]] = 1; sum = 1; }
    const v = new Float64Array(64);
    weights.forEach((w, i) => { if (Math.abs(w) > 1e-4) { const p = shapes.poses[names[i]]; for (let k = 0; k < 64; k++) v[k] += p[k] * w / sum; } });
    const pair = (at, n) => Array.from({length: n}, (_, i) => [v[at + 2 * i], v[at + 2 * i + 1]]);
    pose = {tongue: pair(0, 21), dx: v[42], dy: v[43], palate: pair(44, 7), by: v[58], uf: v[59], ty: v[60], lf: v[61], L: [v[62], v[63]]};
    if (pose.ty > pose.by) pose.ty = pose.by = (pose.ty + pose.by) / 2; // closed lips meet, they do not overlap
  }

  // ---- Colours: the reader's selected palette, constant while sounds play ----
  function readColors() {
    natural = document.body.classList.contains('nocol');
    if (performance.now() - colorsAt < 400) return; colorsAt = performance.now();
    const css = getComputedStyle(document.documentElement), fallback = ['#e83c4d', '#f08a4b', '#edab67', '#f7e367', '#c5ef62', '', '#5faecc', '#a56bd3', '#9870d9', '', '#4f02a0'];
    for (let i = 0; i < 11; i++) colors[i] = css.getPropertyValue('--c' + i).trim() || fallback[i];
  }

  // ---- The soft end of the picture ----
  /* A curve just outside the nasal cavity, tighter at the back, then straight down behind the throat. On the face it runs
     over the brow and behind the ear instead. Outside it the picture turns into the page, by the same distance everywhere,
     measured at a right angle to the curve. Made once for each drawing and color, small and stretched, so it costs nothing while the mouth moves. */
  const FADE = {line: .95, face: .95, anatomy: .65}, EDGE = {line: [[11, 4.05], [8.6, 4.3], [6.2, 4.62], [3.6, 4.85], [1, 4.72], [-1.2, 4.12], [-2.6, 3.1], [-3.25, 1.7], [-3.4, 0], [-3.4, -4], [-3.4, -12]],
    face: [[11, 6.75], [8, 6.9], [5, 6.98], [2, 6.95], [-1, 6.7], [-3.6, 5.95], [-5.3, 4.6], [-5.95, 2.7], [-6.05, .5], [-6.05, -4], [-6.05, -12]]};
  EDGE.anatomy = EDGE.line; // its fade is shorter: it ends before the bones of the spine, of which only slivers would show
  function edge(canvas, style) {
    const color = getComputedStyle(document.body).backgroundColor, key = style + color; if (canvas.dataset.made === key) return; canvas.dataset.made = key;
    const [x0, y0, w, h] = VIEW[style], W = canvas.width = 180, H = canvas.height = Math.round(W * h / w), c = canvas.getContext('2d'), line = samples(EDGE[style]);
    const picture = c.createImageData(W, H), page = color.match(/[\d.]+/g);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const x = x0 - (i + .5) * w / W, y = y0 - (j + .5) * h / H; let near = 1e9, side = 0;
      for (let n = 1; n < line.length; n++) {
        const [ax, ay] = line[n - 1], bx = line[n][0] - ax, by = line[n][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by))), px = x - ax - t * bx, py = y - ay - t * by, d = px * px + py * py;
        if (d < near) { near = d; side = px * by - py * bx; }
      }
      const t = side > 0 ? Math.min(1, Math.sqrt(near) / FADE[style]) : 0; picture.data.set([page[0], page[1], page[2], 255 * t * t * (3 - 2 * t)], (j * W + i) * 4);
    }
    c.putImageData(picture, 0, 0);
  }

  // ---- Drawing ----
  function render(view) {
    const {canvas, style} = view, [x0, y0, w, h] = VIEW[style], dark = view.dark ? 1 : 0, T = dress(THEME[style][dark], style);
    const box = canvas.clientWidth, dpr = Math.min(3, Math.max(1, devicePixelRatio || 1)); if (!box) return;
    const W = Math.round(box * dpr), H = Math.round(box * h / w * dpr); if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const S = W / w, k = S / 20, c = canvas.getContext('2d'), X = x => (x0 - x) * S, Y = y => (y0 - y) * S, line = style === 'line', anatomy = style === 'anatomy';
    const {tongue, dx, dy, palate, by, uf, ty, lf, L} = pose, J = (x, y) => [x + dx, y + dy], vel = Math.max(0, Math.min(1, soft.velum[0]));
    c.setTransform(1, 0, 0, 1, 0, 0); c.lineCap = c.lineJoin = 'round'; c.globalAlpha = 1; c.setLineDash([]);
    function trace(p, pts, closed, first = true) {
      const n = pts.length, g = i => closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
      p[first ? 'moveTo' : 'lineTo'](X(pts[0][0]), Y(pts[0][1]));
      for (let i = 0; i < (closed ? n : n - 1); i++) { const a = g(i - 1), b = g(i), d = g(i + 1), e = g(i + 2);
        p.bezierCurveTo(X(b[0] + (d[0] - a[0]) / 6), Y(b[1] + (d[1] - a[1]) / 6), X(d[0] - (e[0] - b[0]) / 6), Y(d[1] - (e[1] - b[1]) / 6), X(d[0]), Y(d[1])); }
      if (closed) p.closePath(); return p;
    }
    // Like trace, for points at uneven distances: each bend leans to its nearer neighbor, so long and short steps meet without folds or ripples.
    function traceUneven(pts) {
      const n = pts.length, at = i => pts[(i + n) % n], far = (u, v) => Math.hypot(v[0] - u[0], v[1] - u[1]) || 1e-6, p = new Path2D();
      const lean = pts.map((b, i) => { const a = at(i - 1), d = at(i + 1), s = far(a, b), t = far(b, d); return [0, 1].map(j => ((b[j] - a[j]) / s * t + (d[j] - b[j]) / t * s) / (s + t)); });
      p.moveTo(X(pts[0][0]), Y(pts[0][1]));
      for (let i = 0; i < n; i++) { const b = pts[i], d = at(i + 1), h = far(b, d) / 3, u = lean[i], v = lean[(i + 1) % n]; p.bezierCurveTo(X(b[0] + u[0] * h), Y(b[1] + u[1] * h), X(d[0] - v[0] * h), Y(d[1] - v[1] * h), X(d[0]), Y(d[1])); }
      p.closePath(); return p;
    }
    const shape = pts => trace(new Path2D(), pts, true), curve = pts => trace(new Path2D(), pts, false);
    const fill = (p, color, alpha = 1) => { c.globalAlpha = alpha; c.fillStyle = color; c.fill(p); c.globalAlpha = 1; };
    const ink = (p, color, width, alpha = 1) => { c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = width * k; c.stroke(p); c.globalAlpha = 1; };
    const outline = p => { if (line) ink(p, T.ink, 1.6); };
    const polygon = pts => { const p = new Path2D(); pts.forEach((q, i) => p[i ? 'lineTo' : 'moveTo'](X(q[0]), Y(q[1]))); p.closePath(); return p; };
    const pill = (x, y, a, b, r) => { const p = new Path2D(); p.roundRect(x, y, a, b, r); return p; };
    const ramp = (a, b, ...at) => { const g = c.createLinearGradient(...at); g.addColorStop(0, a); g.addColorStop(1, b); return g; };

    const place = i => !natural ? colors[i] : i ? T.pal : style === 'line' ? T.skin : T.lip; // letter colors off: natural colors here too, the lips reddish
    c.fillStyle = T.bg; c.fillRect(0, 0, W, H);
    // Voice on: three arcs that leave the neck. The strength travels outward slowly; it is a symbol, not the true speed.
    const voice = Math.max(0, Math.min(1, soft.voice[0]));
    if (voice > .01) for (let i = 0; i < 3; i++) {
      const R = (1.5 + i * .85) * S, wave = still.matches ? 1 : .84 + .16 * Math.cos(clock * 5 - i * 1.5), p = new Path2D(); p.arc(X(1), Y(-6.7), R, Math.PI - .95, Math.PI + .71);
      ink(p, T.voice, [7, 6, 5][i], voice * [1, .75, .5][i] * wave);
    }
    // Head
    const head = new Path2D();
    trace(head, [[6.9, 9.8], [7.3, 8.2], [7.25, 6.9], [6.95, 5.9], [7.25, 4.9], [7.95, 3.6], [8.6, 2.75], [8.65, 2.15], [8.15, 1.72], [7.35, 1.55], [7, 1.1], [uf - .1, by + .85]], false);
    const part = .15 * Math.max(0, Math.min(1, (by - ty) / .3)); // no notch when the lips are closed
    for (const p of [[uf - .7, by + part], [5.5, by + part], [5.5, ty - part], [lf - .7, ty - part]]) head.lineTo(X(p[0]), Y(p[1]));
    trace(head, [[lf - .12, ty - .85], J(6.15, -2.7), J(6.4, -3.5), J(6.25, -4.3), J(5.5, -4.95), [3.8, -5.15 + dy * .5], [2.2, -5.45], [1.25, -6.1], [1.15, -6.8], [.75, -7.8], [.6, -10]], false, false);
    trace(head, [[-6.6, -10], [-6.6, -6], [-7.4, -3.4], [-10, -2], [-13, 3], [-9, 12]], false, false); head.closePath();
    fill(head, anatomy ? ramp(T.skin, T.skin2, 0, 0, W, 0) : T.skin); if (line) ink(head, T.ink, 3.2); else if (T.rim) ink(head, T.rim, 3);
    c.save(); c.clip(head);
    if (style === 'face') {
      fill(shape([[8.2, 9.6], [7, 8.35], [4.6, 7.6], [1.6, 7.2], [-1, 6.6], [-2.2, 5.2], [-2.6, 3.4], [-3.4, 2], [-4.4, .9], [-5, -.9], [-5.6, -2.6], [-7.5, -3.2], [-14, -3], [-14, 10], [2, 12]]), T.hair);
      fill(shape([[-3, 4.9], [-4.4, 5.5], [-5.5, 4.6], [-5.2, 3.1], [-4.4, 2.1], [-3.6, 2.2], [-3.3, 3.3]]), T.skin2);
      ink(curve([[-3.6, 4.5], [-4.5, 4.8], [-4.9, 4.1], [-4.3, 3.3]]), T.mark || T.ink, 2.5, T.mark ? .8 : .4);
      const ex = X(5.55), ey = Y(5.85), oval = (a, b, rx, ry, color, alpha = 1) => { const p = new Path2D(); p.ellipse(ex + a * k, ey + b * k, rx * k, ry * k, 0, 0, 7); fill(p, color, alpha); };
      oval(0, 0, 13, 15, '#fffdf8'); oval(-3, .5, 8.6, 11.5, '#6b4226'); oval(-3.6, 1, 5.4, 7.6, T.ink); oval(-5.6, -4, 3.3, 3.3, '#fff'); oval(-.5, 5, 1.6, 1.6, '#fff', .8);
      const lid = new Path2D(); lid.moveTo(ex - 14 * k, ey - 6 * k); lid.quadraticCurveTo(ex - 3 * k, ey - 21 * k, ex + 13 * k, ey - 6 * k); lid.lineTo(ex + 18 * k, ey - 9 * k); ink(lid, T.mark || T.ink, 3.2);
      ink(curve([[6.35, 7.1], [5.5, 7.45], [4.4, 7.2]]), T.hair, 4, .85);
    }
    if (anatomy) {
      fill(shape([[6.2, 2], [7, 3.2], [5.8, 5], [2, 5.9], [-2, 5], [-3.6, 3], [-3.7, -12], [.3, -12], [.3, -6.3], [1.2, -5.2], J(4.8, -4.4), J(5.9, -3.4), J(5.8, -2), [6.2, 0]]), T.flesh, .8);
      for (let i = 0; i < 6; i++) { const p = pill(X(-4.35) - 6 * k, Y(2.3 - i * 2.05), 42 * k, 34 * k, 9 * k); fill(p, T.bone); ink(p, T.tline, 1.2); }
      const jaw = shape([J(5.15, -2), J(5.65, -2.7), J(5.75, -3.7), J(5.2, -4.25), J(4.6, -3.7), J(4.5, -2.6)]); fill(jaw, T.bone); ink(jaw, T.tline, 1.2);
    }
    // Air spaces: mouth, throat, windpipe and nose
    const oral = shape([[6.3, -.75], [5.2, -.2], [4.7, .25], [4.15, .9], [2.8, 1.8], [.9, 1.5], [-1.6, 1.4], [WALL, 1.2], [WALL, -1], [WALL, -4.2], [-2.75, -5.4], [-2.45, -6.2], [-2.4, -10], [-.55, -10], [-.55, -6.2], [-.65, -5.2], [-.7, -4], [.5, -3], J(4, -2.5), J(5.1, -1.8), J(6.1, -1.25)]);
    const nose = shape([[7.95, 1.78], [7.45, 1.62], [6.7, 1.95], [5.2, 2.12], [2.8, 2.3], [.9, 2.1], [-1.2, 1.9], [-1.7, .4], [WALL, -.6], [WALL, 1.4], [-2.75, 2.7], [-1.6, 3.65], [.8, 4.55], [3.6, 4.75], [6, 4.2], [7.5, 3.1], [8.3, 2.15]]);
    if (line) { ink(oral, T.ink, 3.6, .5); ink(nose, T.ink, 3.6, .5); }
    const hollow = anatomy ? ramp(T.cav2, T.cav, 0, 20 * k, 0, 270 * k) : T.cav; fill(oral, hollow); fill(nose, hollow);
    // Open the space behind the hard palate, so only the soft palate itself is seen there when it is lowered.
    fill(polygon([[1.1, 2.2], [-1.2, 2.3], [-2.4, 2.1], [WALL, 1.6], [WALL, -1.2], [-1.6, .9], [.85, 1.3]]), hollow);
    if (anatomy) {
      for (const s of [[[6.2, 3.2], [4, 3.6], [1.4, 3.4], [.6, 2.9], [2.4, 2.85], [5, 2.7]], [[5.4, 4.25], [3.4, 4.45], [1.6, 4.2], [1.5, 3.85], [3.4, 3.95], [5, 3.8]]]) fill(shape(s), T.shelf);
      for (let i = 0; i < 4; i++) fill(pill(X(-.35) - 5 * k, Y(-7.2 - i * .55), 8 * k, 6 * k, 3 * k), T.bone);
    }
    c.restore();
    if (!line) fill(shape([[-.75, -4.3], [-1.35, -3.55], [-1.75, -3.25], [-1.65, -3.8], [-1.1, -4.9], [-.7, -5.2]]), T.pal);
    if (ty < by) fill(polygon([[uf - .4, by + .05], [5.2, by + .15], [5.2, ty - .2], [lf - .3, ty - .1]]), T.cav);
    // Tongue: the model's upper line, closed underneath by a jaw-following floor
    const root = tongue[20], body = [...tongue.slice(0, 20), [lerp(root[0], -.95 + dx, .5) - .12, lerp(root[1], -3.15 + dy, .5)], J(-.95, -3.15), J(-.6, -4.05), J(.1, -4), J(1.2, -3.75), J(3.3, -3.5), J(4.3, -2.75), J(4.75, -1.9)]
      .filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > .12);
    // Tongue drawn far back or low: run the front edge straight on to the tongue's line, without a dent where the two meet.
    // A deep hollow is the real space under a raised tongue tip, so it stays; in between, a bit of both, so that nothing jumps while the mouth moves.
    let dent = 0; const edge = body.at(-1); while (dent < 6 && (body[dent][0] - edge[0]) * (body[dent + 1][1] - body[dent][1]) < (body[dent][1] - edge[1]) * (body[dent + 1][0] - body[dent][0])) dent++;
    if (dent) { const q = body[dent], u = [q[0] - edge[0], q[1] - edge[1]], far = Math.hypot(...u), deep = Math.max(...body.slice(0, dent).map(p => Math.abs(u[0] * (p[1] - edge[1]) - u[1] * (p[0] - edge[0])) / far)), keepIt = Math.max(0, Math.min(1, (deep - .5) / .2));
      for (let i = 0; i < dent; i++) { const g = (i + 1) / (dent + 1); body[i] = [lerp(edge[0] + u[0] * g, body[i][0], keepIt), lerp(edge[1] + u[1] * g, body[i][1], keepIt)]; } }
    const tonguePath = traceUneven(body);
    fill(tonguePath, anatomy ? ramp(T.tongue, T.tdk, 0, Y(1), 0, Y(-4.2)) : T.tongue); outline(tonguePath);
    if (!line) ink(curve(tongue.slice(2, 17).map(p => [p[0] - .05, p[1] - .28])), '#fff', 4, anatomy ? .28 : .22);
    if (anatomy) for (const d of [.6, 1.3, 2]) ink(curve(tongue.slice(3, 18).map(p => [p[0] * (1 - d * .06), p[1] - d * .75])), T.tdk, 1.5, .35);
    // Hard and soft palate, filled with the place colours. The soft palate lowers for nasal sounds and quiet breathing.
    const front = palate.slice(0, 4), under = [...front, ...mix([[0, palate[4][1] + .04], [-1.2, palate[5][1] + .25], [-2.55, .75], [-2.95, 1]], [[0, 1.12], [-1.05, .55], [-1.75, -.55], [-1.95, -.95]], vel)], tip = under.pop();
    const upper = mix([[.9, 2.05], [-.5, 2.05], [-1.7, 1.95], [-2.5, 1.75], [-2.9, 1.4], [-2.95, 1]], [[.9, 2.05], [-.3, 1.95], [-1.55, 1.25], [-2.2, .1], [-2.15, -.8], [-1.95, -.95]], vel);
    const top = [[5.4, .3], [5.6, 1.6], [4.75, 1.95], [2.8, 2.28], ...upper], U = samples(under), O = samples(top);
    const whole = shape([...under, tip, ...upper.slice(0, -1).reverse(), [2.8, 2.28], [4.6, 2], [5.6, 1.6], [5.4, .3]]); fill(whole, T.pal);
    // The borders sit where the model's tongue touches for each group of sounds, measured as distance along the lower and upper edge.
    ZONES.forEach(([zone, u0, o0], i) => { const [u, o] = i === 1 ? ZONES[0].slice(1) : [u0, o0], [, u1, o1] = ZONES[i + 1] || [0, under.length - 1, top.length - 1], at = v => Math.round(v * SAMPLES);
      const p = polygon([...(u1 > u ? U.slice(at(u), at(u1) + 1) : [U[0]]), ...O.slice(at(o), at(o1) + 1).reverse()]); if (!i) return; // yellow lies inside the next place, see below
      fill(p, place(zone)); ink(p, T.seam || T.pal, 1.5);
      if (i === 1) { // yellow: an eighth of a circle from the contact point to the middle of the rounded upper front edge, and everything in front of it
        const a = U[at(u0)], edge = O.slice(0, at(o1) + 1).filter(w => w[1] > .5), part = w => Math.hypot(w[0], w[1]); let half = edge.slice(1).reduce((n, w, j) => n + part([w[0] - edge[j][0], w[1] - edge[j][1]]), 0) / 2, m = 0;
        while (half > 0 && m < edge.length - 1) { half -= part([edge[m + 1][0] - edge[m][0], edge[m + 1][1] - edge[m][1]]); m++; }
        const e = edge[m], q = new Path2D(), h0 = Math.atan2(e[1] - a[1], e[0] - a[0]) + Math.PI / 8, R = part([e[0] - a[0], e[1] - a[1]]) / 2 / Math.sin(Math.PI / 8);
        c.save(); c.clip(p); q.moveTo(X(a[0]), Y(a[1])); for (let j = 1; j <= 12; j++) { const h = h0 - Math.PI / 48 * j; q.lineTo(X(a[0] + R * (Math.sin(h0) - Math.sin(h))), Y(a[1] + R * (Math.cos(h) - Math.cos(h0)))); } for (const w of [[7, e[1]], [7, a[1] - 2], [a[0], a[1] - 2]]) q.lineTo(X(w[0]), Y(w[1])); q.closePath();
        fill(q, place(ZONES[0][0])); ink(q, T.seam || T.pal, 1.5); c.restore(); } });
    outline(whole);
    // Teeth and lips
    for (const pts of [[[4.72, .25], [4.95, -.3], [5.2, -.68], [5.38, -.66], [5.45, -.1], [5.4, .45], [5.05, .6]], [[0, 0], [.17, -.03], [.2, -.6], [.05, -1.05], [-.3, -1], [-.32, -.55]].map(p => [L[0] + p[0], L[1] + p[1]])]) { const p = shape(pts); fill(p, T.tooth); ink(p, T.tline, 1.4); }
    
    const fv = index['ll-dental-fricative(a)'], low = window.fvLip !== false && !natural && weights[fv] > .5 * weights.reduce((a, w) => a + w, 0) ? 1 : 0; let lips = 0; // f and v: the lower lip meets the upper teeth
    for (const pts of [[[uf - 1.3, by + .85], [uf - 1.3, by + .25], [uf - .8, by], [uf - .3, by + .12], [uf, by + .45], [uf - .12, by + .88], [uf - .55, by + 1.18]], [[lf - 1.12, ty - .28], [lf - .68, ty], [lf - .28, ty - .1], [lf, ty - .45], [lf - .15, ty - .88], [lf - .55, ty - 1.12], [lf - .98, ty - .9]]]) { const p = shape(pts); fill(p, place(lips++ ? low : 0)); line ? ink(p, T.ink, 1.6) : ink(p, tone === null ? T.ink : '#4a1f1c', 1, .5); }
    // Air: up the throat, then through the gap between tongue and palate, or behind the soft palate and out of the nose
    const amount = key => Math.max(0, Math.min(1, soft[key][0]));
    if (amount('throat') > .01) {
      const lips = (by + ty) / 2, gap = x => { const roof = heightAt(U, x) ?? 1, t = heightAt(tongue, x) ?? -1.6; return Math.min(roof - .12, (roof + Math.min(roof, Math.max(t, roof - 2.4))) / 2); };
      const stem = [[-1.45, -9], [-1.45, -6.4], [-2.1, -4.6], [-2.45, -2.6]], split = 3 * SAMPLES;
      const mouthWay = samples([...stem, [Math.min(-2.15, tongue[18][0] - .55), -.6], [-.9, gap(-.9)], [.8, gap(.8)], [2.6, gap(2.6)], [4.05, gap(4.05)], [5.15, lips], [6.6, lips], [9.3, lips - .15]]);
      const noseWay = samples([...stem, [-2.62, -1.2], [-2.6, .9], [-1.4, 2.75], [1.2, 3.25], [4.6, 3.2], [6.8, 2.7], [7.85, 1.85], [8.15, .7], [8.35, -.9]]);
      const dash = (pts, from, to, alpha, color) => { if (alpha < .01 || to <= from) return; let before = 0; const p = new Path2D();
        for (let i = 1; i <= to; i++) { if (i <= from) before += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); else { if (i === from + 1) p.moveTo(X(pts[from][0]), Y(pts[from][1])); p.lineTo(X(pts[i][0]), Y(pts[i][1])); } }
        c.setLineDash([8 * k, 11 * k]); c.lineDashOffset = (before - flow) * S; ink(p, color, 5.5, alpha); c.setLineDash([]); };
      const arrow = (pts, alpha) => { if (alpha < .01) return; const e = pts.at(-1), q = pts.at(-6), n = Math.hypot(e[0] - q[0], e[1] - q[1]), u = [(e[0] - q[0]) / n * .42, (e[1] - q[1]) / n * .42], p = new Path2D(); p.moveTo(X(e[0] - u[0] - u[1]), Y(e[1] - u[1] + u[0])); p.lineTo(X(e[0]), Y(e[1])); p.lineTo(X(e[0] - u[0] + u[1]), Y(e[1] - u[1] - u[0])); ink(p, T.out, 5, alpha); };
      const past = (pts, x, start) => { let i = start; while (i < pts.length - 1 && pts[i][0] < x) i++; return i; };
      const m = amount('mouth'), open = m * amount('open'), n = amount('nose'), stop = past(mouthWay, closeX, split + 8), lip = Math.max(stop, past(mouthWay, lf - .55, split + 8)), nostril = noseWay.findIndex((p, i) => i > split && p[0] > 7.6 && p[1] < 1.7);
      dash(mouthWay, 0, split, amount('throat'), T.air);
      dash(mouthWay, split, stop, m, T.air); dash(mouthWay, stop, lip, open, T.air); dash(mouthWay, lip, mouthWay.length - 1, open, T.out); arrow(mouthWay, open);
      dash(noseWay, split, nostril, n, T.air); dash(noseWay, nostril, noseWay.length - 1, n, T.out); arrow(noseWay, n);
    }
    // Voice box: two pads apart when only breath passes; closed, with the small zigzag bar, when the voice is on
    const vx = X(-1.45), vy = Y(VOICE_Y), slide = voice * 9;
    // The voice box is where "h" is made, so its walls carry that place color, always the same.
    for (const s of [-1, 1]) { const p = pill(vx + (s < 0 ? -35 : 25) * k, vy - 17 * k, 10 * k, 34 * k, 5 * k); fill(p, place(10)); ink(p, T.seam || T.pal, 1.5); }
    if (voice < .99) for (const s of [-1, 1]) fill(pill(vx + (s < 0 ? -24 + slide : 9 - slide) * k, vy - 5 * k, 15 * k, 10 * k, 5 * k), T.pad, 1 - voice);
    if (voice > .01) { const bar = pill(vx - 24 * k, vy - 9 * k, 48 * k, 18 * k, 9 * k); fill(bar, T.voice, voice); c.save(); c.clip(pill(vx - 18 * k, vy - 9 * k, 36 * k, 18 * k, 6 * k));
      const z = new Path2D(), shift = still.matches ? 0 : (clock * 14) % 15; for (let i = -1; i < 4; i++) { const x = vx + (i * 15 - 15 - shift) * k; z.moveTo(x, vy); z.quadraticCurveTo(x + 3.75 * k, vy - 7 * k, x + 7.5 * k, vy); z.quadraticCurveTo(x + 11.25 * k, vy + 7 * k, x + 15 * k, vy); }
      ink(z, T.voice === '#4fe0d0' || T.voice === '#45d6c6' ? '#0c3a37' : '#fff', 3, voice); c.restore(); }
  }
  const paint = () => { if (!pose) return; // the 3D mouth, when chosen, takes the same positions, air and voice
    const real = window.mouth3d?.show(names, weights, soft.throat[0], {velum: soft.velum[0], voice: soft.voice[0], throat: soft.throat[0], mouth: soft.mouth[0], open: soft.open[0], nose: soft.nose[0], flow, clock, closeX, still: still.matches});
    readColors(); views.forEach(v => { if (!real || v.canvas.id !== 'mouthView') render(v); }); };

  // ---- Sounds to targets ----
  function soundInfo(symbol) {
    const clean = String(symbol).replace(/[ˈˌːˑ]/g, ''), f = shapes.phonemes, plain = clean.normalize('NFD').replace(/[\u0325\u030a\u032c\u0303ʰʱʲʷ\u032f\u0329\u031e\u0320\u0308]/g, '').normalize('NFC');
    const e = f[clean] || f[plain] || {shape: REST, voicing: 'unknown'}, marks = clean.normalize('NFD');
    return {...e, voicing: /[\u0325\u030a]/.test(marks) ? 'unvoiced' : /\u032c/.test(marks) ? 'voiced' : e.voicing};
  }
  window.vtlTargetAt = (entries, t) => {
    for (const e of entries) {
      if (t < e.start_ms) return e.start_ms - t <= motion.gapHoldMs ? (e.phases?.[0].shape ?? e.shape) : REST;
      if (t < e.end_ms) { const r = (t - e.start_ms) / (e.end_ms - e.start_ms); return e.phases ? e.phases.findLast(p => r >= p.at).shape : e.shape; }
    }
    return REST;
  };
  // Join spans that nearly touch, then drop those too short to see. This is what keeps fast speech from flickering.
  function spans(entries, test, join, least) {
    const out = [];
    for (const e of entries) if (test(e)) { const last = out.at(-1); if (last && e.start_ms - last[1] <= join) last[1] = e.end_ms; else out.push([e.start_ms, e.end_ms]); }
    return out.filter(s => s[1] - s[0] >= least);
  }
  const PLACE = {'ll-labial-closure(a)': 5.7, 'tt-alveolar-closure(a)': 4.45, 'tt-postalveolar-closure(a)': 3.6, 'tb-velar-closure(a)': -.2};
  window.vtlPlan = timings => {
    const entries = [];
    for (const t of timings) if (t.end_ms > t.start_ms && !/^[ˈˌːˑ]+$/.test(t.phoneme)) entries.push({...t, ...soundInfo(t.phoneme)});
    // The timings leave small gaps between sounds. For the voice and air, let a sound last until the next one starts.
    const cues = entries.map((e, i) => { const next = entries[i + 1]; return next && next.start_ms - e.end_ms < 260 ? {...e, end_ms: Math.max(e.end_ms, next.start_ms)} : e; });
    const flowing = entries.length > 8, join = flowing ? 150 : 45, least = flowing ? 80 : 0;
    return {entries, cues, flowing, voiced: spans(cues, e => e.voicing === 'voiced', join, least), nasal: spans(cues, e => e.manner === 'nasal', 30, flowing ? 45 : 0),
      stops: spans(cues, e => e.manner === 'stop', 0, flowing ? 140 : 0), speaking: spans(cues, () => true, flowing ? 400 : 200, 0)};
  };
  const inside = (list, t) => list.some(s => t >= s[0] && t < s[1]);
  function aim(plan, t) {
    const on = inside(plan.speaking, t), nasal = on && inside(plan.nasal, t), stop = on && !nasal && inside(plan.stops, t);
    goal.voice = on && inside(plan.voiced, t) ? 1 : 0; goal.nose = nasal ? 1 : 0; goal.velum = nasal ? 1 : on ? 0 : goal.velum;
    goal.throat = on ? 1 : 0; goal.mouth = on && !nasal ? 1 : 0; goal.open = stop ? 0 : 1;
    if (soft.throat[0] < .05) soft.open = [goal.open, 0]; // start closed, so no air shows before the first closure
    if (stop) closeX = PLACE[plan.cues.find(e => t < e.end_ms)?.shape] ?? closeX;
  }
  const settle = () => { Object.assign(goal, {voice: 0, nose: 0, throat: 0, mouth: 0, velum: 1}); rates.velum = 9; };

  // clock: where the sound is, in ms, or null while it has not begun. Without one, the time since the call.
  function play(plan, duration, clock) {
    const token = ++run, start = performance.now(); let last = start;
    rates = plan?.flowing ? {velum: 24, voice: 17, air: 15} : {velum: 30, voice: 30, air: 26}; if (!plan) settle();
    const frame = now => {
      if (run !== token) return; const t = clock ? clock(now) : now - start; if (t === null) { last = now; return requestAnimationFrame(frame); }
      const over = !plan || t >= duration;
      if (over) settle(); else aim(plan, t + 60);
      const shape = over ? REST : window.vtlTargetAt(plan.entries, t + (+motion.leadMs || 0));
      advance(shape, now - last); follow(now - last); last = now; blend(); paint();
      if (over && settled(REST) && calmNow()) return; requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  window.animateVtl = (timings, duration, clock) => { if (!shapes || !Array.isArray(timings) || !timings.length) return false; const plan = window.vtlPlan(timings); if (!plan.entries.length) return false; play(plan, duration, clock); return true; };
  window.stopVtlAnimation = () => { if (shapes) play(null, 0); };
  window.setVtlVoicing = () => {}; // the picture now shows the voice; kept so older pages can still call it
  window.vtlMouth = {
    load(data) { shapes = data; names = Object.keys(data.poses); names.forEach((n, i) => index[n] = i); weights = new Float64Array(names.length); velocity = new Float64Array(names.length); weights[index[REST]] = 1; blend(); paint(); },
    show(list) { views.splice(0, views.length, ...list); colorsAt = -1e9; paint(); },
    tone(v) { tone = v; paint(); }, swatch: v => rgb(toned(v ?? .4)[0]),
    edge, ratio: style => VIEW[style][2] / VIEW[style][3], repaint() { colorsAt = -1e9; paint(); },
    // For checks: jump to a moment without the clock.
    seek(timings, ms, step = 16) { ++run; const plan = window.vtlPlan(timings); rates = plan.flowing ? {velum: 24, voice: 17, air: 15} : {velum: 30, voice: 30, air: 26}; for (let t = 0; t <= ms; t += step) { aim(plan, t + 60); advance(window.vtlTargetAt(plan.entries, t + motion.leadMs), step); follow(step); } blend(); paint(); return Object.fromEntries(Object.entries(soft).map(([k, v]) => [k, +v[0].toFixed(2)])); },
    rest() { ++run; weights.fill(0); velocity.fill(0); weights[index[REST]] = 1; for (const k in soft) soft[k] = [k === 'velum' || k === 'open' ? 1 : 0, 0]; blend(); paint(); }
  };
  still.addEventListener('change', paint); addEventListener('resize', paint);
})();
