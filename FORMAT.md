# Language pack format

Sources live in `web/languages/<tag>/`. `build.py` turns them into `web/dist/packs/<tag>/`. Tags follow BCP 47: `en-US`, `ne`, `es-419`, `pt-BR`.

## Source files

**`language.json`**

| Field | Meaning |
|---|---|
| `tag`, `name`, `englishName` | Language tag, name in its own language, name in English |
| `dir`, `script` | `ltr` or `rtl`; script code such as `Latn` or `Deva` |
| `fonts` | Font names to try first, as CSS. Empty for Latin |
| `status` | Notices under the title: `unreviewed`, `recordings_not_heard`, `starter`, `placeholder`, and `voice_european`, `voice_british`, `voice_nepali` for a stand-in voice |
| `voice` | `model` (file in `data/voices/`), `name`, `url`, `licence`; or null for text only. For `record_samples.py` also `sounds` (eSpeak NG language, or `ipa` to use `words.tsv`), `speaker`, `quebec` |
| `record.top` | Record words up to this rank. Passage words are always recorded |
| `deviceVoices` | Fallback: tags of device voices that may speak words without a recording. Empty for none |
| `hyphenation` | Pyphen code for syllable breaks. Optional |
| `alignedDictionary` | An app dictionary that helps the converter split words. Optional |
| `credits` | Sources: `what`, `name`, `url`, `licence`. Shown on the licenses page |

**`words.tsv`**: columns `rank`, `word`, `count`, `ipa`, `pronunciation_source`, `needs_review`. Rank, count and ipa may be empty. Two rows for one word give two pronunciations.

**`corrections.tsv`** (optional): a word, a tab, and its pieces: `rentrent	r=ʁ en=ɑ̃ t=t r=ʁ ent=`. Join two sounds with `+`. `b` alone says its own sound, and `h=` is silent. After another tab may stand the pieces from before. `syllables.tsv` (optional) does the same for the syllable dots. `python3 tools/correct.py TAG` applies both, as the last step.

**`words.jsonl`**: made by `tsv_to_pack.py`, one word a line, with pieces, source and review reason. English is made by `english_words.py` instead.

**`passages.json`**: a list of `id`, `title`, `text`, and optional `variants` (`{"39": 1}` gives word 39 its second pronunciation; both count from 0). Use only text written for this project.

**`ui.json`**: `status` (`untranslated`, `draft` or `reviewed`) and `strings`. The keys are those of `en-US/ui.json`. Missing ones stay English and are marked as English for screen readers. Use `draft` for any translation no speaker has checked.

## Built files

| File | Loaded | Holds |
|---|---|---|
| `pack.json` | On choosing the language | Settings, counts, number of word files, passage list, and `bytes`: the size of every sound file, to say what a text costs before it plays |
| `ui.json` | On choosing the language | All interface text, and which keys are still English |
| `passages/<id>.json` | On opening the passage | Its words, with everything needed to draw them, and the first word of each recorded sentence |
| `words/NNN.json` | When pasted text needs it | About 250 words |
| `audio/wNNN.bin` | When a word in it is played | About 5 word recordings, 30 KB, for the first 1,000 words; 60 KB after that |
| `audio/sounds.bin` | After the first passage opens | One short recording for each letter group's sound, named by its IPA |
| `audio/pieces.bin` | When a word without a recording is played | About 600 recorded words, 12 in each MP3, that `pieces.js` cuts and joins to say other words. For each sound: its symbol, stress, start, place to cut, pitch and loudness there. `click` shows how much a browser's decoder adds in front. Made by `tools/pieces.py` |
| `audio/p-<id>.bin` | On playing whole sentences | The passage, one recording for each sentence, or two if it was also spoken slowly |

Every address ends in `?v=` and a code made from the pack's contents, so a changed pack is fetched again.

**Finding a word.** The key is the word in Unicode NFC, straight apostrophe, no joiners, lowercase. Its file number is FNV-1a (32 bit, UTF-8) modulo the number of files. No index is needed, so size does not slow the start.

**A word.** `{"v": [...]}`, one item for each pronunciation: `p` pieces, `b` syllable breaks (character counts), `a` audio file number, `m` meaning, `w` exact form if not lowercase. No `p` means the sounds are unknown.

**A piece.** `[letters, sounds, marks, coloring]`. Sounds are separated by spaces; empty means silent. Marks: `l` long, `s` short, `e` schwa, `d` letters that work together. Coloring is used for scripts whose letters join: `[[letter, sound number or -1], ...]`, and the piece is one written syllable, never split.

**An audio file.** 4 bytes: length of the index, big-endian. Then the index as JSON: name to `[offset, length, sound timings, word starts]`. Then the MP3 recordings end to end, 48 kbit/s mono. Names are `word~pronunciation number`, or the sentence's first word number. `12@0.7` is the same sentence spoken by the voice at 0.7 of its normal speed; the page plays whichever is nearest the wanted speed. Timings are `[sound, start, end]` in milliseconds.

## Size of a full language

Measured recordings average 5.1 KB a word in English and 5.5 KB in Nepali, before timings. 10,000 words make about 40 word files (1 MB) and 230 audio files (about 55 MB). A reader loads only what a text needs.

## Saving for offline

`packs/<tag>/files.json` lists what "Save for offline" stores: `version`, `bytes`, and `files` as path, size and a short hash. It holds the pack and the page. `site/offline.js` stores the files one by one in a cache named `reader-<tag>~<version>`, so a stopped download goes on where it was. When all are there, a mark in the cache `reader-ready` puts them to use, and an older copy is deleted. `site/sw.js` is installed only then. It answers from the saved files and loads nothing by itself; the browser itself may ask for `sw.js` (1 KB) again. Nothing is ever updated unless the reader asks.

In an iPhone browser the menu suggests the home screen first, and always offers saving in the browser too, because a home screen app does not share files with Safari (WebKit bug 181849).

The page loads no sound before the first tap. "Never load sounds over the internet" allows saved sounds only.

## The voice for typed text

`voice/` is loaded only by people who save it in the menu. `tools/make_voice.py` prepares it in `voices/` (not in Git).

- `engine.js`, `engine.bin`: ONNX Runtime Web, one core. Every `.bin` here is gzip, and cut into parts of 1 MB (`engine.bin.00`, `.01`, ...) so that a stopped download goes on near its end. `cut` in `voice.json` says how many parts each file has.
- `<tag>/model-N.bin`: the Piper voice, cut into parts below the host's 25 MiB limit. A second output gives the length of every symbol.
- `<tag>/letters.bin`: a Phonetisaurus model for words outside the list, trained on WikiPron.
- `<tag>/voice.json`: symbol numbers, settings, and the voice's spelling of the listed words.
- `<tag>/files.json`: as for "Save for offline".

`worker.js` runs in its own thread and answers `init`, `spell` (letter groups and sounds of unknown words), `warm` and `say`. An answer to `say` has the same shape as a recorded sentence: sound, times for the mouth, and the start of each word. `spell.js` writes numbers as words, adds the stress and the French links. If the voice needs more than twice the length of the speech, the page goes back to one word at a time.

Every saved language and voice has a mark in the cache `reader-ready`: its packs, size, versions, and `folder`. With it `sw.js` gives each language the page it was saved with, and leaves languages that are not saved to the network. `strings.json` holds the English texts, for a language that was saved before the page had them. `tests/review_check.mjs` checks the points of the code review of 29 December 2026.
