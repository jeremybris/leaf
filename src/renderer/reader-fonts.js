// The fonts of the font menu in the reader (text books: EPUB, KEPUB, MOBI, AZW3, AZW, FB2). The five of the menu itself (Georgia, Arial, Verdana, Tahoma, Times New Roman) and the ones below are fonts of the computer; the
// BUNDLED ones come with Leaf (public/fonts, each family with its licence, SIL Open Font License 1.1) and look the same on every computer, also in a browser on a phone, where the computer's own fonts are not there.
// A value of the menu is the font-family the book is given: a bundled one is "'Merriweather', Georgia, serif", so that a book still shows in the fallback until the font file has come.

// More of the computer's fonts (they are on Windows; elsewhere the generic family after the name is used).
export const SYSTEM_FONTS = [
  ['Calibri, sans-serif', 'Calibri'], ['Cambria, serif', 'Cambria'], ['Segoe UI, sans-serif', 'Segoe UI'], ['Palatino Linotype, Palatino, serif', 'Palatino Linotype'], ['Trebuchet MS, sans-serif', 'Trebuchet MS'], ['Courier New, monospace', 'Courier New'],
];

// weight: a number, or a range for a variable font; style: normal or italic. Faces that a family does not have (Libre Baskerville has no bold italic) are made by the browser from the nearest.
export const BUNDLED_FONTS = [
  { family: 'EB Garamond', slug: 'eb-garamond', fallback: 'Georgia, serif', faces: [['EBGaramond-VariableFont_wght.woff2', '400 800', 'normal'], ['EBGaramond-Italic-VariableFont_wght.woff2', '400 800', 'italic']] },
  { family: 'Libre Baskerville', slug: 'libre-baskerville', fallback: 'Georgia, serif', faces: [['LibreBaskerville-Regular.woff2', '400', 'normal'], ['LibreBaskerville-Bold.woff2', '700', 'normal'], ['LibreBaskerville-Italic.woff2', '400', 'italic']] },
  { family: 'Libre Caslon Text', slug: 'libre-caslon-text', fallback: 'Georgia, serif', faces: [['LibreCaslonText-Regular.woff2', '400', 'normal'], ['LibreCaslonText-Bold.woff2', '700', 'normal'], ['LibreCaslonText-Italic.woff2', '400', 'italic']] },
  { family: 'Merriweather', slug: 'merriweather', fallback: 'Georgia, serif', faces: [['Merriweather-Regular.woff2', '400', 'normal'], ['Merriweather-Bold.woff2', '700', 'normal'], ['Merriweather-Italic.woff2', '400', 'italic'], ['Merriweather-BoldItalic.woff2', '700', 'italic']] },
  { family: 'Fira Sans', slug: 'fira-sans', fallback: 'Arial, sans-serif', faces: [['FiraSans-Regular.woff2', '400', 'normal'], ['FiraSans-Bold.woff2', '700', 'normal'], ['FiraSans-Italic.woff2', '400', 'italic'], ['FiraSans-BoldItalic.woff2', '700', 'italic']] },
  { family: 'Lato', slug: 'lato', fallback: 'Arial, sans-serif', faces: [['Lato-Regular.woff2', '400', 'normal'], ['Lato-Bold.woff2', '700', 'normal'], ['Lato-Italic.woff2', '400', 'italic'], ['Lato-BoldItalic.woff2', '700', 'italic']] },
  { family: 'OpenDyslexic', slug: 'opendyslexic', fallback: 'Verdana, sans-serif', faces: [['OpenDyslexic-Regular.woff2', '400', 'normal'], ['OpenDyslexic-Bold.woff2', '700', 'normal'], ['OpenDyslexic-Italic.woff2', '400', 'italic'], ['OpenDyslexic-BoldItalic.woff2', '700', 'italic']] },
];

export const fontValue = font => "'" + font.family + "', " + font.fallback;
export const bundledFontFor = value => BUNDLED_FONTS.find(font => fontValue(font) === value) || null;

// The @font-face rules that give a document the bundled font that `value` names ('' for any other value). `base` is the address the page comes from (the fonts are at <base>/fonts/...): a book's own page is not at that address, so it has to be whole.
export function fontFaceCss(value, base = '') {
  const font = bundledFontFor(value); if (!font) return '';
  return font.faces.map(([file, weight, style]) => "@font-face{font-family:'" + font.family + "';font-style:" + style + ';font-weight:' + weight + ';font-display:swap;src:url("' + base + '/fonts/' + font.slug + '/' + file + '") format("woff2")}').join('\n');
}

// Puts the fonts into the menu, after its five: the other fonts of the computer, then the ones that come with Leaf, each name written in its own font (the faces for that are given to the page itself, and are fetched only when the menu is looked at).
export function fillFontSelect(select, doc = globalThis.document, base = globalThis.location?.origin || '') {
  const existing = new Set([...select.options].map(option => option.value));
  const group = (label, entries) => { const holder = doc.createElement('optgroup'); holder.label = label; for (const [value, name] of entries) { if (existing.has(value)) continue; const option = doc.createElement('option'); option.value = value; option.textContent = name; option.style.fontFamily = value; holder.appendChild(option); existing.add(value); } return holder; };
  select.appendChild(group('More fonts of this computer', SYSTEM_FONTS));
  select.appendChild(group('Fonts that come with Leaf', BUNDLED_FONTS.map(font => [fontValue(font), font.family])));
  let previews = doc.getElementById('leaf-font-previews');
  if (!previews) { previews = doc.createElement('style'); previews.id = 'leaf-font-previews'; doc.head.appendChild(previews); }
  previews.textContent = BUNDLED_FONTS.map(font => fontFaceCss(fontValue(font), base)).join('\n');
}
