"""Choose the common words of a language pack and write its words.tsv.

    choose_words.py TAG LIST.tsv WIKIPRON.tsv [COUNT]

LIST is a ranked word list (word, rank, count). WIKIPRON is a WikiPron file,
which gives several pronunciations for many words, in alphabetical order. The
one nearest to eSpeak NG's reading is taken, and a word is left out when even
that one differs, so two separate sources stand behind each choice. Words of
the passages are always kept; pronunciations.tsv beside words.tsv decides those the
two sources get wrong or lack. No sound is copied from eSpeak NG.
WikiPron lacks many forms ("gekommen"). For those the app's own Phonetisaurus
model gives the sounds, under the same rule: eSpeak NG must agree.
"""
from __future__ import annotations

import csv
import re
import subprocess
import sys
import tempfile
import unicodedata
from collections import defaultdict
from pathlib import Path

from common import LANGUAGES, ROOT, language, read_passages, sounds_of, tokenize
from record_samples import distance
from piper.phonemize_espeak import EspeakPhonemizer

SAME = str.maketrans({"ʁ": "r", "ɹ": "r", "ɾ": "r", "ɐ": "r", "ɜ": "r", "ð": "d", "β": "b", "ɣ": "ɡ", "ʝ": "j", "ʔ": None,
                      "ː": None, "ˈ": None, "ˌ": None, "-": None, "ʎ": "j", "ɑ": "a", "ä": "a", "ʋ": "v", "ŋ": "n"})
FILLERS = set("oh ah eh okay ok hey hm hallo ey äh uh ha he eh oye hé euh bah ouais".split())
FAR = .26
MODELS = {"de": "model_de_DE.fst", "fr": "model_fr_FR.fst"}


# Spanish has five vowels, and "hoy" is written o i, o j or oɪ.
FIVE = str.maketrans({"ɪ": "i", "j": "i", "ʊ": "u", "w": "u", "ɛ": "e", "ɔ": "o"})


def rough(ipa: str, tag: str, loose: bool = False) -> str:
    ipa = ipa.replace(" ", "").replace("‿", "").replace("ɥ", "y")
    if tag.startswith("es"):
        ipa = ipa.translate(FIVE)
    if loose and tag == "de":  # eSpeak writes "neu" nɔø, and "Wochen" vɔxən for the shorter vɔχn̩.
        ipa = re.sub("ɔ[ʏɪ]̯?", "ɔø", re.sub("([nml])̩", r"ə\1", ipa)).replace("χ", "x").replace("ɛ̯", "ɪ")
    if loose and tag == "fr":
        ipa = ipa.replace("ɲ", "nj").replace("œ", "ø").replace("ɔ", "o").replace("ɛ", "e")
    if tag == "fr":
        ipa = re.sub("w(?=i)", "y", ipa) if "yi" in ipa else ipa
    text = unicodedata.normalize("NFD", ipa.translate(SAME))
    return "".join(c for c in text if unicodedata.category(c) not in ("Mn", "Lm") or c == "\u0303")


def tidy(tag: str, ipa: str) -> str:
    """WikiPron's contributors write one sound in several ways. Use one."""
    if tag == "de":
        ipa = re.sub(r"\bt s\b", "t͡s", ipa.replace("ʔ ", "").replace("ä", "a"))
        ipa = re.sub(r"\b[rʁ]\b", "ʁ", ipa)
        ipa = re.sub(r"(?<=[ː]) ʁ(?= [^aeiouyæɛɪɔʊʏøœə]|$)", " ɐ̯", ipa)
        ipa = re.sub(r"ə ʁ$", "ɐ", ipa)
        ipa = re.sub(r"^f e ʁ (?=[^aeiouyæɛɪɔʊʏøœə])", "f ɛ ɐ̯ ", ipa)
    if tag == "fr":
        ipa = re.sub(r"\b[rɾ]\b", "ʁ", ipa.replace(" ‿", "")).replace("ã", "ɑ̃").replace("a\u0303", "ɑ̃")
    return ipa


