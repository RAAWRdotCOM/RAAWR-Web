"""Work out which letters stand for which sounds, for any alphabet.

Word lists give a whole word and its IPA. The reader needs pieces such as
"sh" = ʃ. The aligner starts from rough expectations (a "b" is likely a b, a
vowel letter is likely a vowel), then learns the language's own habits from the
list itself in a few rounds. Aligned dictionaries, where we have one, can be
given as a head start.
"""
from __future__ import annotations

import math
import unicodedata
from collections import Counter, defaultdict
from functools import lru_cache

from common import sounds_of

_VOWEL_SOUNDS = set("aeiouyæɑɒɔəɛɪʊʌɜɚɐøœɶɨʉɯɤɘɵɞɝʏ")
# Letters that commonly spell a sound whose symbol is a different letter.
_SPELLED = {
    "ʃ": "sc", "ʒ": "jgsz", "ŋ": "n", "ɲ": "nñ", "θ": "tzc", "ð": "td", "ɹ": "r", "ɾ": "rtd", "ʁ": "r", "ʀ": "r",
    "χ": "cr", "ç": "cg", "x": "jgchx", "ɣ": "g", "ɡ": "g", "β": "bv", "k": "kcqgx", "s": "szcxß", "z": "zs",
    "j": "yijl", "ʝ": "yl", "ʎ": "l", "w": "wuo", "ɥ": "u", "v": "vwf", "f": "fpv", "t": "tdc", "d": "djg",
    "ʈ": "t", "ɖ": "d", "ɽ": "d", "ɦ": "h", "h": "hj", "p": "pb", "b": "bv", "ɫ": "l", "ɳ": "n", "ɸ": "p", "m": "mn",
}


@lru_cache(maxsize=None)
def _letter(c: str) -> tuple[str, bool, bool]:
    """(plain Latin letter, is a vowel, carries its own vowel)."""
    if "\u0900" <= c <= "\u0dff":
        name = unicodedata.name(c, "")
        tail = name.split()[-1].lower() if name else ""
        if "VOWEL SIGN" in name or name.endswith((" A", " AA", " I", " II", " U", " UU", " E", " AI", " O", " AU")):
            return tail[:1], True, False
        if " LETTER " in name:
            return {"c": "t", "j": "d", "v": "b"}.get(tail[0], tail[0]), False, True
        return "", False, False
    base = unicodedata.normalize("NFD", c)[0].lower()
    return base, base in "aeiouyœæøı", False


@lru_cache(maxsize=None)
def _joining(letters: str) -> float:
    """How unlikely these letters are to work as one piece."""
    if len(letters) == 1:
        return 0.0
    if any("\u0900" <= c <= "\u0dff" for c in letters):
        return 6.0  # Written syllables are grouped later, by their own rules.
    kinds = {_letter(c)[1] for c in letters}
    natural = len(kinds) == 1 and (letters[-1] == "h" or len(set(letters)) == 1 or kinds == {True})
    return (0.6 if natural else 1.4 if len(kinds) == 1 else 2.2) * (len(letters) - 1)


@lru_cache(maxsize=None)
def _fit(letters: str, sounds: tuple[str, ...]) -> float:
    """A rough log score before anything is learned."""
    kinds = [_letter(c) for c in letters]
    if not sounds:
        silent = {"h": -3.5, "e": -2.5, "": -0.1}
        return sum(silent.get(k[0], -4.5) for k in kinds) - 3.0 * (len(letters) - 1)
    score = -_joining(letters) * 1.6
    carries = any(k[2] for k in kinds)
    if carries and len(sounds) > 1 and unicodedata.normalize("NFD", sounds[0])[0] in _VOWEL_SOUNDS:
        score -= 4.0  # In these scripts a letter's own vowel follows its consonant.
    score -= 0.0 if carries and len(sounds) == 2 else 3.0 * (len(sounds) - 1)
    for s in sounds:
        base = unicodedata.normalize("NFD", s)[0]
        if base in _VOWEL_SOUNDS:
            best = max((0.0 if k[1] and k[0] == base else -1.0 if k[1] else -0.8 if k[2] else -6.0) for k in kinds)
        else:
            spelled = _SPELLED.get(base, base) + base
            best = max((0.0 if k[0] and k[0] in spelled and not (k[1] and base not in "jwɥ")
                        else -7.0 if k[1] else -4.0) for k in kinds)
        score += best
    return score


_SHAPES = [(1, 0), (1, 1), (1, 2), (1, 3), (2, 1), (2, 2), (3, 1), (3, 2), (4, 1)]


class Aligner:
    def __init__(self) -> None:
        self.pairs: Counter = Counter()
        self.letters: Counter = Counter()

    def _score(self, letters: str, sounds: tuple[str, ...]) -> float:
        prior = 2.0
        weight = prior * math.exp(_fit(letters, sounds))
        learned = (self.pairs[letters, sounds] + weight) / (self.letters[letters] + prior)
        # Keep pieces small: join letters only when the list shows they belong together.
        return math.log(learned + 1e-12) - _joining(letters)

    def align(self, word: str, sounds: list[str]) -> tuple[list[tuple[str, tuple[str, ...]]], float] | None:
        text = unicodedata.normalize("NFC", word).lower()
        if len(text) != len(word):
            text = word
        n, m = len(text), len(sounds)
        best: dict[tuple[int, int], tuple[float, tuple | None]] = {(0, 0): (0.0, None)}
        for i in range(n):
            for j in range(m + 1):
                here = best.get((i, j))
                if here is None:
                    continue
                for a, b in _SHAPES:
                    if i + a > n or j + b > m:
                        continue
                    chunk = tuple(sounds[j:j + b])
                    total = here[0] + self._score(text[i:i + a], chunk)
                    if (i + a, j + b) not in best or total > best[i + a, j + b][0]:
                        best[i + a, j + b] = (total, (i, j))
        if (n, m) not in best:
            return None
        blocks, at = [], (n, m)
        while at != (0, 0):
            back = best[at][1]
            blocks.append((word[back[0]:at[0]], tuple(sounds[back[1]:at[1]])))
            at = back
        return blocks[::-1], best[n, m][0] / max(1, n)

    def seed(self, aligned: dict, limit: int = 30000, weight: float = 0.2) -> None:
        """Learn from an aligned dictionary: {word: {graphemes, phonemes}}."""
        for entry in list(aligned.values())[:limit]:
            entry = entry[0] if isinstance(entry, list) and entry else entry
            if not isinstance(entry, dict) or "graphemes" not in entry:
                continue
            for g, p in zip(entry["graphemes"], entry["phonemes"]):
                letters, sounds = g.replace("|", "").lower(), tuple(sounds_of(p))
                if 1 <= len(letters) <= 4 and (len(letters), len(sounds)) in _SHAPES:
                    self.pairs[letters, sounds] += weight
                    self.letters[letters] += weight

    def learn(self, words: list[tuple[str, list[str]]], rounds: int = 5) -> None:
        start = (self.pairs.copy(), self.letters.copy())
        for _ in range(rounds):
            pairs, letters = start[0].copy(), start[1].copy()
            for word, sounds in words:
                result = self.align(word, sounds)
                for g, p in result[0] if result else ():
                    pairs[g.lower(), p] += 1
                    letters[g.lower()] += 1
            self.pairs, self.letters = pairs, letters
