"""Turn a word list into the words file of a language pack.

    python web/tools/tsv_to_pack.py ne
    python web/tools/tsv_to_pack.py es-419 --tsv LIST.tsv --out /tmp/words.jsonl

Reads web/languages/<tag>/words.tsv with the columns rank, word, count, ipa,
pronunciation_source, needs_review. Rows without IPA are kept: the page shows
those words as plain letters and says that no sounds are listed. Rows for the
same word (another pronunciation, or German "Weg" and "weg") become variants.

The split into letters and sounds is a guess. To correct one, add a line to
web/languages/<tag>/corrections.tsv: the word, a tab, then the pieces, such as
"rentrent<tab>r=ʁ en=ɑ̃ t=t r=ʁ ent=". Join two sounds of a piece with "+". "b" alone
says its own sound, and "h=" is silent. After
another tab there may be the pieces from before. Then run correct.py, the last step.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import tempfile
import unicodedata
from pathlib import Path

from common import LANGUAGES, language, public_data, sounds_of, word_key, write_words
from align import Aligner

from src.engine.written_syllables import (
    is_consonant, split_letters, syllable_blocks, uses_written_syllables, writes_vowel)

COLUMNS = ["rank", "word", "count", "ipa", "pronunciation_source", "needs_review"]


def read_tsv(path: Path) -> list[dict]:
    with open(path, encoding="utf-8-sig", newline="") as file:
        rows = csv.DictReader(file, delimiter="\t", quoting=csv.QUOTE_NONE)
        missing = [c for c in COLUMNS if c not in (rows.fieldnames or [])]
        if missing:
            raise SystemExit(f"{path}: missing columns {', '.join(missing)}")
        return [{c: (row[c] or "").strip() for c in COLUMNS} for row in rows]


def written_pieces(blocks, colored) -> list[list]:
    """Pieces for scripts whose letters join: one per written syllable.

    Each piece also says which of its sounds gives each letter its color.
    """
    pieces = []
    for first, last in syllable_blocks([g for g, _ in blocks]):
        run = blocks[first:last + 1]
        text = "".join(g for g, _ in run)
        letters = split_letters(text)
        letter_at = [i for i, letter in enumerate(letters) for _ in letter]
        sounds, placed, offset = [], [], 0
        for g, own in run:
            for sound in own:
                sounds.append(sound)
                placed.append(letter_at[offset])
            offset += len(g)
        consonants = [i for i, letter in enumerate(letters) if is_consonant(letter[0])]
        spoken = [i for i, sound in enumerate(sounds) if colored(sound)]
        if len(consonants) == len(spoken):
            for sound, letter in zip(spoken, consonants):
                placed[sound] = letter
        colors = [[letter, next((i for i in spoken if placed[i] == at), -1)] for at, letter in enumerate(letters)]
        bare = not writes_vowel(text) and any("ʌ" in s or "ə" in s for s in sounds)
        pieces.append([text, " ".join(sounds), "e" if bare else "", colors])
    return pieces


def has_color(sound: str) -> bool:
    """Consonants made at one place in the mouth. Vowels and w have no color."""
    return unicodedata.normalize("NFD", sound)[0] not in "aeiouyæɑɒɔəɛɪʊʌɜɚɐøœɨʉɯɤɘɵɞɝʏwɥ"


def read_corrections(path: Path) -> dict:
    found = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if not line.strip() or line.startswith("#"):
                continue
            word, pieces, *_ = unicodedata.normalize("NFC", line).split("\t")
            blocks = [(g, tuple(sounds_of(p.replace("+", " ") if equal else g)))  # "b" says b; "h=" is silent
                      for g, equal, p in (piece.partition("=") for piece in pieces.split())]
            if "".join(g for g, _ in blocks) != word:
                raise SystemExit(f"{path}: the pieces do not spell {word!r}")
            found[word] = blocks
    return found


def convert(rows: list[dict], settings: dict, seed: dict | None = None, corrections: dict | None = None,
            report=print) -> list[dict]:
    from src.engine.syllabifier import UniversalSyllabifier
    code = settings.get("hyphenation")
    syllables = UniversalSyllabifier(code or "none")
    aligner = Aligner()
    if seed:
        aligner.seed(seed)
    usable = [(unicodedata.normalize("NFC", r["word"]), sounds_of(r["ipa"])) for r in rows if r["ipa"]]
    aligner.learn(usable)
    words: dict[str, dict] = {}
    counts = dict(rows=len(rows), no_ipa=0, no_alignment=0, variants=0)
    for row in rows:
        word = unicodedata.normalize("NFC", row["word"])
        if not word or any(c.isspace() for c in word):
            continue
        key, sounds = word_key(word), sounds_of(row["ipa"])
        variant: dict = {}
        if word != key:
            variant["form"] = word
        result = aligner.align(word, sounds) if sounds else None
        if corrections and word in corrections:
            result = (corrections[word], 0.0)
            sounds = sounds or [s for _, own in corrections[word] for s in own]
        if not sounds:
            counts["no_ipa"] += 1
        elif result is None:
            counts["no_alignment"] += 1
            variant["ipa"] = row["ipa"]
        else:
            joined = uses_written_syllables(word)
            pieces = (written_pieces(result[0], has_color) if joined
                      else [[g, " ".join(p)] for g, p in result[0]])
            if settings.get("pieceRules") and not joined:
                line = "|".join("/".join(p) for p in pieces)
                for old, new in settings["pieceRules"]:
                    line = re.sub(old, new, line)
                pieces = [p.split("/") for p in line.split("|")]
                if "".join(p[0] for p in pieces) != word:
                    raise SystemExit(f"pieceRules changed the spelling of {word}: {line}")
            for piece in pieces:
                if len(piece) == 3 and not piece[2]:
                    piece.pop()
            variant["pieces"] = pieces
            variant["ipa"] = row["ipa"] or " ".join(sounds)
            ends, at = set(), 0
            for piece in pieces:
                at += len(piece[0])
                ends.add(at)
            breaks = syllables.get_syllable_breaks(word, code or "none") if joined or code else set()
            breaks = sorted(b for b in breaks if b in ends and b < len(word))
            if breaks:
                variant["breaks"] = breaks
        if key in words:
            known = words[key]["variants"]
            if any(v.get("pieces") == variant.get("pieces") and v.get("form") == variant.get("form") for v in known):
                continue
            known.append(variant)
            counts["variants"] += 1
            continue
        entry = {"word": key, "variants": [variant]}
        if row["rank"].isdigit():
            entry["rank"] = int(row["rank"])
        if row["pronunciation_source"]:
            entry["source"] = row["pronunciation_source"]
        if row["needs_review"].lower().startswith(("yes", "true", "1")):
            entry["review"] = row["needs_review"].partition(":")[2] or "yes"
        words[key] = entry
    ordered = sorted(words.values(), key=lambda w: w.get("rank", 10 ** 9))
    report(f"{counts['rows']} rows, {len(ordered)} words, {counts['variants']} extra variants, "
           f"{counts['no_ipa']} without IPA, {counts['no_alignment']} not aligned, "
           f"{sum('review' in w for w in ordered)} marked for review")
    return ordered


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tag")
    parser.add_argument("--tsv", type=Path)
    parser.add_argument("--out", type=Path)
    options = parser.parse_args()
    folder = LANGUAGES / options.tag
    settings = language(options.tag)
    seed = None
    if settings.get("alignedDictionary"):
        with tempfile.TemporaryDirectory() as temporary:
            path = public_data(Path(temporary)) / "dictionaries" / settings["alignedDictionary"]
            seed = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    words = convert(read_tsv(options.tsv or folder / "words.tsv"), settings, seed,
                    read_corrections(folder / "corrections.tsv"))
    write_words(options.out or folder / "words.jsonl", words)


if __name__ == "__main__":
    sys.exit(main())
