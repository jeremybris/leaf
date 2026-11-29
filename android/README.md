# Leaf Book Library for Android

The Android app is the same Leaf: the program that runs under Electron on Windows (`src/main`) runs inside the app in an embedded Node runtime ([nodejs-mobile](https://github.com/nodejs-mobile/nodejs-mobile)), and the same page (`src/renderer`) is shown in a web view. Nothing of Leaf was rewritten; the parts that are Windows' own were rebuilt for a phone or left out.

## How it fits together

| Part | File |
|---|---|
| The app: web view, native hooks, unpacking Leaf's files, starting Node | `app/src/main/java/io/github/jeremybris/leaf/MainActivity.java` |
| Starts the Node runtime (JNI) | `app/src/main/cpp/native-lib.cpp` |
| Where Node starts; swaps in the stand-ins below | `node/main-android.cjs` |
| Stand-in for the `electron` module, and the bridge between page and program | `node/electron-shim.cjs` |
| The page's side of the bridge, the file and folder picker, Back, reading aloud | `node/page-bridge.js` |
| What the embedded Node lacks (it has no Unicode library) | `node/polyfills.cjs` |
| Search for an Update, for an `.apk` | `node/updater-android.cjs` |
| The colorization model and pictures, done by the phone (ONNX Runtime for Android) | `app/src/main/java/io/github/jeremybris/leaf/NativeService.java`, `node/native-service.cjs`, `node/colorizer-thread.cjs` |
| The local language model for summaries, run by the phone (llama.cpp, built into the app) | `app/src/main/cpp/llm-bridge.cpp`, `app/src/main/java/io/github/jeremybris/leaf/LlamaBridge.java`, `node/llama-service.cjs` |
| Makes the bundle of Leaf's files and copies the runtime in | `prepare.cjs` |

Electron's bridge between page and program does not exist here, so it goes over Leaf's own local web server (answered to `127.0.0.1` only): `POST /__leaf/invoke` and `/__leaf/send` from the page, server-sent events on `/__leaf/events` to the page. `src/preload/preload.cjs` is served as it is, wrapped so that its `require('electron')` is the page's side of that bridge: the page gets the same `window.leaf` as on Windows.

## What is different from Windows

- **Choosing a folder or files**: Leaf draws its own picker over the phone's storage. Android asks once for "All files access", because Leaf reads your books where they are.
- **Back** closes what is open (a menu, a dialog, the reader); with nothing open, Leaf goes to the background.
- **The reading interface is the compact one** (`src/renderer/reader-compact.js`): the top bar has the Reading Tools button, the table of contents, the page orientation and the two close buttons, the bottom bar the line of the reading progress, and everything else is in the Reading Tools side menu. There are no fullscreen buttons: the app is always the whole screen. There is no window to place, no tray, no start with the phone.
- **Reading aloud** uses the phone's own voice. The downloadable voices are a Windows program and are not offered.
- **Updates**: Search for an Update downloads the `.apk` of the newest release, checks it against the size and SHA-256 that GitHub lists, and asks Android to install it.
- **Remove** moves a file into Leaf's own Trash folder (Android has no Recycle Bin).
- **Colorization** of black-and-white comics is in the app, with its model (about 128 MB of the download). On Windows the model is run by a native Node module in a process of its own and Electron turns pictures into pixels; here the phone does both (ONNX Runtime for Android and Android's own picture code, asked over a socket on 127.0.0.1 that only Leaf knows the word of), and Leaf's own colorizer and its worker are used as they are, the worker in a thread. It runs on the processor: expect several seconds a page, more on a slow phone. Colorize Entire Book is not there (it is work of the hidden second window).
- **Summaries** by the local language model work as on Windows: download the model in Settings > Application (about 1.1 GB; it needs about 1.5 GB of free memory while it works). On Windows the model is run by node-llama-cpp, which has no Android build; here llama.cpp is built into the app and the phone runs the model on its processor, and Leaf's own summary code is used as it is. A summary of a page or two takes around a minute, more on a slow phone.
- **Not available**: printing, the menu bar (File, Edit, View, Window, Help) and what is reachable only from it, and opening a folder in a file manager.
- **Not tried on Android**: PDF Tools, Convert, sharing a library from the phone, and work that Windows does in a hidden second window (finding panels and contents of comics in the background).

## Build

Needs JDK 17, the Android SDK (platform 35, build-tools, NDK 26.3, CMake 3.22) and the nodejs-mobile Android zip, unpacked. For summaries by the local language model it also needs the source of [llama.cpp](https://github.com/ggml-org/llama.cpp): set the environment variable `LEAF_LLAMA_CPP` to its folder before running Gradle (the release is built with the llama.cpp that node-llama-cpp 3.22.1 carries, `node_modules/node-llama-cpp/llama/gitRelease.bundle`, which `git clone` unpacks). Without it the app is built without them.

```
npm install
npm run build
node android/prepare.cjs --nodejs-mobile <unpacked nodejs-mobile folder> --modules node_modules --dictionary <leaf-dictionary.dat> --models <folder with manga-colorizer.onnx>
cd android
gradle assembleRelease
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`. On Windows, build from a short path (the NDK build fails under long paths).

To sign with your own key, point `LEAF_ANDROID_KEY_PROPERTIES` at a file with `storeFile`, `storePassword`, `keyAlias` and `keyPassword`; without it the debug key is used. The key is never in the repository. Every update of an installed app must be signed with the same key.
