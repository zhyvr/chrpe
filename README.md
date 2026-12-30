<p align="center"><a href="https://chrpe.com"><img src="og.png" alt="Chrpe" width="720"></a></p>

# Chrpe

Speech to text in 75 languages, right in the browser. Record your voice, or drop in an audio or video file: the recognition
runs on your own device, so no audio ever leaves it.

*Chrpe* (چرپە) is Kurdish for "whisper".

**[chrpe.com](https://chrpe.com)**

- The words appear while you speak. Click one to hear it again.
- Copy the text, or save it as a file.
- Takes MP3, WAV, M4A, MP4, WebM and any other audio or video that your browser can play.
- Recognizes the language by itself, or you pick it, down to scripts and dialects, even while you record.
- The page itself comes in 78 languages.
- Opens and works without internet once a language has loaded.
- On a phone it can be added to the home screen, and then opens like an app.
- No account, and nothing to install or build.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer, and no packages:

```bash
git clone https://github.com/zhyvr/chrpe.git
cd chrpe
node server.js
```

Then open http://localhost:3000. For another port: `node server.js 8080`.

### On a host for static files

Hosts such as Cloudflare work, too: upload the folder as it is. The host has to send the headers in `_headers`, and
`index.html` for the addresses in `_redirects`, such as `/ckb`. Cloudflare reads both files by itself. Turn on its "Always Use
HTTPS": browsers don't allow the microphone without HTTPS.

### Under your own address

Replace `https://chrpe.com` in `index.html`, `sitemap.xml` and `robots.txt`. If you change the code, link the GitHub button to
yours (in `index.html`): your visitors are entitled to the source under the GPL.

## Languages

All texts are in `languages.json`, under `pages`. Found a mistake in your language? Correct it there and open a pull request:
the translations have not been proofread by native speakers yet. What is in {braces} gets filled in and has to stay.

To add a language, copy the block of another one and add its address to `index.html` (a line with `hreflang`),
`sitemap.xml` and `_redirects`. If it's written from right to left, add it to the list in `js/first.js`, too. The English
texts are also in `index.html`, so that they show at once.

## How it works

- The recognition is [TinyASR](https://github.com/dkaraush/tinyasr), compiled to WebAssembly. It runs in workers, on up to four
  processor cores.
- The models for the languages (30 to 40 MB each) come from [Hugging Face](https://huggingface.co/TelegramMessenger/TinyASR)
  when a language is first needed, and stay in the browser.
- The fonts come from Google Fonts. The page talks to no other sites, and neither of the two gets any audio.
- What you pick is remembered in your browser only.

| Files | What they are |
| --- | --- |
| `index.html`, `css/`, `js/` | the page; `js/main.js` ties it together. `index.html` lists the files it needs, so that they load at once: add a new one there, too |
| `manifest.webmanifest`, `icons/` | the name and icon on a phone's home screen |
| `sw.js` | keeps the page's files for use without internet; a new file in `js/` or `workers/` has to be added to its list |
| `languages.json` | the models, the languages and all texts |
| `workers/` | recognition, language detection and microphone, off the main thread |
| `engine/`, `models/` | TinyASR's WebAssembly builds, and the small models that every visit needs |
| `server.js` | the web server |
| `_headers`, `_redirects` | the headers to send, and the addresses of the languages for Cloudflare |

## License and credits

[GPL-3.0-or-later](LICENSE). Chrpe is made by [zhyvr](https://zhyvr.com). It is a modified version (December 2026) of the web
demo of [TinyASR](https://github.com/dkaraush/tinyasr) by dkaraush, which the engine, the models and the workers come from.

- The models were trained primarily on [YODAS v3](https://huggingface.co/datasets/espnet/yodas3) (ESPnet,
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)), the Uzbek one together with [kotib.ai](https://kotib.ai/).
- Speech is found with [Silero VAD](https://github.com/snakers4/silero-vad) ([MIT](models/LICENSE-silero-vad.txt)).
- The fonts are Geist and Geist Mono (SIL Open Font License).
