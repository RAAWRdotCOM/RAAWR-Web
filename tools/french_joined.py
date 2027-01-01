"""Add common French joined words ("j'ai", "c'est", "l'eau") to web/languages/fr/words.jsonl.

  python3 tools/french_joined.py GUTENBERG_CATALOG GUTENBERG_TEXTS [HOW_MANY]

Each is built from its first letters and a word that is already listed, with that word's sounds. Common
in children's books or in older books counts, so everyday forms and story forms both get in.
"""
import re
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LANGUAGES, read_words, write_words  # noqa: E402
from count_coverage import books  # noqa: E402

FIRST = {"l": "l", "d": "d", "j": "ʒ", "m": "m", "t": "t", "s": "s", "n": "n", "c": "s", "qu": "k"}
VOWEL = re.compile("[aeiouyøœɑɔəɛɥjw]")


def main():
    words = [w for w in read_words("fr") if not w.get("joined")]
    known = {w["word"]: w for w in words}
    counts = [books(*sys.argv[1:3], "fr", child, 300)[0] for child in (True, False)]
    totals = [sum(c.values()) for c in counts]
    score = lambda w: sum(c[w] / t for c, t in zip(counts, totals))
    # Its place in the list: beside the listed words that are as common.
    listed = sorted((score(w["word"]), w["rank"]) for w in words if w.get("rank"))
    found = []
    for form in set(counts[0]) | set(counts[1]):
        first, _, rest = form.partition("'")
        base = known.get(rest)
        if first in FIRST and base and VOWEL.match(base["variants"][0]["ipa"].replace(" ", "")):
            found.append((score(form), form, FIRST[first], base))
    found.sort(key=lambda x: (-x[0], x[1]))
    for share, form, sound, base in found[:int(sys.argv[3]) if len(sys.argv) > 3 else 400]:
        near = sorted(r for s, r in listed if s >= share)
        variants = [{**v, "pieces": [[form[:form.index("'") + 1], sound], *v["pieces"]], "ipa": f"{sound} {v['ipa']}"} for v in base["variants"][:1]]
        for v in variants:
            v.pop("form", None)
            if "breaks" in v:
                v["breaks"] = [b + form.index("'") + 1 for b in v["breaks"]]
        words.append({"word": form, "variants": variants, "rank": len(near) + 1, "source": base.get("source", ""), "joined": True})
    words.sort(key=lambda w: w.get("rank") or 0)
    write_words(LANGUAGES / "fr/words.jsonl", words)
    print(len(words), "words;", " ".join(f"{f}" for _, f, _, _ in found[:120]), "... last", " ".join(f for _, f, _, _ in found[380:400]))


main()
