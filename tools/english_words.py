"""Build web/languages/en-US/words.jsonl from the app's own pronunciation code.

    python web/tools/english_words.py

Uses languages/en-US/ranked.txt, made by rank_english.py, plus every word of the sample
passages. Words with two sounds ("wind") get one variant per meaning. Only
shared dictionaries are used; see public_data() in common.py.
"""
import json
import os
import re
import tempfile
from pathlib import Path
from types import SimpleNamespace

from common import LANGUAGES, ROOT, public_data, read_passages, tokenize, word_key, write_words
from review import DIGRAPHS, review

TAG = "en-US"
DIPHTHONGS = {"a ɪ", "a ʊ", "e ɪ", "o ʊ", "ɔ ɪ", "o ɪ"}


def vowel_mark(sounds: str, letters: str = "a") -> str:
    """l long, s short, e schwa, also for the "er" in "word". None for letters that stand for a whole
    word, as in "Mr" and "Dr". As in the app, except that "ow" and "oi" get no
    mark, and a plain e or o (the start of "ay" and "oh") is not called a schwa."""
    if sounds in {"i", "u", "j u", "a ɪ", "e ɪ", "o ʊ"}:
        return "l"
    if sounds in DIPHTHONGS:
        return ""
    vowels = [s for s in sounds.split() if s in "æɛɪɑɔʌʊəɚɝ"]
    mark = ("e" if vowels[0] in "əɚɝ" else "s") if vowels else ""
    return "" if mark == "s" and not re.search("[aeiouyw]", letters) else mark


