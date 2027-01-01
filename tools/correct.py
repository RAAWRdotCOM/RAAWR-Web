"""Apply the corrections people made by reading a word list. The last step for a list, after french_joined.py.

    python web/tools/correct.py de fr

languages/<tag>/corrections.tsv: a word, its pieces, and (not read) the pieces it had before.
languages/<tag>/syllables.tsv:   a word, the letters after which a syllable ends, and (not read) those from before.
"sameSounds" in language.json:   two symbols for one sound, such as {"χ": "x"} in German. The page colors by symbol.
Running it again changes nothing.
"""
import sys
import unicodedata

from common import LANGUAGES, language, read_words, sounds_of, word_key, write_words
from tsv_to_pack import read_corrections


def shown(variant: dict) -> str:
    return " ".join(a if a == s else f"{a}={s.replace(' ', '+')}" for a, s, *_ in variant.get("pieces", []))


def correct(tag: str) -> None:
    folder, words, same = LANGUAGES / tag, read_words(tag), language(tag).get("sameSounds", {})
    pieces = read_corrections(folder / "corrections.tsv")
    file, dots = folder / "syllables.tsv", {}
    for line in file.read_text(encoding="utf-8").splitlines() if file.exists() else []:
        if line and line[0] != "#":
            word, at, *_ = line.split("\t")
            dots[unicodedata.normalize("NFC", word)] = [int(n) for n in at.split(",") if n]
    changed, left = 0, set(pieces) | set(dots)
    for w in words:
        for v in w["variants"]:
            name, before = v.get("form", w["word"]), repr(v)
            if name in pieces:
                v["pieces"] = [[a, " ".join(s)] for a, s in pieces[name]]
                v["ipa"] = " ".join(s for _, own in pieces[name] for s in own)
            for old, new in same.items():
                for p in v.get("pieces", []):
                    p[1] = p[1].replace(old, new)
                v["ipa"] = v.get("ipa", "").replace(old, new)
            if name in dots:
                if any(not 0 < n < len(name) for n in dots[name]):
                    raise SystemExit(f"{file}: a syllable of {name} ends outside the word")
                v.pop("breaks", None)
                if dots[name]:
                    v["breaks"] = dots[name]
            left.discard(name)
            changed += repr(v) != before
    if left:
        raise SystemExit(f"{tag}: not in the list: {', '.join(sorted(left))}")
    write_words(folder / "words.jsonl", words)
    print(tag, changed, "changed")


if __name__ == "__main__":
    for t in sys.argv[1:]:
        correct(t)
