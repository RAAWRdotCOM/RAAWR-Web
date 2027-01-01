"""Shared pieces of the web pack tools."""
from __future__ import annotations

import json
import os
import sys
import unicodedata
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
ROOT = WEB.parent
LANGUAGES = WEB / "languages"
RECORDINGS = Path(os.environ.get("READER_RECORDINGS") or WEB / "recordings")  # another folder to try other recordings
VOICES = Path(os.environ.get("READER_WEB_VOICES") or WEB / "voices")  # voices for typed text, made by make_voice.py
DIST = WEB / "dist"
sys.path.insert(0, str(ROOT))

_JOINERS = "\u200c\u200d"
STRESS = "ˈˌ"


def word_key(word: str) -> str:
    """How a word is looked up. app.js has the same rule in wordKey()."""
    text = unicodedata.normalize("NFC", word).replace("\u2019", "'")
    return "".join(c for c in text if c not in _JOINERS).lower()


def shard_of(key: str, shards: int) -> int:
    """FNV-1a, 32 bit, over UTF-8. app.js has the same rule in shardOf()."""
    value = 0x811C9DC5
    for byte in key.encode("utf-8"):
        value = ((value ^ byte) * 0x01000193) & 0xFFFFFFFF
    return value % shards


def _inside(character: str) -> bool:
    return unicodedata.category(character)[0] in "LNM" or character in _JOINERS


def tokenize(text: str) -> list[tuple[str, str, str]]:
    """Split text into (before, word, after). app.js has the same rule in parse().

    Combining marks belong to the word, or Devanagari words lose a final sign.
    """
    tokens = []
    for raw in text.split():
        inside = [i for i, c in enumerate(raw) if _inside(c)]
        if inside:
            first, last = inside[0], inside[-1] + 1
            tokens.append((raw[:first], raw[first:last], raw[last:]))
    return tokens


def ends_sentence(tokens, index: int) -> bool:
    """A full stop, unless the text goes on in small letters ("Run!" said Sam)."""
    if index == len(tokens) - 1:
        return True
    if not any(mark in tokens[index][2] for mark in ".!?।॥"):
        return False
    return not tokens[index + 1][1][0].islower()


def sounds_of(ipa: str) -> list[str]:
    """Split IPA into single sounds, each with its marks. Stress is left out."""
    sounds: list[str] = []
    tied = False
    for c in unicodedata.normalize("NFD", ipa):
        if c.isspace() or c in STRESS + ".|-_‿∅":
            continue
        if sounds and (tied or unicodedata.category(c) in ("Mn", "Lm")):
            sounds[-1] += c
        else:
            sounds.append(c)
        tied = c in "\u0361\u035c"
    return [unicodedata.normalize("NFC", s) for s in sounds]


def language(tag: str) -> dict:
    return json.loads((LANGUAGES / tag / "language.json").read_text(encoding="utf-8"))


def read_words(tag: str) -> list[dict]:
    path = LANGUAGES / tag / "words.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def write_words(path: Path, words: list[dict]) -> None:
    path.write_text("".join(json.dumps(w, ensure_ascii=False, separators=(",", ":")) + "\n"
                            for w in words), encoding="utf-8")


def read_passages(tag: str) -> list[dict]:
    return json.loads((LANGUAGES / tag / "passages.json").read_text(encoding="utf-8"))


MENU = ("language", "passage", "jump", "speed", "about", "show", "show_colors", "show_vowels", "show_sounds",
        "show_syllables", "syllables_how", "syllables_dots", "syllables_arcs", "show_play", "show_lit", "show_ball", "show_mouth", "mouth_none", "drawing_line", "drawing_face", "drawing_anatomy", "theme", "theme_device", "theme_light",
        "theme_dark", "letters", "letters_clear", "tap", "tap_sound", "tap_word", "offline", "thrifty", "voice_typed",
        "colors_kind", "colors_usual", "colors_redgreen", "colors_blueyellow", "facing", "facing_left", "facing_right")
MARKS_MENU = ("quiet_letters", "quiet_fade", "quiet_slash", "line_where", "line_below", "line_above", "line_none")  # the languages marks.js knows
ENGLISH_MENU = MARKS_MENU + ("marks_kind", "marks_simple", "marks_full", "heart_where", "heart_below", "heart_above", "heart_none", "lesson", "soft_sounds")


def messages(tag: str) -> dict[str, str]:
    """What the Reader says itself: a few messages, its menu, the titles, and the name of the language."""
    about = language(tag)
    if "says" not in about:
        return {}
    texts = {}
    for one in ("en-US", tag) if tag.startswith("en") else (tag,):
        texts |= json.loads((LANGUAGES / one / "ui.json").read_text(encoding="utf-8"))["strings"]
    return ({k: texts[k] for k in MENU + (ENGLISH_MENU if tag.startswith("en") else MARKS_MENU if tag[:2] in ("de", "fr") else ())} | {f"title:{p['id']}": p["title"] for p in read_passages(tag)} | {"name": about["name"]} | about["says"])


def public_data(folder: Path) -> Path:
    """A copy of data/ made of links to shared files only.

    The reader's own folder also holds personal dictionaries and review notes.
    The tools never open that folder directly: what is not linked here cannot
    reach the site.
    """
    source = ROOT / "data"
    allowed = [
        "dictionaries/en_US/dict_eng_latn_us.json", "dictionaries/en_US/en_US_Rules.json",
        "dictionaries/ne_NP/dict_nep_deva_NP.json", "dictionaries/ne_NP/ne_NP_Rules.json",
        "dictionaries/de_DE/dict_deu_latn.json", "dictionaries/es_MX/dict_spa_latn_la.json",
        "dictionaries/fr_FR/dict_fra_latn.json",
        "pronunciation_defaults", "heteronyms", "map_index",
    ]
    for name in allowed:
        link = folder / name
        link.parent.mkdir(parents=True, exist_ok=True)
        if not link.exists() and (source / name).exists():
            os.symlink(source / name, link)
    return folder
