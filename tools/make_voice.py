"""Prepare a Piper voice for typed text in the browser, into web/voices/ (not in Git).

    python web/tools/make_voice.py engine ORT_FOLDER
    python web/tools/make_voice.py TAG VOICE.onnx LETTERS.fst [--kind half|quarter] [--stress cmudict-0.7b.txt]

engine: ONNX Runtime Web (MIT), the one-core build. TAG: the voice, made smaller
and cut into parts a web host accepts; the Phonetisaurus model for words that are
not in the word list; and the voice's own spelling of the listed words, from
eSpeak NG, as in the recordings. Needs the onnx package. A voice with many speakers
keeps only the one the app uses. --stress adds the second stress of long English words:
without it speaker 505 sometimes stops inside words such as "poltergeist".
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
import unicodedata
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

from common import VOICES, language, read_words

PART = 20_000_000


def pack(path: Path, data: bytes) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(data, 9, mtime=0))
    return path.stat().st_size


def shrink(source: Path, kind: str, speaker: int | None = None) -> bytes:
    """half: numbers stored in 16 bits. quarter: the big tables in 8 bits, one scale per channel.
    timed: like quarter, but the part that decides how long each sound lasts stays in 16 bits."""
    model = onnx.load(str(source))
    graph, extra, keep = model.graph, [], []
    if speaker is not None:
        table = next(n.input[0] for n in graph.node if n.op_type == "Gather" and n.input[1] == "sid")
        old = next(t for t in graph.initializer if t.name == table)
        old.CopyFrom(numpy_helper.from_array(numpy_helper.to_array(old)[speaker:speaker + 1].copy(), table))
        graph.input.remove(next(i for i in graph.input if i.name == "sid"))
        graph.initializer.append(numpy_helper.from_array(np.zeros(1, "i8"), "sid"))
    # A second output: how many frames each symbol lasts.
    frames = next(n for n in graph.node if n.op_type == "Ceil").output[0]
    graph.output.append(helper.make_tensor_value_info(frames, TensorProto.FLOAT, None))
    convs = {i: int(n.op_type == "ConvTranspose") for n in graph.node if n.op_type in ("Conv", "ConvTranspose") for i in n.input[1:2]}
    for table in graph.initializer:
        a, name = numpy_helper.to_array(table), table.name
        if table.data_type != TensorProto.FLOAT or a.size < 256:
            keep.append(table)
        elif kind in ("quarter", "timed") and name in convs and a.ndim >= 2 and not (kind == "timed" and name.startswith(("dp.", "enc_p."))):
            axis = convs[name]
            scale = np.maximum(np.abs(a).max(tuple(k for k in range(a.ndim) if k != axis)), 1e-8).astype("f4") / 127
            small = np.clip(np.round(a / scale.reshape([-1 if k == axis else 1 for k in range(a.ndim)])), -127, 127).astype("i1")
            keep += [numpy_helper.from_array(small, name + "_q"), numpy_helper.from_array(scale, name + "_s"),
                     numpy_helper.from_array(np.zeros(len(scale), "i1"), name + "_z")]
            extra.append(helper.make_node("DequantizeLinear", [name + "_q", name + "_s", name + "_z"], [name], axis=axis))
        else:
            keep.append(numpy_helper.from_array(a.astype("f2"), name + "_h"))
            extra.append(helper.make_node("Cast", [name + "_h"], [name], to=TensorProto.FLOAT))
    nodes = extra + list(graph.node)
    del graph.node[:], graph.initializer[:]
    graph.node.extend(nodes)
    graph.initializer.extend(keep)
    return model.SerializeToString()


def second_stress(said: str, word: str, table: dict[str, list[str]]) -> str:
    """Add the second stress where the CMU dictionary has one for the same main stress."""
    from src.engine.voice_spelling import _VOWEL
    vowels = list(_VOWEL.finditer(said))
    main_ = [m.start() > 0 and said[m.start() - 1] == "ˈ" for m in vowels]
    for pattern in table.get(word, []):
        if len(pattern) == len(vowels) and [c == "1" for c in pattern] == main_:
            for m, c in reversed(list(zip(vowels, pattern))):
                if c == "2":
                    said = said[:m.start()] + "ˌ" + said[m.start():]
            break
    return said


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("tag")
    parser.add_argument("source", type=Path)
    parser.add_argument("letters", type=Path, nargs="?")
    parser.add_argument("--kind", choices=("half", "quarter", "timed"), default="half")
    parser.add_argument("--stress", type=Path)
    parser.add_argument("--config", type=Path, help="the voice's JSON file, if it is not beside the model")
    parser.add_argument("--scales", type=float, nargs=3, help="noise, length and timing noise")
    parser.add_argument("--out", type=Path, default=VOICES, help="another folder, to try a voice")
    options = parser.parse_args()
    if options.tag == "engine":
        folder = VOICES / "engine"
        print(pack(folder / "engine.bin", (options.source / "ort-wasm-simd-threaded.wasm").read_bytes()), "bytes")
        shutil.copyfile(options.source / "ort.wasm.bundle.min.mjs", folder / "engine.js")
        return
    from piper.phonemize_espeak import EspeakPhonemizer
    tag, folder, voice = options.tag, options.out / options.tag, language(options.tag)["voice"]
    shutil.rmtree(folder, ignore_errors=True)
    config = json.loads((options.config or Path(f"{options.source}.json")).read_text(encoding="utf-8"))
    ids = {k: v[0] for k, v in config["phoneme_id_map"].items()}
    speaking, table = {}, {}
    if tag == "en-US":
        from src.engine.voice_spelling import synthesis_options
        speaking = synthesis_options(options.source.stem) or {}
    if options.stress:
        for line in options.stress.read_text(encoding="latin-1").splitlines():
            if line[:1].isalpha():
                name, sounds = line.split(None, 1)
                table.setdefault(name.split("(")[0].lower(), []).append("".join(c for c in sounds if c.isdigit()))
    model = shrink(options.source, options.kind, speaking.get("speaker_id"))
    parts = [f"model-{n}.bin" for n in range(-(-len(model) // PART))]
    sizes = [pack(folder / name, model[n * PART:(n + 1) * PART]) for n, name in enumerate(parts)]
    sizes.append(pack(folder / "letters.bin", options.letters.read_bytes()))
    speller, words = EspeakPhonemizer(), {}
    if tag == "en-US":
        from record import spell_for_voice  # the app's own spelling, with its stress table
        import re
        for word in read_words(tag):
            said = ["".join(spell_for_voice(list(re.sub("o(?=[ɪɹ])", "ɔ", re.sub(r"[|\s_∅]", "", v["ipa"]))), voice["model"], word["word"], True))
                    for v in word["variants"] if v.get("ipa")]
            said = [second_stress("".join(c for c in unicodedata.normalize("NFD", s) if c in ids), word["word"], table) for s in said]
            if said:
                words[word["word"]] = said[0] if len(set(said)) == 1 else said
    for word in [] if words else read_words(tag):
        form = word["variants"][0].get("form", word["word"])
        spoken = "".join("".join(s) for s in speller.phonemize(voice["sounds"], form))
        # Inside a sentence, small words such as "am" and "les" carry no stress.
        if beside := {"de": "Haus", "fr": "Paul"}.get(tag):
            inside = "".join("".join(s) for s in speller.phonemize(voice["sounds"], f"{beside} {form} {beside}")).split()
            spoken = inside[1] if len(inside) == 3 else spoken
        spoken = "".join(c for c in unicodedata.normalize("NFD", spoken) if c in ids and c not in " .,?!;:-")
        if spoken:
            words[word["word"]] = spoken
    (folder / "voice.json").write_text(json.dumps({
        "rate": config["audio"]["sample_rate"], "hop": config.get("hop_length", 256), "scales": options.scales or [speaking.get("noise_scale", 0.4), speaking.get("length_scale", 1.0), speaking.get("noise_w_scale", 0.3)], "ids": ids, "parts": parts,
        "words": words}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(tag, options.kind, "voice", sum(sizes[:-1]), "letters", sizes[-1], "words", (folder / "voice.json").stat().st_size)


if __name__ == "__main__":
    main()