def main() -> None:
    tag, ranked, wikipron = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3])
    count = int(sys.argv[4]) if len(sys.argv) > 4 else 300
    folder, speak, voice = LANGUAGES / tag, EspeakPhonemizer(), language(tag)["voice"]["sounds"]
    found = defaultdict(list)
    for line in wikipron.read_text(encoding="utf-8").splitlines():
        word, ipa = line.split("\t")
        found[unicodedata.normalize("NFC", word)].append(ipa)
    own = {}
    if (folder / "pronunciations.tsv").exists():
        for line in (folder / "pronunciations.tsv").read_text(encoding="utf-8").splitlines():
            if line and not line.startswith("#"):
                word, ipa = line.split("\t")
                own[word] = ipa
    with open(ranked, encoding="utf-8", newline="") as file:
        rows = {unicodedata.normalize("NFC", r["word"]): r for r in csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE)}
    in_passages = {}
    for p in read_passages(tag):
        for _, w, _ in tokenize(p["text"]):
            w = unicodedata.normalize("NFC", w)
            known = w if w in rows or w in own or (w in found and w.lower() not in rows and w.lower() not in found) else w.lower()
            in_passages[known] = known
    if tag == "de":  # Rankings are in small letters. Nouns take their capital.
        capital = lambda w: w.capitalize() if w.capitalize() in own or w not in found and w not in own and (w.capitalize() in found or w.capitalize() in own) else w
        rows = {capital(w): r for w, r in reversed(rows.items())}
        rows = dict(sorted(rows.items(), key=lambda x: int(x[1]["rank"])))
        in_passages = {capital(w): 1 for w in in_passages}
    skip = own.pop("LEAVE OUT", "").split()
    out, left, taken = [], [], 0

    guesses = {}
    if tag in MODELS:
        with tempfile.NamedTemporaryFile("w", suffix=".txt", encoding="utf-8") as file:
            file.write("\n".join(sorted({w.lower() for w in [*rows, *in_passages] if w.isalpha() and w not in found}))); file.flush()
            made = subprocess.run(["phonetisaurus-g2pfst", f"--model={ROOT / 'data/fst_models' / MODELS[tag]}", f"--wordlist={file.name}"],
                                  capture_output=True, text=True).stdout
        guesses = {x[0]: x[2] for x in (line.split("\t") for line in made.splitlines()) if len(x) > 2 and x[2]}

    def pick(word):
        if word in own:
            return own[word], "Written for this project"
        options = [tidy(tag, i) for i in found.get(word, [])]
        source = "WikiPron"
        if not options:
            made = guesses.get(word.lower())
            if not made:
                return None, "no pronunciation"
            options, source = [tidy(tag, made)], "Phonetisaurus"
        said = "".join("".join(s) for s in speak.phonemize(voice, word))
        heard = rough(said, tag)
        score = lambda ipa: distance(rough(ipa, tag), heard) / max(len(heard), 1)
        best = min(options, key=lambda i: (score(i), len(sounds_of(i))))
        # The nearest is chosen by a strict comparison. Ways of writing one sound do not rule it out.
        wide = rough(said, tag, True)
        return (best, source) if min(score(best), distance(rough(best, tag, True), wide) / max(len(wide), 1)) <= FAR else (None, f"{best} / {heard}")

    for word, row in rows.items():
        wanted = word in in_passages
        if not wanted and (taken >= count or not word.isalpha() or word.lower() in FILLERS or word.lower() in skip):
            continue
        ipa, why = pick(word)
        if ipa:
            out.append([row["rank"], word, row["count"], ipa, why, "no"])
            taken += not wanted
            in_passages.pop(word, None)
        elif wanted or len(left) < 60:
            left.append(f"{word} ({why})")
    for word in list(in_passages):
        ipa, why = pick(word)
        if ipa:
            out.append(["", word, "", ipa, why, "no"]); in_passages.pop(word)
    with open(folder / "words.tsv", "w", encoding="utf-8", newline="") as file:
        w = csv.writer(file, delimiter="\t", quoting=csv.QUOTE_NONE, lineterminator="\n", quotechar=None)
        w.writerow("rank word count ipa pronunciation_source needs_review".split()); w.writerows(out)
    print(f"{tag}: {len(out)} words. Left out: {'; '.join(left)}")
    print("  PASSAGE WORDS WITH NO SOUNDS:", list(in_passages)) if in_passages else None


if __name__ == "__main__":
    main()
