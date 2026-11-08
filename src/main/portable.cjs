const path = require('node:path');
// The portable Leaf (1.9.79): a folder that holds Leaf Book Library.exe and a file called portable.txt keeps everything Leaf writes (library, settings, covers, models) in LeafData beside the exe, so the folder can be carried on a stick and nothing is left on the computer it runs on.
const MARKER = 'portable.txt', DATA_FOLDER = 'LeafData';
// The data folder of a portable Leaf, or '' when this Leaf is not portable (no marker beside the exe).
function dataDir(exePath, exists) {
  try { const folder = path.dirname(String(exePath || '')); return folder && exists(path.join(folder, MARKER)) ? path.join(folder, DATA_FOLDER) : ''; } catch { return ''; }
}
const UPDATE_MESSAGE = repository => 'This is the portable Leaf, so it is not updated by an installer. Download the newest Leaf-Book-Library-Portable zip from https://github.com/' + repository + '/releases/latest and unzip it over this folder (your LeafData folder stays as it is).';
module.exports = { MARKER, DATA_FOLDER, dataDir, UPDATE_MESSAGE };
