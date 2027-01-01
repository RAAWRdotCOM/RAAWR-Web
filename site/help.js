/* Three very short lessons without words, behind the "?" at the top right: tap letters, tap the ear, what colors and mouth show.
   Each waits with a hand at the real place in the Reader. Nothing sounds until the learner taps there; then the Reader does what it
   always does. Loaded at the first tap on "?". `api`: {say(b), hear(), hush(), label(element, key), wait} */
const make = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
const HAND = '<path class="skin" d="M9 11V4.6a1.6 1.6 0 0 1 3.2 0V10l5 1.1c1.3.3 2 1.3 1.8 2.600l-.7 4.300c-.3 2.1-1.7 3.5-3.8 3.500h-2.700c-1.3 0-2.4-.5-3.2-1.500L4.7 15.400c-1.2-1.5.7-3.3 2.2-2.200L9 14.700z"/>';
const PICTURES = { letters: `<text x="1" y="13" font-size="13" font-weight="700" fill="currentColor" stroke="none">a</text><g transform="translate(8 7) scale(.7)">${HAND}</g>`,
  mouth: '<path d="M2.5 14c3-3.6 6.5-4.8 9.5-2.8 3-2 6.5-.8 9.5 2.8-3 4.8-6 6.5-9.5 6.500S5.5 18.8 2.5 14zM2.5 14h19"/><g stroke="none"><circle cx="6" cy="5" r="2.2" fill="var(--c0)"/><circle cx="12" cy="4" r="2.2" fill="var(--c3)"/><circle cx="18" cy="5" r="2.2" fill="var(--c6)"/></g>' };

/* Where the mouth drawing has the color of these letters: the middle of that patch on the page, or null. */
function patch(canvas, color) {
  const want = color.match(/[\d.]+/g)?.slice(0, 3).map(Number), {width: w, height: h} = canvas; if (!want || !w || !h) return null;
  let data; try { data = canvas.getContext('2d').getImageData(0, 0, w, h).data; } catch { return null; } if (!data) return null;
  let n = 0, x = 0, y = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && Math.abs(data[i] - want[0]) + Math.abs(data[i + 1] - want[1]) + Math.abs(data[i + 2] - want[2]) < 12) { n++; x += i / 4 % w; y += Math.floor(i / 4 / w); }
  const r = canvas.getBoundingClientRect(); return n < w * h / 4000 ? null : {x: r.left + x / n * r.width / w, y: r.top + y / n * r.height / h};
}

export function open(api) {
  const $ = id => document.getElementById(id), box = make('dialog', 'help'), tabs = make('div', 'tabs'), shut = make('button', 'icon', svg('<path d="M6 6l12 12M18 6L6 18"/>'));
  const hole = make('button', 'hole'), hand = make('span', 'hand', svg(HAND)), ring = make('span', 'ring'), ear = $('hear').querySelector('svg').innerHTML;
  const letters = () => [...$('word').querySelectorAll('.b[data-ipa]')].filter(b => b.dataset.ipa && b.offsetWidth);
  const color = b => getComputedStyle(b.querySelector('.l') || b.querySelector('.g')).color, canvas = $('mouthView'), seen = () => canvas.offsetWidth > 0;
  // The colors of consonants are places in the mouth. The letter for that lesson is one whose color is in the drawing.
  const colored = () => { if (!seen()) return null; const plain = getComputedStyle($('word')).color; for (const b of letters()) { if (color(b) === plain) continue; const at = patch(canvas, color(b)); if (at) return {b, at}; } return null; };
  const all = [['letters', 'help_letters', PICTURES.letters, () => letters().length], ['ear', 'hear_word', ear, () => true], ['mouth', 'help_mouth', PICTURES.mouth, () => !!colored()]].filter(x => x[3]());
  let now = 0, target = null, spot = null, turn = 0;
  const place = () => {
    const r = target.getBoundingClientRect(), pad = 6, w = Math.max(48, r.width + 2 * pad), h = Math.max(48, r.height + 2 * pad), x = r.left + r.width / 2, y = r.top + r.height / 2;
    Object.assign(hole.style, {left: x - w / 2 + 'px', top: y - h / 2 + 'px', width: w + 'px', height: h + 'px', borderRadius: target === $('hear') ? '50%' : '14px'});
    const low = y > innerHeight * .7; hand.classList.toggle('above', low); // at the bottom of the screen the hand comes from above
    Object.assign(hand.style, {left: Math.min(innerWidth - 60, x - 22) + 'px', top: (low ? y - h / 2 - 54 : y + h / 2 - 14) + 'px'});
    ring.hidden = !spot; const size = Math.max(30, Math.min(64, Math.min(canvas.offsetWidth, canvas.offsetHeight) * .13)); if (spot) Object.assign(ring.style, {left: spot.x + 'px', top: spot.y + 'px', borderColor: color(target), width: size + 'px', height: size + 'px', margin: -size / 2 + 'px'});
  };
  const show = i => {
    turn++; api.hush(); now = i; const [name, key] = all[i], c = name === 'mouth' ? colored() : null;
    if (name === 'mouth' && !c) return show(0); // the mouth was still moving
    target = name === 'ear' ? $('hear') : c ? c.b : letters()[0]; spot = c?.at || null; box.dataset.step = name; box.classList.remove('done'); hand.hidden = false;
    [...tabs.children].forEach((b, k) => b.setAttribute('aria-pressed', k === i)); api.label(hole, key); place();
  };
  hole.onclick = async () => {
    const me = ++turn; hand.hidden = true; box.classList.remove('done');
    await (target === $('hear') ? api.hear() : api.say(target)); if (me !== turn) return;
    all[now].seen = true; tabs.children[now].classList.add('seen'); box.classList.add('done'); hand.hidden = false;
  };
  all.forEach(([name, key, picture], i) => { const b = make('button', 'icon', svg(picture)); b.type = 'button'; b.dataset.step = name; api.label(b, key); b.onclick = () => show(i); tabs.append(b); });
  for (const b of [shut, hole]) b.type = 'button'; api.label(shut, 'close'); api.label(box, 'help'); shut.onclick = () => box.close();
  const top = make('div', 'top'); top.append(tabs, shut); box.append(hole, ring, hand, top); document.body.append(box);
  addEventListener('resize', place); box.onclose = () => { turn++; removeEventListener('resize', place); api.hush(); box.remove(); $('help').focus({preventScroll: true}); };
  box.showModal(); show(0); hole.focus({preventScroll: true});
}
