/* Which marks a word gets, worked out from its letters and sounds alone: English in two schemes, German and French in one.
   This is the only place that knows the schemes. To change one, change this file (and marks.css for how a mark looks).
   Marks in the word lists are ignored, so the lists never need editing.

   vowelMarks(p, breaks, scheme, settings, tag): tag is the language, English if left out; p is a word's pieces, [[letters, sounds, ...], ...], as in the word files and from
   voice/spell.js; breaks are the letter positions of syllable breaks (v.b), if known; scheme is
     'simple'  ¯ ˘ ə where they truly apply, a bracket under letters that belong together (cow, dark, sh), a heart under the irregular
               part that is learned by heart (said, love). The default.
     'full'    "A+": every vowel gets a mark that shows its sound.
   settings is what the reader chose under Advanced settings, simple scheme only: {heart, line}, each 'below', 'above'
   or 'none'. Anything left out uses the defaults below.
   It returns groups: {join, blocks: [{letters, ipa, parts: [{text, mark, quiet}]}]}
     join   Letters that belong together. All of these are drawn as one sign, a square bracket on its side. '' for none.
            'line-below', 'line-above'  simple: consonant letters that make one sound (sh, ng)
            'line'     full: the same, always below
            'pattern-below', 'pattern-above'  simple: a regular vowel pattern (cow, dark)
            'team'     full: a vowel team (boat, rain)
            'scoop'    full: letters that make a sound of their own (cow, dark)
     mark   'long' ¯, 'short' ˘, 'wide' one long ¯ over all the letters, 'weak' ə, 'heart-below' or 'heart-above',
            or the small letters to write on top, such as 'ŭ'. '' for none.
            German: 'bar' a short thick bar below a long vowel, 'point' a point below a short one.
     quiet  a silent letter: faded or slashed.
   A block is what one tap plays. */