def main() -> None:
    folder = Path(tempfile.mkdtemp())
    data = public_data(folder)
    (folder / "no-user-data").mkdir()
    os.chdir(ROOT)
    from src.engine.g2p_core import G2PEngine
    from src.engine.syllabifier import UniversalSyllabifier
    from src.gui.passage_preparation import ORTHOGRAPHIC_DIGRAPHS, prepare_passage_words, tokenize_passage
    from src.gui.reader_main import DyslexiaReaderMain

    engine = G2PEngine("en_US", [], data_dir=str(data), user_data_dir=str(folder / "no-user-data"))
    assert not any(engine.user_dictionaries.values()), "a personal dictionary was loaded"
    speech = SimpleNamespace(
        prepare_piper_phonemes=lambda p: p,
        get_sanitization_report=lambda *_: dict(voice="", fallbacks=[], dropped_tokens=[],
                                                review_required_tokens=[], status=""))
    syllables = UniversalSyllabifier()

    def prepare(text, overrides={}):
        return prepare_passage_words(
            tokenize_passage(text, "en_US"), overrides, g2p_engine=engine, tts_engine=speech,
            syllable_breaks=syllables.get_syllable_breaks,
            vowel_type=lambda t: DyslexiaReaderMain._get_vowel_type(None, t),
            format_blocks=lambda b: "|".join(map(str, b)),
            context_resolver=lambda: SimpleNamespace(passage_ipa=lambda t, w: [None] * len(w)))

    def variant(word):
        pieces = []
        for letters, sounds, flags in zip(word.graphemes, word.phonemes, word.ortho_flags):
            # The dictionaries mix "e ɪ", "e ɪ̯" and "iː" with "i". The page shows one form.
            spoken = " ".join(s for s in sounds.replace("|", " ").split() if s not in "∅_")
            spoken = spoken.replace("\u032f", "").replace("ː", "")
            letters, digraph = letters.replace("|", "").lower(), bool(flags.get("digraph"))
            if pieces and (pieces[-1][1] + " " + spoken) in DIPHTHONGS:
                # "ai" in "rain" is stored as a = e, i = ɪ. It is one vowel spelled with two letters.
                letters, spoken = pieces[-1][0] + letters, pieces[-1][1] + " " + spoken
                digraph = letters in ORTHOGRAPHIC_DIGRAPHS
                pieces.pop()
            pieces.append([letters, spoken, vowel_mark(spoken, letters) + ("d" if digraph else "")])
        pieces = [p if p[2] else p[:2] for p in pieces]
        entry = {"pieces": pieces, "ipa": " ".join(word.speech_phonemes).replace("|", " ")}
        ends, at = set(), 0
        for piece in pieces:
            at += len(piece[0])
            ends.add(at)
        breaks = sorted(b for b in word.syllable_breaks if b in ends and b < at)
        return entry | ({"breaks": breaks} if breaks else {})

    inventory = json.loads((data / "heteronyms/en_US/inventory.json").read_text(encoding="utf-8"))
    inventory = inventory.get("words", inventory)
    rank = (LANGUAGES / TAG / "ranked.txt").read_text(encoding="utf-8").split()
    added, part = {}, None
    for line in (LANGUAGES / TAG / "added.txt").read_text(encoding="utf-8").splitlines():
        if line.startswith("["):
            part = added.setdefault(line.strip("[]"), [])
        elif part is not None and part is added.get("sounds"):
            word, *pairs = line.split()
            pairs = [p.split(":") for p in pairs]
            part.append((word, {"graphemes": [a for a, _ in pairs], "phonemes": [b for _, b in pairs]}))
        elif not line.startswith("#"):
            part += [w for w in line.split() if w not in set(rank)]
    rank = list(dict.fromkeys(rank[:80] + added["front"] + rank[80:1000] + added["everyday"] + rank[1000:] + added["end"]))
    ranks = {word: i + 1 for i, word in enumerate(rank)}
    used = [word_key(w) for p in read_passages(TAG) for _, w, _ in tokenize(p["text"])]
    words, skipped, by_hand, done = [], [], dict(added["sounds"]), {}

    def from_stem(word):
        """"robots" from "robot", "stammered" from "stammer": the dictionaries lack some of these."""
        for ending, cut, letters in (("ied", 3, "y"), ("ed", 2, ""), ("ed", 1, ""), ("s", 1, ""), ("ly", 2, ""), ("ing", 3, "")):
            stem = done.get(word[:-cut] + letters) or (word.endswith(ending) and stem_of(word[:-cut] + letters))
            if not word.endswith(ending) or not stem or len(word) < 5:
                continue
            last = stem["ipa"].replace("_", "").split()[-1]
            hard = last in "p t k f θ s ʃ t͡ʃ".split()
            if ending == "s":
                if last in "s z ʃ ʒ t͡ʃ d͡ʒ".split():
                    continue
                more = [["s", "s" if hard else "z"]]
            elif ending == "ied":
                return {"pieces": stem["pieces"][:-1] + [["ie", stem["pieces"][-1][1], "l"], ["d", "d"]], "ipa": stem["ipa"] + " d"}
            elif ending == "ed":
                more = [["e", "ɪ", "s"], ["d", "d"]] if last in "td" else [["e", ""], ["d", "t" if hard else "d"]]
                if cut == 1:
                    more = more[1:] if last not in "td" else None
                if more is None:
                    continue
            elif ending == "ly":
                more = [["l", "l"], ["y", "i", "l"]]
            else:
                more = [["i", "ɪ", "s"], ["ng", "ŋ", "d"]]
            return stem | {"pieces": stem["pieces"] + more, "ipa": " ".join([stem["ipa"], *(m[1] or "_" for m in more)])}
        return None

    def stem_of(word):
        try:
            got = [variant(w) for w in prepare(word)]
        except (ValueError, KeyError, IndexError):
            return None
        return got[0] if len(got) == 1 and not any("?" in p[1] for p in got[0]["pieces"]) else None

    for word in list(dict.fromkeys(rank + used)):
        try:
            if word in inventory:
                variants = []
                for sense in inventory[word]:
                    override = {word: {"g2p_data": {k: sense[k] for k in ("graphemes", "phonemes")},
                                       "lang_code": "en_US"}}
                    variants.append(variant(prepare(word, override)[0]) | {"meaning": sense["meaning"]})
            elif word in by_hand:
                variants = [variant(prepare(word, {word: {"g2p_data": by_hand[word], "lang_code": "en_US"}})[0])]
            else:
                variants = [variant(w) for w in prepare(word)]
                if len(variants) != 1:
                    raise ValueError("not one word")
        except (ValueError, KeyError, IndexError) as error:
            skipped.append((word, str(error)))
            continue
        if any("?" in p[1] for v in variants for p in v["pieces"]) and (made := from_stem(word)):
            variants = [made]
        if any("?" in p[1] for v in variants for p in v["pieces"]):
            skipped.append((word, "unknown"))
            continue
        done[word] = variants[0]
        words.append({"word": word, "variants": variants} | ({"rank": ranks[word]} if word in ranks else {}))
    review(words, lambda a, s: vowel_mark(s, a) + ("d" if a in DIGRAPHS else ""))  # corrections made by reading the list
    write_words(LANGUAGES / TAG / "words.jsonl", words)
    print(len(words), "words;", len(skipped), "left out:", [w for w, _ in skipped][:40])
    for p in read_passages(TAG):
        tokens = tokenize(p["text"])
        for i, (_, word, _) in enumerate(tokens):
            if word_key(word) in inventory:
                print(p["id"], i, word, [s["meaning"] for s in inventory[word_key(word)]], "chosen", p.get("variants", {}).get(str(i), 0))


if __name__ == "__main__":
    main()
