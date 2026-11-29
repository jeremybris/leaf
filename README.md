# Leaf Book Library

A book library and reader for Windows and Android. Leaf scans the folders you choose, leaves your files where they are, and keeps its catalog, reading positions and notes on your own computer.

## Screenshots

The library:

![The library's home page, with the recently opened books and the favorites](docs/screenshots/library-home.webp)

A black-and-white comic in the reader, and the same pages with colorization on:

![Two pages of a black-and-white comic in the reader](docs/screenshots/reader-black-and-white.webp)

![The same two pages, colorized](docs/screenshots/reader-colorized.webp)

## Features

- **Formats**: EPUB, KEPUB, MOBI, AZW3, AZW, FB2, PDF, comic archives (CBZ, CBR, CB7, CBT, ZIP, RAR, 7z), picture books and audiobooks (M4B, MP3, M4A, OPUS, OGG, FLAC).
- **Library**: several library folders, collections, favorites, profiles, filters and sorting, duplicate finding, covers made from the first page, and book details looked up from online catalogs.
- **Reader**: single page, two pages, continuous scroll and manga layouts; search; contents; fullscreen on one monitor or across two.
- **Notes**: highlights and annotations, a pen for PDFs and pictures, a dictionary pop-up and a Lexicon of saved words.
- **Extras that run on your computer**: summaries with a local language model, a voice reader, and colorization of black-and-white comics.
- **PDF Tools and Convert**: crop, number, combine, split, watermark, redact and more; convert between book formats.
- **Sharing**: read one computer's library from another over your network, protected by a PIN.
- **Customization**: your own colors, and animations you can turn off.

## Install

Download the latest installer or the portable zip from [Releases](https://github.com/jeremybris/leaf/releases). The installer is unsigned, so Windows SmartScreen asks once. **Settings > Application > Search for an Update** finds later versions.

### Android

Download the `.apk` from the same [Releases](https://github.com/jeremybris/leaf/releases) page and open it on the phone (Android 8 or newer; Android asks you to allow installing from that source). Leaf asks once for access to the phone's files, because it reads your books where they are. The Android app is the same Leaf with the Windows-only parts rebuilt or left out: see [android/README.md](android/README.md).

## Build from Source

Requires Node.js 20.19 or newer.

```
npm install
npm run build
npm run desktop
```

`npm run dist` makes the Windows installer in `release/`. `npm test` runs the tests. The Android app is built from `android/` (see [android/README.md](android/README.md)).

## More

How each feature works, and the history of changes, is in [docs/DETAILS.md](docs/DETAILS.md).

## Credits

Leaf is built with Electron, nodejs-mobile (on Android), PDF.js, epub.js, foliate-js, libarchive.js, node-unrar-js, pdf-lib, Tesseract.js, music-metadata, ONNX Runtime and node-llama-cpp. The dictionary comes from Open English WordNet, and the bundled fonts are under the SIL Open Font License. Full notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## License

Copyright (c) 2026 jeremybris. All rights reserved.

You may read the source and run the official releases. Anything else (copying, changing, redistributing, commercial use) needs permission first: open an [issue](https://github.com/jeremybris/leaf/issues). Leaf is intended to be published under the Apache License 2.0 at a later date. See [LICENSE](LICENSE).
