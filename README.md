# RAAWR

**Read Along, A World Revealed**

A ready and accessible word reader: a free reading helper for people with dyslexia, for people with other reading difficulties, and for anyone learning to read. Letters are colored by where the mouth makes their sound, and a moving mouth shows how.

It runs at [raawr.com](https://raawr.com) as a preview. It is not finished: many pronunciations, recordings and translations have not been checked by native speakers.

## What is here

- `site/`: the Reader, with its language sets (American English, German, French, Latin American and European Spanish, Nepali, and two betas in early development: Filipino and Brazilian Portuguese), their recordings, and the voices that read typed text on the device. The files are served as they are written, so they are also the source. raawr.com is built with an optional list of words for which the boards give no tile hint (`tools/no-tiles.json`). This copy is built without it, so a few board hints, version numbers and check numbers differ from the live site. Everything else is the same.
- `tools/`: the Python scripts that make the language packs. They show how the files were made; the recordings and word lists they start from are not all here, so they don't run from this copy alone.
- `mouth-source/`: the script that took the mouth shapes from VocalTractLab. Its output was then changed for this project.
- `FORMAT.md`: how a language pack is built.

## Try it

    cd site
    python3 -m http.server 8000

Then open http://localhost:8000/en-us/ . Saving a language for offline use needs the headers in `site/_headers`, which this simple server doesn't send.

## Licenses

| Part | License |
|---|---|
| Code, page and moving mouth | GNU GPL, version 3 (`LICENSE`) |
| Word lists and pronunciations (`words` and `passages` files) | CC BY-SA 4.0 (`LICENSES/CC-BY-SA-4.0.txt`) |
| Recordings (`audio` files) and stories | CC BY 4.0 (`LICENSES/CC-BY-4.0.txt`) |

Some files have other free licenses, such as the font (SIL OFL 1.1), the 3D head (Apache 2.0) and the speech engine (MIT). Every source, its makers and its license are listed in [`site/licenses.html`](site/licenses.html). Please keep those credits, and credit this project as “Reader, by Dyslexia Reader Project contributors”.

There is no warranty. The mouth view is a teaching picture, not a medical one.
