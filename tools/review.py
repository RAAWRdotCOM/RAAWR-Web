"""The corrections in languages/en-US/reviewed.tsv, and one way of writing each sound. english_words.py ends with this.

    python web/tools/review.py      (applies them to words.jsonl as it is)
"""
import json
import re

from common import LANGUAGES, read_words, write_words

from src.engine.syllabifier import UniversalSyllabifier

SYLLABLES = UniversalSyllabifier("en_US")
DIGRAPHS = {"sh", "ch", "th", "wh", "ph", "ck", "ng", "ee", "ea", "oa", "ai", "ay", "oo", "aw", "au", "ew", "ow", "ou", "igh", "eigh",
            "ie", "ei", "ue", "kn", "wr", "gn", "mb", "dge", "tch"}  # as in the desktop app
SAME = {"t ʃ": "t͡ʃ", "d ʒ": "d͡ʒ", "o ɪ": "ɔ ɪ", "ɔ ʊ": "o ʊ", "o w": "o ʊ", "ɜ": "ɝ", "ɜ ɹ": "ɝ", "ɒ": "ɑ", "a": "æ", "e": "ɛ", "ʍ": "w", "ɫ": "l"}
spaced = lambda y: "" if y == "-" else " ".join(re.findall("[^\u0361\u0329]\u0361[^\u0361\u0329]|.\u0329|.", y))


def one_way(pieces):
    """The dictionaries write the same sound in several ways: "o" in "or", "ɔ" in "torches"."""
    out = [list(p) for p in pieces]
    for i, p in enumerate(out):
        p[1] = SAME.get(p[1], p[1])
        if p[1] == "o" and i + 1 < len(out):
            p[1] = "ɔ" if next((q[1] for q in out[i + 1:] if q[1]), "").startswith("ɹ") else "o ʊ"
    for i, (p, q) in enumerate(zip(out, out[1:])):
        # "bread" is shown as "dreams" is: the e speaks and the a is silent.
        if p[0] == "e" and not p[1] and q[0] == "a" and q[1] in ("ɛ", "ɪ", "e ɪ", "ɑ"):
            p[1:], q[1:] = [q[1]], [""]
        # In "muscles" the weak sound belongs to the l, not to the letter before it.
        elif p[0] not in ("a", "e", "i", "o", "u", "y", "'") and p[1].split()[-1:] == ["ə"] and q[0] in ("l", "m") and q[1] == q[0]:
            p[1:], q[1:] = [p[1][:-1].strip()], ["ə " + q[1]]
        elif p[0] == "e" and not p[1] and q[0] == "w" and q[1] in ("u", "j u"):
            p[:], q[:] = ["ew", q[1]], ["", ""]
    return [p for p in out if p[0]]


def review(words, marks):
    """marks(letters, sounds) gives the vowel mark and the sign for letters that belong together."""
    by_word, changed = {w["word"]: w for w in words}, 0
    for line in (LANGUAGES / "en-US/reviewed.tsv").read_text(encoding="utf-8").splitlines():
        if line.startswith("#"):
            continue
        word, which, pairs, kind = line.split("\t")
        if word not in by_word:
            continue
        v = by_word[word]["variants"][int(which)]
        pairs = [p.rsplit("=", 1) for p in pairs.split(" ")]
        old, new = "".join(p[0] for p in v["pieces"]), "".join(a for a, _ in pairs)
        assert old == new, (word, old, new)
        v["pieces"] = [[a, spaced(b)] for a, b in pairs]
        if kind == "sound":
            v["ipa"] = " ".join(p[1] or "_" for p in v["pieces"])
    for w in words:
        for v in w["variants"]:
            if not v.get("pieces"):
                continue
            pieces = [[p[0], p[1]] + ([m] if (m := marks(p[0], p[1])) else []) for p in one_way(v["pieces"])]
            changed += pieces != v["pieces"]
            v["pieces"] = pieces
            # A syllable ends between two groups, or between two equal letters: "hap·pen".
            ends, twins, at = set(), set(), 0
            for p in pieces:
                if len(p[0]) == 2 and p[0][0] == p[0][1] and p[0][0] not in "aeiou":
                    twins.add(at + 1)
                at += len(p[0])
                ends.add(at)
            twins &= set(SYLLABLES.get_syllable_breaks(w["word"], "en_US"))
            breaks = sorted({b for b in v.get("breaks", []) if b in ends} | twins)
            v.pop("breaks", None)
            if breaks:
                v["breaks"] = breaks
    # Last word: sounds, letter groups and syllable dots settled by the check of 29 Dec 2026, reading by reading.
    path = LANGUAGES / "en-US/checked.jsonl"
    for c in map(json.loads, path.read_text(encoding="utf-8").splitlines()) if path.exists() else ():
        if c["word"] not in by_word:
            continue
        v = by_word[c["word"]]["variants"][c["reading"]]
        before = json.dumps(v)
        if "pieces" in c:
            v["pieces"] = [[a, s] + ([m] if (m := marks(a, s)) else []) for a, s in c["pieces"]]
            v["ipa"] = " ".join(p[1] or "_" for p in v["pieces"])
        if "breaks" in c:
            v.pop("breaks", None)
            if c["breaks"]:
                v["breaks"] = c["breaks"]
        changed += json.dumps(v) != before
    return changed


if __name__ == "__main__":
    from english_words import vowel_mark
    words = list(read_words("en-US"))
    print(review(words, lambda a, s: vowel_mark(s, a) + ("d" if a in DIGRAPHS else "")), "pronunciations changed")
    write_words(LANGUAGES / "en-US/words.jsonl", words)
