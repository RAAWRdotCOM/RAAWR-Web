// From words to the symbols a Piper voice reads. No browser parts here, so tests can run it in Node.
import {say} from './letters.js';

const has = (o, k) => !!o && Object.hasOwn(o, k);

const VOWEL = /[aeiouyæøœɐɑɒɔəɚɛɜɪʊʌʏ]/, nfd = s => s.normalize('NFD');
const key = w => w.normalize('NFC').replace(/\u2019/g, "'").replace(/[\u200c\u200d]/g, '').toLowerCase();

// ---- Numbers up to 999,999, written as words ----
const DE = 'null ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn'.split(' ');
const DE10 = '  zwanzig dreißig vierzig fünfzig sechzig siebzig achtzig neunzig'.split(' ');
function german(n, last = true) {
  if (n === 1) return last ? 'eins' : 'ein';
  if (n < 20) return DE[n];
  if (n < 100) return (n % 10 ? DE[n % 10] + 'und' : '') + DE10[n / 10 | 0];
  if (n < 1000) return DE[n / 100 | 0] + 'hundert' + (n % 100 ? german(n % 100, last) : '');
  return german(n / 1000 | 0, false) + 'tausend' + (n % 1000 ? german(n % 1000, last) : '');
}
const FR = 'zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize'.split(' ');
const FR10 = '  vingt trente quarante cinquante soixante soixante quatre-vingt quatre-vingt'.split(' ');
function french(n) {
  if (n < 17) return FR[n];
  if (n < 20) return 'dix ' + FR[n - 10];
  if (n < 100) { const t = n / 10 | 0, r = t === 7 || t === 9 ? n - (t - 1) * 10 : n % 10; return FR10[t] + (r ? (r === 1 || r === 11) && t < 8 ? ' et ' : ' ' : '') + (r ? french(r) : ''); }
  if (n < 1000) return (n < 200 ? '' : FR[n / 100 | 0] + ' ') + 'cent' + (n % 100 ? ' ' + french(n % 100) : '');
  return (n < 2000 ? '' : french(n / 1000 | 0) + ' ') + 'mille' + (n % 1000 ? ' ' + french(n % 1000) : '');
}
const EN = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const EN10 = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function english(n) {
  if (n < 20) return EN[n];
  if (n < 100) return EN10[n / 10 | 0] + (n % 10 ? ' ' + EN[n % 10] : '');
  if (n < 1000) return EN[n / 100 | 0] + ' hundred' + (n % 100 ? ' ' + english(n % 100) : '');
  return english(n / 1000 | 0) + ' thousand' + (n % 1000 ? ' ' + english(n % 1000) : '');
}
// 1999 and 2026 are read as years.
const year = n => (n > 1099 && n < 2000 || n > 2009 && n < 2100) && n % 100 ? english(n / 100 | 0) + (n % 100 < 10 ? ' oh ' : ' ') + english(n % 100) : english(n);
const NUMBER = {en: year, de: n => n > 1099 && n < 2000 && n % 1000 >= 100 ? german(n / 100 | 0, false) + 'hundert' + (n % 100 ? german(n % 100) : '') : german(n), fr: french};
const COUNT = {en: english, de: german, fr: french};
const MILLION = {en: n => [english(n), 'million'], de: n => n === 1 ? ['eine', 'million'] : [german(n), 'millionen'], fr: n => n === 1 ? ['un', 'million'] : [french(n), 'millions']};
const POINT = {en: 'point', de: 'komma', fr: 'virgule'}, NTH = {one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth'};
export function numberWords(tag, text) {
  const plain = text.replace(tag === 'en' ? /,(?=\d{3}(\D|$))/g : /[.\u202f\u00a0](?=\d{3}(\D|$))/g, ''), n = Number(plain); // 12,000 or 12.000 or 12 000
  // 1999 can be a year, but 1,999 is a count.
  const cut = x => x.replace(/-/g, ' ').split(' '), small = m => cut((plain === text ? NUMBER : COUNT)[tag](m));
  if (/^\d+$/.test(plain) && n < 1e6) return small(n);
  if (/^\d+$/.test(plain) && n < 1e9) return [...MILLION[tag](n / 1e6 | 0).flatMap(cut), ...n % 1e6 ? small(n % 1e6) : []];
  const parts = plain.match(tag === 'en' ? /^(\d+)\.(\d+)$/ : /^(\d+),(\d+)$/), digits = x => [...x].filter(c => /\d/.test(c)).flatMap(c => small(Number(c)));
  return parts && Number(parts[1]) < 1e6 ? [...small(Number(parts[1])), POINT[tag], ...digits(parts[2])] : digits(text);
}
// ½ and 1/2, times, dates, "1er", "3." before a month
const PARTS = {'½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3'};
const PART = {
  en: {'1/2': ['a half', 'one half'], '1/4': ['a quarter', 'one quarter'], '3/4': ['three quarters', 'three quarters'], '1/3': ['a third', 'one third'], '2/3': ['two thirds', 'two thirds']},
  de: {'1/2': ['ein halb', 'ein halb'], '1/4': ['ein viertel', 'ein viertel'], '3/4': ['drei viertel', 'drei viertel'], '1/3': ['ein drittel', 'ein drittel'], '2/3': ['zwei drittel', 'zwei drittel']},
  fr: {'1/2': ['demi', 'un demi'], '1/4': ['un quart', 'un quart'], '3/4': ['trois quarts', 'trois quarts'], '1/3': ['un tiers', 'un tiers'], '2/3': ['deux tiers', 'deux tiers']}};
const AND = {en: 'and', de: '', fr: 'et'};
const MONTHS = {de: 'januar februar märz april mai juni juli august september oktober november dezember'.split(' '), fr: 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split(' ')};
const nthDe = (n, end) => ({1: 'erst', 3: 'dritt', 7: 'siebt', 8: 'acht'}[n] ?? german(n, false) + (n < 20 ? 't' : 'st')) + end;
function nthFr(n, she) { if (n === 1) return [she ? 'première' : 'premier']; const all = french(n).replace(/-/g, ' ').split(' '), last = all.pop(); return [...all, last === 'cinq' ? 'cinquième' : last === 'neuf' ? 'neuvième' : last.replace(/e$|(?<=vingt|cent)s$/, '') + 'ième']; }
// A written word with a number in it, as words: 12, 3.5, 3:45, 3½, 1st, 5-year-old. day: German "3." before a month, and how it ends.
export function numberSay(tag, word, day) {
  if (!NUMBER[tag]) return []; const w = key(word), nth = tag === 'en' && w.match(/^(\d[\d,]*)(st|nd|rd|th)$/), cut = x => x.replace(/-/g, ' ').split(' ').filter(Boolean), small = n => cut(COUNT[tag](Number(n))); let m;
  if (nth) { const all = numberWords(tag, nth[1]), last = all.pop(); return [...all, NTH[last] ?? last.replace(/y$/, 'ie') + 'th']; }
  if (tag === 'fr' && (m = w.match(/^(\d{1,3})(er|re|ère|e|ème|eme|è)$/))) return nthFr(Number(m[1]), /re$/.test(m[2]));
  if (tag === 'de' && day && /^\d{1,2}$/.test(w)) return [nthDe(Number(w), day)];
  if (m = w.match(/^(\d*)([½¼¾⅓⅔])$/u)) return m[1] ? [...numberWords(tag, m[1]), ...cut(AND[tag] + ' ' + PART[tag][PARTS[m[2]]][0])] : cut(PART[tag][PARTS[m[2]]][1]);
  if (has(PART[tag], w)) return cut(PART[tag][w][1]);
  if (tag === 'de' && (m = w.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/)) && m[2] > 0 && m[2] < 13) return [nthDe(Number(m[1]), day || 'er'), nthDe(Number(m[2]), day || 'er'), ...m[3] ? cut(NUMBER.de(Number(m[3]))) : []];
  if (tag === 'fr' && (m = w.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/)) && m[2] > 0 && m[2] < 13) return [...Number(m[1]) === 1 ? ['premier'] : small(m[1]), MONTHS.fr[m[2] - 1], ...small(m[3])];
  if (m = w.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)) return [...small(m[1]), ...small(m[2]), ...cut(NUMBER[tag](Number(m[3])))];
  if ((m = w.match(tag === 'fr' ? /^(\d{1,2})(?::|\s?h\s?)(\d\d)?$/ : tag === 'de' ? /^(\d{1,2})[:.](\d\d)$/ : /^(\d{1,2}):(\d\d)$/)) && m[1] < 25 && (m[2] ?? 0) < 60) {
    const h = small(m[1]), late = Number(m[2] ?? 0);
    if (tag === 'en') return [...h, ...!late ? m[1] > 12 ? ['hundred'] : ["o'clock"] : late < 10 ? ['oh', ...small(late)] : small(late)];
    if (tag === 'de') return [...m[1] === '1' ? ['ein'] : h, ...day === 'uhr' ? [] : ['uhr'], ...late ? small(late) : []];
    return [...h.slice(0, -1), h.at(-1) === 'un' ? 'une' : h.at(-1), Number(m[1]) < 2 ? 'heure' : 'heures', ...late ? small(late) : []];
  }
  return w.split(/(\d[\d.,\u202f\u00a0]*\d|\d)/).filter(x => /[\p{L}\d]/u.test(x)).flatMap(x => /\d/.test(x) ? numberWords(tag, x) : x.split(/[^\p{L}\p{M}']+/u).filter(Boolean));
}
// Signs that touch a number: one of them, more of them.
const SIGN = {
  en: {'$': ['dollar', 'dollars'], '€': ['euro', 'euros'], '£': ['pound', 'pounds'], '%': ['percent', 'percent'], '°': ['degree', 'degrees'], '−': 'minus', '+': 'plus', c: 'celsius', f: 'fahrenheit'},
  de: {'$': ['dollar', 'dollar'], '€': ['euro', 'euro'], '£': ['pfund', 'pfund'], '%': ['prozent', 'prozent'], '°': ['grad', 'grad'], '−': 'minus', '+': 'plus', c: 'celsius', f: 'fahrenheit'},
  fr: {'$': ['dollar', 'dollars'], '€': ['euro', 'euros'], '£': ['livre', 'livres'], '%': ['pour cent', 'pour cent'], '°': ['degré', 'degrés'], '−': 'moins', '+': 'plus', c: 'celsius', f: 'fahrenheit'}};
// "im 19. Jahrhundert": what is counted, by its gender. The ending is the one after "das" or without an article.
const NTH_DE = [[/^(jahrhunderts?|jahrtausends?|jahrzehnts?|kapitels?|mal|lebensjahr(es)?|schuljahr(es)?|semesters?)$/, 'es', /^das$/], [/^(stock|stocks|platz|platzes|geburtstags?|tag|tages|weltkriegs?|versuch|versuchs|teil|teils|rang)$/, 'er', /^der$/], [/^(klasse|woche|etage|runde|stelle|stunde|seite|reihe|auflage)$/, 'e', /^die$/]];
const MONTH = /^(januar|jänner|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)$/;
/* How the numbers of a text are said. tokens: [{pre, w, post}] in order. Every token with a digit gets say, a list of words.
   A sign beside the number is said too: $5, 5 €, 20 %, 20°C, −5. */
export function sayNumbers(tag, tokens) {
  const signs = SIGN[tag]; if (!signs) { for (const t of tokens) if (/\d/.test(t.w)) t.say = []; return; }
  tokens.forEach((t, i) => {
    if (!/[\d½¼¾⅓⅔]/.test(t.w)) return;
    const next = tokens[i + 1], before = key(tokens[i - 1]?.w || ''); let w = t.w, day;
    const heat = w.match(/^(.*\d)\s?°\s?([CF])$/); if (heat) w = heat[1];
    if (tag === 'de') {
      const dative = /^(am|vom|zum|beim|dem|den|bis|ab|seit)$/.test(before), article = /^(der|die|das)$/.test(before);
      const dated = /^\d{1,2}$/.test(w) && t.post.startsWith('.') && next && MONTH.test(key(next.w)), date = /^\d{1,2}\.\d{1,2}(\.\d{4})?$/.test(w) && (/\.\d{4}$/.test(w) || t.post.startsWith('.'));
      if (dated || date) day = dative ? 'en' : article ? 'e' : 'er'; else if (next && key(next.w) === 'uhr') day = 'uhr';
      else if (/^\d{1,2}$/.test(w) && t.post.startsWith('.') && next) for (const [noun, bare, the] of NTH_DE) if (noun.test(key(next.w))) day = the.test(before) ? 'e' : /^(im|am|vom|zum|zur|beim|dem|den|der|des|einem|einer|eines|jedem|jeder|diesem|dieser)$/.test(before) ? 'en' : bare === 'er' && before === 'einen' ? 'en' : bare;
      if (date && !/\d{4}$/.test(w)) w += '.';
    }
    const said = numberSay(tag, w, day), one = /^1$/.test(w) ? 0 : 1, all = x => x.split(' ');
    const left = t.pre.match(/[$€£]$|[−+]$|(?:^|[(„"“«])-$/)?.[0]?.at(-1), right = t.post.match(/^[\u00a0\u202f]?([$€£%°])/)?.[1];
    if (heat) said.push(...all(signs['°'][one]), signs[heat[2].toLowerCase()]);
    if (/[−+-]/.test(left || '')) said.unshift(signs[left === '+' ? '+' : '−']);
    const money = /^(m|b|tr)illi(on|onen|ons|arden?|ards?)$/.test(key(next?.w || '')) ? null : /[$€£]/.test(left || '') ? left : right; // "$3 million": the dollars would come too early
    if (money) {
      const cents = /[$€£]/.test(money) && w.match(tag === 'en' ? /^([\d,]+)\.(\d\d)$/ : /^([\d.\u202f\u00a0]+),(\d\d)$/);
      if (cents) said.splice(0, said.length, ...numberWords(tag, cents[1]), signs[money][Number(cents[1]) === 1 ? 0 : 1], ...Number(cents[2]) ? numberWords(tag, String(Number(cents[2]))) : []);
      else said.push(...all(signs[money][one]));
    }
    if (tag === 'de' && one === 0 && said.length > 1 && said[0] === 'eins') said[0] = 'ein';
    t.say = said;
    if (tag === 'fr' && next && /^\d{1,2}$/.test(w) && next.w === 'h' && Number(w) < 25) { next.say = [Number(w) < 2 ? 'heure' : 'heures']; if (one === 0) t.say = ['une']; } // "9 h 30"
  });
}
// The names of the letters, for "U.S." and "e.g.", as the page writes sounds; ABC has the English ones for the voice, with their stress.
const NAMES = Object.fromEntries(Object.entries({
  en: 'a:e ɪ|b:b i|c:s i|d:d i|e:i|f:ɛ f|g:d͡ʒ i|h:e ɪ t͡ʃ|i:a ɪ|j:d͡ʒ e ɪ|k:k e ɪ|l:ɛ l|m:ɛ m|n:ɛ n|o:o ʊ|p:p i|q:k j u|r:ɑ ɹ|s:ɛ s|t:t i|u:j u|v:v i|w:d ʌ b ə l j u|x:ɛ k s|y:w a ɪ|z:z i',
  de: 'a:aː|b:b eː|c:t͡s eː|d:d eː|e:eː|f:ɛ f|g:ɡ eː|h:h aː|i:iː|j:j ɔ t|k:k aː|l:ɛ l|m:ɛ m|n:ɛ n|o:oː|p:p eː|q:k uː|r:ɛ ʁ|s:ɛ s|t:t eː|u:uː|v:f a ʊ̯|w:v eː|x:ɪ k s|y:ʏ p s i l ɔ n|z:t͡s ɛ t',
  fr: 'a:a|b:b e|c:s e|d:d e|e:ə|f:ɛ f|g:ʒ e|h:a ʃ|i:i|j:ʒ i|k:k a|l:ɛ l|m:ɛ m|n:ɛ n|o:o|p:p e|q:k y|r:ɛ ʁ|s:ɛ s|t:t e|u:y|v:v e|w:d u b l ə v e|x:i k s|y:i ɡ ʁ ɛ k|z:z ɛ d'
}).map(([tag, x]) => [tag, Object.fromEntries(x.split('|').map(y => y.split(':')))]));
// German abbreviations are said in full.
const FULL_DE = {'z.b': 'zum beispiel', 'd.h': 'das heißt', 'u.a': 'unter anderem', 'u.s.w': 'und so weiter', 'o.ä': 'oder ähnliches', 'z.t': 'zum teil', 'v.a': 'vor allem', 's.o': 'siehe oben', 's.u': 'siehe unten', 'i.d.r': 'in der regel'};
const DOTTED = /^\p{L}(\.\p{L})+$/u;
export const sayShort = (tag, word) => tag === 'de' && has(FULL_DE, key(word).replace(/\s/g, '')) ? FULL_DE[key(word).replace(/\s/g, '')].split(' ') : null;
const ABC = Object.fromEntries('a ˈeɪ|b bˈiː|c sˈiː|d dˈiː|e ˈiː|f ˈɛf|g dʒˈiː|h ˈeɪtʃ|i ˈaɪ|j dʒˈeɪ|k kˈeɪ|l ˈɛl|m ˈɛm|n ˈɛn|o ˈoʊ|p pˈiː|q kjˈuː|r ˈɑːɹ|s ˈɛs|t tˈiː|u jˈuː|v vˈiː|w dˈʌbəljˌuː|x ˈɛks|y wˈaɪ|z zˈiː'.split('|').map(x => x.split(' ')));

// ---- The page's IPA to the voice's symbols, with the stress the page leaves out ----
const GERMAN = {'aː': 'ɑː', 'ɐ': 'ɜ', 'ɐ̯': 'ɾ', 'ʁ': 'r', 'ʀ': 'r', 'χ': 'x', 'ʏ̯': 'ø', 'ɛ̯': 'ɪ', 'l̩': 'əl', 'n̩': 'ən', 'm̩': 'əm', 'ŋ̩': 'ən', 'i̯': 'j', 'o': 'oː', 'e': 'eː', 'i': 'iː', 'u': 'uː', 'y': 'yː', 'ø': 'øː', 'ɔ̃': 'ɔŋ', 'ɑ̃': 'ɑŋ', 'ã': 'ɑŋ', 'ãː': 'ɑŋ'};
const FRENCH = {'ɥ': 'y', 'ɲ': 'nj', 'ɑ': 'a'};
const bare = s => s.replace(/[\u0361\u035c\u032f\u0325\u030a\u0329\u0320ʰ]/g, '');
function stressed(sounds, at) { let n = -1; return sounds.map(s => VOWEL.test(s[0]) && ++n === at ? 'ˈ' + s : s).join(''); }
const FULL = s => VOWEL.test(s[0]) && !/^[əɜɾ]/.test(s);
function germanStress(word, vowels) {
  const n = vowels.length; if (n < 2) return 0;
  if (/(ieren|iere|iert|ierst|ierte|ierten)$/.test(word)) return Math.max(0, n - (/(iert|ierst)$/.test(word) ? 1 : 2));
  if (/(tion|sion|tät|enz|anz|ist|ment|ei|eur|ell|al|ant|ent)$/.test(word) && n > 2 && !/(heit|keit|lei)$/.test(word)) return n - 1;
  if (/(tionen|sionen|täten|isten|enten|anten)$/.test(word) && n > 3) return n - 2;
  if (/^(be|ge|er|ver|zer|ent|emp)[^aeiouäöüy]*[aeiouäöüy]/.test(word) && !/^(gegen|geben|gestern|erst|erd|ernst|erb|beste|besser|beide|bett|gern|gelb|geld|berg|beten|ente|engl)/.test(word) && FULL(vowels[1])) return 1;
  // "Tomate", "Karotte", "Schokolade": loan words with these endings stress the vowel before the last.
  if (n > 2 && /(ade|ette|otte|affe|mate|nate|rakete|pete|one|ane|[^e]ine|anie)n?$/.test(word) && !/(kette|wette|monate|heirate|badeb?)n?$/.test(word) && FULL(vowels[n - (/anien?$/.test(word) ? 1 : 2)])) return n - (/anien?$/.test(word) ? 1 : 2);
  const first = vowels.findIndex(FULL); return Math.max(0, first);
}
// The rules of src/engine/voice_spelling.py. The English model marks the stress itself.
function englishIpa(ipa, word = '') {
  let s = nfd(ipa).replace(/[\u032f\u0361ː\s_∅]/g, '').replace(/ɝ/g, 'ɜ').replace(/ɜɹ/g, 'ɜ').replace(/o(?=[ˈˌ]?[ɪɹ])/g, 'ɔ').replace(/əɹ(?![ˈˌ]?[aeiouæɑɔəɛɪʊʌɜ])/g, 'ɚ').replace(/([ɚɜ])(?=[ˈˌ]?[aeiouæɑɔəɛɪʊʌɜɚ])/g, '$1ɹ');
  if (/(e[sd]|['’]s)$/i.test(word)) s = s.replace(/([szʃʒ])[ɪə]z$/, '$1ᵻz').replace(/([td])[ɪə]d$/, '$1ᵻd'); // "houses", "wanted": see voice_spelling.py
  s = s.replace(/[ɑɜu]/g, '$&ː').replace(/ɔ(?!ɪ)|ɔ(?=ɪŋ)/g, 'ɔː'); const many = (s.match(/aɪ|aʊ|eɪ|oʊ|ɔɪ|[aeiouæɑɔəɛɪʊʌɜɚɐ]/g) || []).length > 1;
  return many && !s.endsWith('ˈi') ? s.replace(/i(?!$)/g, 'iː') : s.replace(/i/g, 'iː');
}
const TWO = {'eɪ': 'e ɪ', 'aɪ': 'a ɪ', 'oʊ': 'o ʊ', 'aʊ': 'a ʊ', 'ɔɪ': 'ɔ ɪ', 'tʃ': 't͡ʃ', 'dʒ': 'd͡ʒ'};
// The word list's own way to write a sound, and its vowel mark: l long, s short, e weak.
function shown([letters, ipa]) {
  const s = ipa.replace(/[ˈˌ]/g, '').split(' ').map(x => TWO[x] ?? x).join(' '), vowel = s.match(/[æɛɪɑɔʌʊəɚɝ]/);
  const mark = /^(i|u|j u|a ɪ|e ɪ|o ʊ)$/.test(s) ? 'l' : /^(a ʊ|ɔ ɪ)$/.test(s) || !vowel ? '' : 'əɚɝ'.includes(vowel[0]) ? 'e' : /[aeiouyw]/.test(nfd(letters)) ? 's' : '';
  return mark ? [letters, s, mark] : [letters, s];
}
export function fromIpa(tag, ipa, word) {
  if (tag === 'en') return englishIpa(ipa, word);
  const map = tag === 'de' ? GERMAN : FRENCH;
  const sounds = nfd(ipa).split(/\s+/).filter(Boolean).map(s => bare(map[s.normalize('NFC')] ?? map[s] ?? s));
  // Two parts of one gliding vowel count once.
  const heads = []; sounds.forEach((s, i) => { const glide = tag === 'de' && /^(ɪ|ʊ|ø|ɾ|j)$/.test(s) && i && /^(a|ɔ|ɛ|ʊ)$/.test(sounds[i - 1]); if (VOWEL.test(s[0]) && !glide) heads.push(i); });
  if (!heads.length) return sounds.join('');
  let h = tag === 'de' ? germanStress(word, heads.map(i => sounds[i])) : heads.length - 1;
  if (tag === 'fr' && h && sounds[heads[h]] === 'ə') h--;
  return sounds.map((s, i) => i === heads[h] ? 'ˈ' + s : s).join('');
}

// ---- Nepali: from the letters to the symbols its voice learned (those of eSpeak NG, which cannot run here) ----
const NE = Object.fromEntries('क k|ख kʰ|ग ɡ|घ ɡʰ|ङ ŋ|च c|छ cʰ|ज ɟ|झ ɟʰ|ञ ɲ|ट ʈ|ठ ʈʰ|ड ɖ|ढ ɖʰ|ण ɳ|त t|थ tʰ|द d|ध dʰ|न n|प p|फ pʰ|ब b|भ bʰ|म m|य j|र ɾ|ल l|व w|श ʃ|ष ʂ|स s|ह h|ळ l|क़ k|ख़ kʰ|ग़ ɡ|ज़ z|ड़ r|ढ़ rʰ|फ़ f|अ ə|आ aː|इ ɪ|ई ɪː|उ ʊ|ऊ ʊː|ऋ ɾɪ|ए eː|ऐ ɛː|ओ oː|औ ɔː|ऑ ɔː|ा aː|ि ɪ|ी ɪː|ु u|ू uː|ृ ɾɪ|े eː|ै ɛː|ो oː|ौ ɔː|ॉ ɔː'.split('|').map(x => x.split(' ')).map(([c, s]) => [c.normalize('NFD'), s]));
export function nepali(word) {
  const L = word.normalize('NFD').replace(/[\u200c\u200d]/g, '').match(/[\u0900-\u097f]\u093c?/g) || [], parts = []; let open = []; // open: consonants before the next vowel
  const vowel = s => { parts.push({on: open, v: s, end: []}); open = []; }, sign = c => /^[\u093e-\u094c]/.test(c);
  L.forEach((c, i) => {
    const s = NE[c], next = L[i + 1] || '', last = parts.at(-1);
    if (/^[\u0915-\u0939\u0958-\u095f]/.test(c) && s) {
      open.push(s); if (next === '\u094d' || sign(next)) return;
      // A last consonant alone has no vowel, but these letters keep theirs.
      if (i === L.length - 1 && last && !(L[i - 1] === '\u094d' ? c === 'व' : !'कमरयवह'.includes(c))) return vowel('ə');
      if (i < L.length - 1 || !last) vowel('ə');
    } else if (s) vowel(s);
    else if (c === '\u0901' && last) last.v = last.v.replace('ː', '').replace('ə', 'ʌ') + '\u0303';
    else if (c === '\u0902' && last) { const n = NE[next] || ''; open.push(/^[kɡ]/.test(n) ? 'ŋ' : /^[cɟ]/.test(n) ? 'ɲ' : /^[ʈɖ]/.test(n) ? 'ɳ' : /^[pbm]/.test(n) ? 'm' : 'n'); }
    else if (c === '\u0903') open.push('h');
  });
  if (!parts.length) return open.join('');
  parts.at(-1).end = open; if (/.नु$/.test(word) && !/[\u0915-\u0939उ]नु$/.test(word)) parts.push({on: ['ʲ'], v: 'u', end: []}); // the voice's own way to say this verb ending
  parts.forEach((p, i) => { // sounds between two vowels: all but the last close the syllable before
    if (i && p.on.length > 1) parts[i - 1].end = p.on.splice(0, p.on.length - 1);
  });
  const end = parts.length - 1, last = parts[end], heavy = p => /ː|\u0303/.test(p.v) || p.end.length > 0;
  let main = 0; for (let i = 0; i < end; i++) if (heavy(parts[i])) main = i;
  if (end && (/ː|\u0303/.test(last.v) ? last.end.length : last.end.length > 1)) main = end; else if (main < end && /\u0303/.test(parts[main].v)) main++;
  const second = new Set(); for (let i = main - 2; i >= 0; i -= 2) second.add(i); for (let i = main + 2; i <= end; i += 2) second.add(i);
  if (end && !last.end.length && last.v === 'ɪː') last.v = second.has(end) ? 'iː' : 'i';
  return parts.map((p, i) => p.on.join('') + (i === main ? 'ˈ' : second.has(i) ? 'ˌ' : '') + (i === main && p.v === 'ə' && (end || p.end.length) ? 'ʌ' : p.v) + p.end.join('')).join('')
    .replace(/ɾ(?=[^aeiouɪʊʌəɛɔjˈˌ]|$)/g, (m, at, all) => at && at < all.length - 1 ? 'rr' : m).replace(/ll/g, 'lll').replace(/([kɡcɟʈɖtdpb])(?=[jw])/g, '$1ː');
}

/* Devanagari joins its letters inside one written syllable, so its pieces are syllables, never single letters:
   [letters, sounds, mark, [[letter with its signs, which sound colors it], ...]], as tools/tsv_to_pack.py writes them. */
function syllables(found) {
  const out = [], uncolored = /^[aeiouyæɑɒɔəɛɪʊʌɜɚɐøœɨʉɯɤɘɵwɥ]/;
  for (const [text, ipa] of found) {
    const last = out.at(-1), own = ipa.split(' ').filter(s => s && s !== '‿');
    if (last && /^[\u0915-\u0939]/.test(text) && own.length > 1 && /^[ʌə]/.test(own[0]) && !uncolored.test(nfd(own[1])) && last.runs.at(-1)[1].length === 1) last.runs.at(-1)[1].push(own.shift()); // "ह|रू": the vowel between them belongs to ह
    if (last && (/^[\p{M}\u200c\u200d]/u.test(text) || /\u094d[\u200c\u200d]?$/.test(last.text))) { last.runs.push([text, own]); last.text += text; } else out.push({text, runs: [[text, own]]});
  }
  return out.map(({text, runs}) => {
    const letters = text.match(/[^\p{M}\u200c\u200d][\p{M}\u200c\u200d]*|^[\p{M}\u200c\u200d]+/gu), at = letters.flatMap((l, i) => [...l].map(() => i)), sounds = [], placed = []; let n = 0;
    for (const [part, own] of runs) { for (const s of own) { sounds.push(s); placed.push(at[n + (part[0] === '\u094d' && part.length > 1)]); } n += [...part].length; }
    const spoken = sounds.flatMap((s, i) => uncolored.test(nfd(s)) ? [] : [i]), solid = letters.flatMap((l, i) => /^[\u0915-\u0939\u0958-\u095f]/.test(l) ? [i] : []);
    if (spoken.length === solid.length) spoken.forEach((s, i) => { placed[s] = solid[i]; });
    const bare = !/[\u0904-\u0914\u093a\u093b\u093e-\u094c\u0960-\u0963]/.test(text) && sounds.some(s => /[ʌə]/.test(s));
    return [text, sounds.join(' '), bare ? 'e' : '', letters.map((l, i) => [l, spoken.find(s => placed[s] === i) ?? -1])];
  });
}

// ---- French says some silent endings before a vowel ----
const LINK = {}; for (const [say_, list] of Object.entries({
  z: 'les des ces mes tes ses nos vos leurs nous vous ils elles aux deux trois six dix quelques plusieurs sans dans chez très petits petites grands grandes autres beaux nouveaux gros mauvais',
  n: 'un mon ton son en on aucun bien rien', t: "tout quand petit grand cet est sont c'est vingt cent huit"})) for (const w of list.split(' ')) LINK[w] = say_;
const NO_LINK = /^(héros|haut|hauts|haute|hautes|hauteur|huit|onze|oui|hibou|hiboux|haricot|haricots|honte|hasard|hache|haine|hockey|homard|hors|hurle|hérisson|hérissons|hamster|hamsters|hanche|harpe|hutte|halte|handicap|hareng|hangar|housse|y[aeou])/;
const PREFIX = /^(?:([ldjmtsnc])|(qu|jusqu|lorsqu|puisqu))'(?=.)/;

export class Speller {
  // known: words of the dictionary with the symbols their recordings use. model: for every other word.
  constructor(tag, known, model) { this.tag = tag; this.known = known; this.model = model; this.done = new Map(); }

  // [[letters, sounds], ...] for a word that is not in the dictionary, or null.
  guess(word) {
    const w = key(word); if (this.done.has(w)) return this.done.get(w);
    if (DOTTED.test(w)) { const all = [...w].flatMap(c => c === '.' ? [[c, '']] : NAMES[this.tag]?.[c] ? [[c, NAMES[this.tag][c]]] : [null]), good = all.includes(null) ? null : all; this.done.set(w, good); return good; }
    let found = null; const parts = w.split(this.tag === 'en' ? /(?<=-)/ : /(?<=['-])/), all = [];
    for (const part of parts) {
      const letters = part.replace(/['-]$/, ''), end = part.slice(letters.length); let pieces = [];
      if (letters) {
        if (end === "'" && /^[ldjmtsnc]$/.test(letters)) pieces = [[letters, letters === 'j' ? 'ʒ' : letters === 'c' ? 's' : letters]];
        else pieces = (say(this.model, letters) ?? say(this.model, letters.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))?.pieces; // "café" where the model knows no é
        if (!pieces) { this.done.set(w, null); return null; }
      }
      all.push(...pieces); if (end) all.push([end, '']);
    }
    if (all.some(p => p[1])) found = all; this.done.set(w, found); return found;
  }

  // The same, as the page shows them.
  pieces(word) { const found = this.guess(word); if (found && this.tag === 'ne') return syllables(found); return found && this.tag === 'en' && !DOTTED.test(key(word)) ? found.map(shown) : found; }

  // The voice's symbols for one written word: a list, because a number can be several words.
  // A word with several pronunciations ("wind") has a list in the dictionary; v says which one.
  symbols(word, v = 0) {
    const w = key(word), own = has(this.known, w) ? this.known[w] : null;
    if (own) return [typeof own === 'string' ? own : own[Math.min(v, own.length - 1)]];
    if (/\d/.test(w)) return numberSay(this.tag, w).flatMap(x => this.symbols(x));
    if (this.tag === 'ne') return w.split('-').map(nepali).filter(Boolean);
    if (DOTTED.test(w)) return sayShort(this.tag, w)?.flatMap(x => this.symbols(x)) ?? w.split('.').map(x => this.tag === 'en' ? ABC[x] : NAMES[this.tag]?.[x] && fromIpa(this.tag, NAMES[this.tag][x], x)).filter(Boolean);
    const cut = this.tag === 'fr' && w.match(PREFIX);
    if (cut) { const [first, ...rest] = this.symbols(w.slice(cut[0].length)); return first ? [({j: 'ʒ', c: 's', qu: 'k', jusqu: 'ʒysk', lorsqu: 'lɔʁsk', puisqu: 'pyisk'}[cut[1] || cut[2]] ?? cut[1]) + first, ...rest] : []; }
    if (/.-./.test(w)) return w.split('-').filter(Boolean).flatMap(x => this.symbols(x));
    const pieces = this.guess(w); return pieces ? [fromIpa(this.tag, pieces.map(p => p[1]).join(' '), w)] : [];
  }

  /* words: [{w, post, say}]; say is what a number is read as. Gives the symbols of the sentence and where each word starts in them.
     A word nobody can say has the start -1. */
  sentence(words, allowed) {
    const out = [], starts = []; const said = words.map(x => x.say ? x.say.flatMap(w => this.symbols(w)) : this.symbols(x.w, x.v));
    words.forEach((x, i) => {
      const mark = {'…': '.', '।': '.', '॥': '.', '—': ',', '–': ','}[x.post.match(/[,;:.!?…—–।॥]/g)?.at(-1)] ?? x.post.match(/[,;:.!?]/g)?.at(-1);
      if (said[i].length) {
        if (out.length) out.push(' ');
        starts.push(out.length);
        let text = said[i].join(' '); const next = said[i + 1]?.[0], link = this.tag === 'fr' && !mark && LINK[key(x.w)];
        if (link && next && /^ˈ?[aeiouyøœɑɔəɛ]/.test(next) && !NO_LINK.test(key(words[i + 1].w)) && !text.endsWith(link)) text += link;
        out.push(...[...nfd(text)].filter(c => allowed.has(c)));
      } else starts.push(-1);
      if (mark && out.length && i < words.length - 1 && !/[,;:.!?]/.test(out.at(-1))) out.push(mark);
      else if (i === words.length - 1) out.push(/[.!?]/.test(mark) ? mark : '.');
    });
    return {symbols: out, starts};
  }
}
