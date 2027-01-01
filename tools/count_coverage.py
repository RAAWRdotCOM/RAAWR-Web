"""How many running words of real texts each word pack covers.

  python3 -I tools/count_coverage.py GUTENBERG_CATALOG GUTENBERG_TEXTS SUBTITLES NGRAM_COUNTS [LANGUAGE]

Only counts come out of here, never text. A word counts as covered when the Reader would find
exactly that word, so other forms of a listed word do not count. The subtitle counts cut joined
words apart ("don" "'t", "j'" "ai"). The English pieces are left out; a French joined word
counts as one word, found as often as joined words are found in the books. Writes languages/*/coverage.json.
"""
import collections, csv, gzip, json, random, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import LANGUAGES, read_words, tokenize, word_key  # noqa: E402

SIZES = (1000, 3500, 10_000, 20_000, 30_000)
CODES = {"en-US": "en", "de": "de", "fr": "fr"}
PIECES = {"'s", "'t", "'m", "'re", "'ll", "'ve", "'d", "don", "didn", "doesn", "isn", "wasn", "aren", "couldn", "wouldn", "shouldn", "haven", "hasn", "hadn", "weren", "ain", "ll", "ve", "re"}
MARK = re.compile(r"\*\*\* ?(START|END) OF TH[^\n]*", re.I)


def books(catalog, texts, code, child, limit):
    csv.field_size_limit(10**8)
    found = []
    for row in csv.DictReader(gzip.open(catalog, "rt", encoding="utf-8")):
        about = (row["Subjects"] + row["Bookshelves"]).lower()
        young = "juvenile" in about
        if row["Language"] == code and row["Type"] == "Text" and young == child and not ("children" in about and not child):
            found.append(row["Text#"])
    random.Random(1).shuffle(found)
    counts, used = collections.Counter(), 0
    for number in found:
        path = Path(texts) / number / f"pg{number}.txt"
        if used == limit or not path.exists():
            continue
        parts = MARK.split(path.read_text(encoding="utf-8", errors="replace"))
        words = [word_key(w) for _, w, _ in tokenize(max(parts, key=len).replace("--", " ").replace("—", " ").replace("_", ""))]
        if len(words) < 2000:
            continue
        start = max(0, len(words) // 2 - 10_000)  # up to 20,000 words from the middle: no one book decides
        counts.update(words[start:start + 20_000])
        used += 1
    return counts, used


def main():
    catalog, texts, subtitles = sys.argv[1:4]
    for tag, code in CODES.items():
        if len(sys.argv) > 5 and sys.argv[5] != tag:
            continue
        words = read_words(tag)
        rank = {w["word"]: w.get("rank") or 0 for w in words}
        order = {w: i for i, w in enumerate(sorted(rank, key=rank.get))}
        extra = sum(not r for r in rank.values())
        sources = {}
        for name, child, limit in (("children", True, 1000), ("old_books", False, 1000)):
            counts, used = books(catalog, texts, code, child, limit)
            sources[name] = counts, used
        subs = collections.Counter()
        for line in open(f"{subtitles}/{code}/{code}_full.txt", encoding="utf-8"):
            w, n = line.split()
            if w not in PIECES:
                subs[w] += int(n)
        sources["subtitles"] = subs, None
        if code == "en":
            sources["books"] = collections.Counter({p[0]: int(p[1]) for p in (l.split("\t") for l in open(sys.argv[4], encoding="utf-8")) if p[1].isdigit()}), None
        result = {"list": len(order)}
        both = [(w, n) for c in ("children", "old_books") for w, n in sources[c][0].items() if re.match(r"([cdjlmnst]|qu)'.", w)]
        joined = lambda limit: sum(n for w, n in both if order.get(w, 10**9) < limit) / max(1, sum(n for _, n in both))
        for name, (counts, used) in sources.items():
            counts = {w: n for w, n in counts.items() if any(c.isalpha() for c in w)}
            cut = sum(n for w, n in counts.items() if w.endswith("'")) if name == "subtitles" and code == "fr" else 0
            total = sum(counts.values()) - cut
            result[name] = {"words_counted": total, "books": used, "covered": {
                str(s): round(sum(n for w, n in counts.items() if order.get(w, 10**9) < s + extra) / total - cut * (1 - joined(s + extra)) / total, 4) for s in SIZES if s < len(order) * 1.7 or s == 1000}}
            missing = [w for w, _ in collections.Counter(counts).most_common(400) if w not in rank][:25]
            print(tag, name, used, f"{total:,}", result[name]["covered"], "missing:", " ".join(missing))
        (LANGUAGES / tag / "coverage.json").write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
