"""Rank the English words for the packs, and add everyday words the first list lacks.

  python3 tools/rank_english.py GUTENBERG_CATALOG GUTENBERG_TEXTS SUBTITLES NGRAM_COUNTS RECORDING_LIST HELD_BACK [HOW_MANY]

The first 6,000 words came from children's books, so "system" and "mom" were missing. A word's place
is now its average share in children's books, subtitles and books since 1980. RECORDING_LIST holds the
candidates, HELD_BACK the names and insults left out. Writes languages/en-US/ranked.txt.
"""
import collections, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LANGUAGES, ROOT  # noqa: E402
from count_coverage import books  # noqa: E402


def main():
    catalog, texts, subtitles, ngrams, wanted, held = sys.argv[1:7]
    extra = int(sys.argv[7]) if len(sys.argv) > 7 else 1000
    first = (ROOT / "demo/web/common_words.txt").read_text(encoding="utf-8").split()
    column = lambda p: [l.split("\t")[1] for l in open(p, encoding="utf-8")][1:]
    left_out, candidates = {w.lower() for w in column(held)}, set(column(wanted))
    sources = [books(catalog, texts, "en", True, 400)[0], collections.Counter(), collections.Counter()]
    for line in open(f"{subtitles}/en/en_full.txt", encoding="utf-8"):
        w, n = line.split()
        sources[1][w] = int(n)
    capital = {}
    for line in open(ngrams, encoding="utf-8"):
        w, n, c = line.rstrip("\n").split("\t")
        if n.isdigit():
            sources[2][w], capital[w] = int(n), int(c) / int(n)
    # Common in books, but not in the subtitle list: "analysis", "economic".
    known = {w.lower() for w in json.loads((ROOT / "data/dictionaries/en_US/dict_eng_latn_us.json").read_text(encoding="utf-8"))}
    candidates |= {w for w, _ in sources[2].most_common(6000) if w in known and len(w) > 2 and capital[w] < .5}
    totals = [sum(s.values()) for s in sources]
    score = lambda w: sum(s[w] / t for s, t in zip(sources, totals))
    more = sorted((w for w in candidates - set(first) if w.lower() not in left_out and w == w.lower() and w.isalpha() and capital.get(w, 0) < .7), key=score, reverse=True)[:extra]
    # A contraction is cut in two in the counts, so it keeps a place beside its neighbours in the first list.
    place, last = {}, 1.0
    for w in first:
        last = place[w] = min(last, score(w)) if "'" in w else score(w) or last
        last = max(last, 1e-9)
    place |= {w: score(w) for w in more}
    ranked = sorted(place, key=place.get, reverse=True)
    (LANGUAGES / "en-US/ranked.txt").write_text("\n".join(ranked) + "\n", encoding="utf-8")
    print(len(first), "+", len(more), "words. First new ones:", " ".join(more[:150]), "\nlast:", " ".join(more[-40:]), "\ntop:", " ".join(ranked[:60]))
    print("contractions at", [(w, ranked.index(w)) for w in ("don't", "it's", "can't", "couldn't")])


if __name__ == "__main__":
    main()