(function (root) {
  // ---- Defaults of the simple scheme: 'below', 'above' or 'none' ----
  const HEART = 'below'; // the part learned by heart, as in said
  const LINE = 'below';  // the bracket at letters that belong together, as in cow, dark and ship

  // ---- The scheme ----
  // The sounds that are a letter's own. Only these get ˘ or ¯.
  const SHORT = {a: 'æ', e: 'ɛ', i: 'ɪ', y: 'ɪ', o: 'ɑ', u: 'ʌ'};
  const LONG = {a: 'e ɪ', e: 'i', i: 'a ɪ', y: 'a ɪ', o: 'o ʊ', u: 'u'};
  // What is written on top of a vowel that borrows another letter's sound.
  const BORROWED = {'æ': 'ă', 'ɛ': 'ĕ', 'ɪ': 'ĭ', 'ɑ': 'ŏ', 'ʌ': 'ŭ', 'ɔ': 'aw', 'ʊ': 'ŏŏ', 'e ɪ': 'ā', 'i': 'ē', 'a ɪ': 'ī', 'o ʊ': 'ō', 'u': 'ōō'};
  // Vowel teams, longest first. One sound; the others in the team are quiet.
  const TEAMS = ['aigh', 'eigh', 'ough', 'eau', 'iew', 'eye', 'igh', 'ieu', 'ai', 'au', 'ay', 'ei', 'ey', 'ee', 'ea', 'ie', 'oa', 'oe', 'ow', 'oo', 'ou', 'ue', 'ui', 'ew', 'uy', 'ye', 'eo'];
  // Consonant letters with a line underneath.
  const LINED = ['ng', 'ch', 'sh', 'ck', 'th', 'ph', 'kn', 'mb'];
  // Sounds that always get a scoop, and spellings of "aw" that do.
  const GLIDES = ['a ʊ', 'ɔ ɪ'], AW = ['au', 'aw'];
  // Before r, these letter and sound pairs get a scoop that takes in the r.
  const WITH_R = {a: 'ɑ', o: 'ɔ'};

  // ---- The simple scheme: which spellings are regular. Every other vowel gets a heart. ----
  // Teams and the sounds they regularly have. With a letter's own sound inside, that letter gets ¯ or ˘; otherwise a line.
  const REGULAR = {ai: ['e ɪ'], ay: ['e ɪ'], ei: ['i', 'e ɪ'], ey: ['i'], ee: ['i'], ea: ['i', 'ɛ'], ie: ['i', 'a ɪ'], oa: ['o ʊ'], oe: ['o ʊ'],
    ow: ['o ʊ', 'a ʊ'], ou: ['a ʊ'], oi: ['ɔ ɪ'], oy: ['ɔ ɪ'], oo: ['u', 'ʊ'], ue: ['u'], ui: ['u'], ew: ['u'], au: ['ɔ'], aw: ['ɔ'], ye: ['a ɪ'],
    igh: ['a ɪ'], eigh: ['e ɪ'], ough: ['ɔ'], augh: ['ɔ'], al: ['ɔ']};
  // The same before r: air, near, deer, pier, four, board, door, poor.
  const REGULAR_R = {a: ['ɑ', 'ɛ'], ai: ['ɛ'], e: ['ɪ', 'i', 'ɛ'], ea: ['ɪ', 'i', 'ɛ'], ee: ['ɪ', 'i'], ie: ['ɪ', 'i'], i: ['ɪ'], o: ['ɔ'], oa: ['ɔ'], oo: ['ɔ', 'ʊ'], ou: ['ɔ'], u: ['ʊ']};
  // A stressed e that says ĭ looks the same to the rule as the weak e in "wanted", so these are named.
  const HEART_E = /^(pretty|pretti|engl[ia])/;

  // ---- Helpers ----
  const low = piece => piece[0].toLowerCase();
  const core = sound => sound.replace(/^[jw] /, '').replace(/ ɹ$/, ''); // the vowel, without a glide or an r
  const isWeak = sound => /[əɚɝ]/.test(sound);
  const isVowel = sound => !isWeak(sound) && (core(sound) in BORROWED || GLIDES.includes(core(sound)));
  const own = (letter, sound) => LONG[letter] === sound ? 'long' : SHORT[letter] === sound ? 'short' : null;
  const nextR = (p, k) => { let j = k + 1; while (j < p.length && !p[j][1]) j++; return j < p.length && /^r+$/.test(low(p[j])) && p[j][1] === 'ɹ' ? j : -1; };

  // The mark for one vowel letter with this sound.
  function markFor(letter, sound, p, k) {
    const v = core(sound), quietU = low(p[k]) === 'ou' || k + 1 < p.length && low(p[k + 1]) === 'u' && !p[k + 1][1];
    if (own(letter, v)) return own(letter, v);
    if (letter === 'u' && sound === 'j ʊ') return 'short'; // cure
    if (letter === 'o' && v === 'ɔ' && !quietU) return 'short'; // dog, off: many Americans say a short o
    if (letter === 'e' && v === 'ɪ' && nextR(p, k) < 0) return 'short'; // wanted, before: too many small letters otherwise
    return BORROWED[v] ?? '';
  }
  const quiet = text => [...text].map(c => ({text: c, mark: '', quiet: true}));
  const single = (piece, parts, join = '') => ({join, blocks: [{letters: piece[0], ipa: piece[1], parts}]});

  // The last piece of a scoop that starts at k, or -1.
  function scoop(p, k) {
    const g = low(p[k]), s = p[k][1], v = core(s), withGh = e => p[e + 1] && low(p[e + 1]) === 'gh' && !p[e + 1][1] ? e + 1 : e; // taught, bough
    if (GLIDES.includes(v)) return withGh(k);
    if (v === 'ɔ' && AW.includes(g)) return withGh(k);
    if (v === 'ɔ' && g === 'a' && p[k + 1] && 'uw'.includes(low(p[k + 1])) && !p[k + 1][1]) return withGh(k + 1); // "saw" in two pieces
    if (WITH_R[g[0]] === s && /^[aeiou]+$/.test(g)) return nextR(p, k);
    return -1;
  }
  // The team that starts at k: {end, letters, sound, heard}, or null.
  function team(p, k, starts, breaks) {
    for (const t of TEAMS) {
      let j = k, got = ''; while (j < p.length && got.length < t.length) got += low(p[j++]);
      if (got !== t) continue;
      const pieces = p.slice(k, j), heard = pieces.filter(x => x[1] && x[1] !== 'j'), first = pieces[0];
      if (heard.length !== 1 || !isVowel(heard[0][1])) continue;
      if (breaks.some(b => b > starts[k] && b < starts[k] + t.length)) continue; // where·as, be·yond
      if (t === 'ea' && heard[0][1] === 'æ') continue; // pine·apple
      if (first[1] === 'j' && low(first) === 'y') continue; // yes: a consonant
      if (t === 'eye' && first[1]) continue; // o·beyed
      if ((t === 'ui' || t === 'ue') && !first[1]) continue; // build, guess: the u belongs to the consonant
      if (t[0] === 'u' && !first[1] && k && low(p[k - 1]) === 'g') continue; // guy
      return {end: j, letters: pieces.map(x => x[0]).join(''), sound: pieces.map(x => x[1]).filter(Boolean).join(' '), heard: k + pieces.indexOf(heard[0])};
    }
    return null;
  }
  function teamParts(t, p) {
    const lo = t.letters.toLowerCase(), v = core(t.sound), all = [...t.letters];
    if (lo === 'oo' && (v === 'u' || v === 'ʊ')) return all.map(c => ({text: c, mark: v === 'u' ? 'long' : 'short', quiet: false}));
    if (lo === 'ew' && v === 'u') return [{text: t.letters, mark: 'wide', quiet: false}];
    let at = [...lo].findIndex(c => own(c, v)), mark = at < 0 ? '' : own(lo[at], v);
    if (at < 0) { at = [...lo].findIndex(c => 'aeiouy'.includes(c)); mark = markFor(lo[at], t.sound, p, t.heard); }
    return all.map((c, i) => i === at ? {text: c, mark, quiet: false} : quiet(c)[0]);
  }

  function fullMarks(p, breaks) {
    const groups = [], starts = []; let n = 0; for (const x of p) { starts.push(n); n += x[0].length; }
    for (let k = 0; k < p.length;) {
      const piece = p[k], [letters, sound] = piece, g = low(piece), end = sound ? scoop(p, k) : -1;
      if (end >= k) {
        // Silent letters inside the scoop go with the vowel, so that a tap on them plays it.
        const inside = p.slice(k + 1, end + 1), silent = inside.filter(x => !x[1]), r = inside.find(x => x[1]);
        const blocks = [{letters: letters + silent.map(x => x[0]).join(''), ipa: sound, parts: [{text: letters, mark: '', quiet: false}, ...silent.flatMap(x => quiet(x[0]))]}];
        if (r) blocks.push({letters: r[0], ipa: r[1], parts: [{text: r[0], mark: '', quiet: false}]});
        groups.push({join: 'scoop', blocks}); k = end + 1; continue;
      }
      const t = /^[aeiouy]/.test(g) ? team(p, k, starts, breaks || []) : null;
      if (t) { groups.push({join: 'team', blocks: [{letters: t.letters, ipa: t.sound, parts: teamParts(t, p)}]}); k = t.end; continue; }
      k++;
      if (!sound) { groups.push(single(piece, quiet(letters))); continue; }
      const mark = isWeak(sound) ? 'weak' : isVowel(sound) && /^[aeiouyw]/.test(g) ? markFor(g[0], sound, p, k - 1) : '';
      groups.push(single(piece, [{text: letters, mark, quiet: false}], LINED.includes(g) ? 'line' : mark === 'weak' && TEAMS.includes(g) ? 'team' : ''));
    }
    return groups;
  }

  const anyRInside = (p, k, end) => p.slice(k + 1, end + 1).some(x => x[1]);
  // The next sounded piece is an r, also the ɚ in "care": its index, or -1.
  const anyR = (p, k) => { let j = k + 1; while (j < p.length && !p[j][1]) j++; return j < p.length && (/^r+$/.test(low(p[j])) && /^[ɹɚ]$/.test(p[j][1]) || low(p[j]) === 'ir' && p[j][1] === 'ɚ') ? j : -1; }; // "stair" is a + ir in the list

  /* One vowel of the simple scheme: 'own', 'line' (a regular pattern written with several letters),
     'bare' (regular, but one letter: nothing to join) or 'heart'. */
  function sort(lo, sound, p, k, end, word, breaks, at) {
    const v = core(sound), r = anyR(p, end - 1), next = p[end], before = k ? low(p[k - 1]) : '';
    if (/^w /.test(sound)) return 'heart'; // one, once
    if (lo.length > 1) {
      if ((lo === 'ie' || lo === 'ai') && v === 'ɪ' && r < 0) return 'bare'; // fancied, bargaining
      if (r >= 0 && REGULAR_R[lo]?.includes(v)) return v === 'ɛ' && [...lo].some(c => own(c, v)) ? 'own' : 'line'; // near and deer alike, though the list writes them differently
      if (!REGULAR[lo]?.includes(v)) return 'heart';
      return lo === 'oo' || lo === 'ew' || [...lo].some(c => own(c, v)) ? 'own' : 'line';
    }
    if (lo === 'e' && v === 'i' && r >= 0 && !breaks.includes(at + 1)) return 'line'; // here
    if (own(lo, v) && !(lo === 'e' && v === 'e ɪ')) return 'own';
    if (r >= 0 && REGULAR_R[lo]?.includes(v)) return p[r][1] === 'ɹ' && breaks.includes(at + 1) && lo !== 'o' && lo !== 'a' ? 'bare' : 'line';
    if (lo === 'o' && v === 'ɔ') return 'own'; // dog, off: many Americans say a short o
    if (lo === 'u' && sound === 'j ʊ') return 'bare'; // cure
    if (lo === 'y' && v === 'i') return 'bare'; // happy
    if (lo === 'i' && v === 'i' && next && /^[aeou]/.test(low(next))) return 'bare'; // radio
    if (lo === 'e' && v === 'ɪ') return HEART_E.test(word) && word.indexOf('e') === at ? 'heart' : 'bare'; // wanted, before
    if (lo === 'a' && v === 'ɪ') return 'bare'; // village, delicate
    if (lo === 'a' && v === 'ɔ' && next && /^l/.test(low(next))) return 'line'; // call
    if (lo === 'a' && (v === 'ɔ' || v === 'ɑ') && /^(w|wh|qu|u)$/.test(before === 'h' && !p[k - 1][1] && k > 1 ? low(p[k - 2]) : before)) return 'bare'; // want, water, squash
    return 'heart';
  }

  function simpleMarks(p, breaks, {heart = HEART, line = LINE} = {}) {
    const odd = heart === 'none' ? '' : 'heart-' + heart;
    const word = p.map(low).join(''), groups = []; let n = 0;
    const whole = (letters, ipa, mark = '') => ({letters, ipa, parts: [{text: letters, mark, quiet: false}]});
    const starts = []; let m = 0; for (const x of p) { starts.push(m); m += x[0].length; }
    for (let k = 0; k < p.length;) {
      const piece = p[k], [letters, sound] = piece, g = low(piece); n = starts[k];
      // The spelling of one vowel: a team, a glide with its silent letters, or this piece alone.
      const t = /^[aeiouy]/.test(g) ? team(p, k, starts, breaks) : null, glide = sound ? scoop(p, k) : -1;
      let end = t ? t.end : k + 1, text = t ? t.letters : letters, snd = t ? t.sound : sound;
      if (glide >= end && !anyRInside(p, k, glide)) { end = glide + 1; text = p.slice(k, end).map(x => x[0]).join(''); }
      if (!t && !(sound && isVowel(sound) && /^[aeiouyw]/.test(g))) { // consonants, silent letters, ə
        k++;
        if (!sound) groups.push(single(piece, quiet(letters)));
        else groups.push(single(piece, [{text: letters, mark: g === 'olo' ? odd : isWeak(sound) ? 'weak' : '', quiet: false}], LINED.includes(g) && line !== 'none' ? 'line-' + line : ''));
        continue;
      }
      const lo = text.toLowerCase(), kind = sort(lo, snd, p, k, end, word, breaks, n);
      if (kind === 'own') groups.push({join: '', blocks: [{letters: text, ipa: snd, parts: t ? teamParts(t, p) : [{text, mark: own(lo[0], core(snd)) || 'short', quiet: false}]}]});
      else if (kind === 'heart') groups.push({join: '', blocks: [whole(text, snd, odd)]});
      else if (kind === 'bare') groups.push({join: '', blocks: [whole(text, snd)]});
      else { // a line: it takes in a following r, or the l of "call"
        const blocks = [whole(text, snd)], v = core(snd); let j = anyR(p, end - 1);
        if (j < 0 && lo === 'a' && v === 'ɔ') j = end;
        if (j >= 0) { // silent letters in between go with the vowel
          const between = p.slice(end, j).map(x => x[0]).join(''); blocks[0] = whole(text + between, snd); blocks.push(whole(p[j][0], p[j][1], p[j][1] === 'ɚ' ? 'weak' : '')); end = j + 1;
        }
        groups.push({join: line === 'none' ? '' : 'pattern-' + line, blocks});
      }
      k = end;
    }
    return groups;
  }

  // ---- German and French: accents are spelling, so nothing ever replaces or covers them ----
  // Letters that belong together: any two or more letters with one sound, but not double letters (Mutter, belle), weak endings
  // (Wunder, Vogel) or the l' of l'eau. Double vowels do belong together: See, Haar.
  const FULL = /[aeiouyøœɛɪʊʏɔɑ](?!\u032f)/, VOWEL_LETTER = /^[aeiouyäöüàâéèêëîïôùûœ]/;
  function together(g, sound) {
    const l = g.replace(/^.*'(?=.)|'$/g, '');
    if (l.length < 2 || /[ɐ\u0329]/.test(sound) || /^(ti|ts|dr|ue)$/.test(l)) return false;
    return !/^(.)\1$/.test(l) || VOWEL_LETTER.test(l) || sound === 'j' || l === 'cc' && sound !== 'k';
  }
  function otherMarks(p, breaks, {line = LINE} = {}, tag) {
    const german = /^de/.test(tag), vowels = p.filter(x => FULL.test(x[1])).length;
    return p.map((piece, k) => {
      const [letters, sound] = piece, g = low(piece), vowel = VOWEL_LETTER.test(g.replace(/^.*'(?=.)/, ''));
      if (!sound) return single(piece, quiet(letters));
      let mark = '';
      if (german && g.length === 1 && vowel && FULL.test(sound)) {
        // Long: ie, ee and oh already say so. Short: only where it is the word's one full vowel, since the lists don't know the stress.
        if (sound.includes('ː')) mark = p[k + 1] && low(p[k + 1]) === 'h' && !p[k + 1][1] ? '' : 'bar'; else if (vowels === 1) mark = 'point';
      }
      if (tag === 'fil' && vowel && sound.includes('ː')) mark = 'bar'; // the long beat of a Filipino word
      if (!german && sound === 'ə') mark = 'weak';
      return single(piece, [{text: letters, mark, quiet: false}], line !== 'none' && together(g, sound) ? (vowel ? 'pattern-' : 'line-') + line : '');
    });
  }

  root.vowelMarks = (p, breaks, scheme, settings, tag = 'en') => /^en/.test(tag) ? (scheme === 'full' ? fullMarks : simpleMarks)(p, breaks || [], settings) : otherMarks(p, breaks || [], settings, tag);
  root.vowelMarks.knows = tag => /^(en|de|fr|fil)\b/.test(tag);
})(typeof module === 'object' ? module.exports : window);
