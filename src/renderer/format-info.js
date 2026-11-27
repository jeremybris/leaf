// What the "?" beside the two format menus of Settings > Convert says about the format that is selected: what it is, what it can hold, and how it compares with the formats that are like it. The words are fixed (they are written here, not read from a file), so they may be put into the panel as HTML.
const INFO = {
  doc: {
    name: 'Word 97-2003 (.doc)',
    what: 'The binary document format of Microsoft Word 97 to 2003.',
    can: ['Text with styles, fonts, tables, pictures, headers and footers, footnotes, and tracked changes.', 'Opens in every version of Word and in most office programs (LibreOffice, WordPad).', 'Pages are laid out for printing: the text does not re-flow to fit a small screen the way an e-book does.'],
    versus: [['docx', 'Word (.docx) replaced it. A .docx is a zipped bundle of XML, which makes it smaller, easier to repair when damaged, and safer (it cannot carry macros unless it is a .docm). A .doc is one opaque binary file.'], ['pdf', 'A .doc can be edited but looks a little different from one computer to another (fonts, versions of Word). A PDF is fixed and looks the same everywhere, but is hard to edit.'], ['epub', 'An EPUB re-flows to the screen and suits reading; a .doc suits writing and printing.']],
  },
  docx: {
    name: 'Word (.docx)',
    what: 'The document format of Microsoft Word 2007 and later (Office Open XML): a zip file of XML parts and pictures.',
    can: ['Text with styles, fonts, tables, pictures, charts, equations, footnotes, comments and tracked changes.', 'Opens in Word, LibreOffice, Google Docs, Pages and most readers of documents.', 'Page layout is made for printing and depends on the fonts of the computer; the text does not re-flow to a small screen.'],
    versus: [['doc', 'Newer and smaller than .doc, and a damaged file can often still be opened. It holds everything a .doc does and more.'], ['pdf', 'A .docx is meant to be edited; a PDF is meant to be read and printed exactly as it is. A .docx may shift a little between programs; a PDF does not.'], ['epub', 'An EPUB re-flows to any screen and suits reading in a book app; a .docx suits writing and printing.']],
  },
  epub: {
    name: 'EPUB (.epub)',
    what: 'The open standard for e-books (a zip file of XHTML pages, CSS styling and pictures), kept by the W3C.',
    can: ['Re-flowable text: the reader chooses the font, its size, the margins and the colors, and the pages adapt to any screen.', 'A contents list, metadata (title, author, series, language), a cover, embedded fonts, links and notes; EPUB 3 adds audio, video, math and fixed layouts.', 'Read by nearly every e-reader and book app (Kobo, Apple Books, Google Play Books, Leaf); Amazon Kindles take it through Send to Kindle.'],
    versus: [['mobi', 'Newer and richer than MOBI: it understands modern CSS, embedded fonts and EPUB 3 features, and it is an open standard, where MOBI is Amazon\'s old format.'], ['kepub', 'A KEPUB is an EPUB with extra markup for Kobo. The text is the same; Kobo adds its own reading features to a KEPUB.'], ['pdf', 'A PDF keeps the printed page as it is, which is right for fixed layouts (forms, magazines) but hard to read on a small screen. An EPUB re-flows, which is right for novels and text.'], ['docx', 'A .docx is made for editing and printing; an EPUB is made for reading.']],
  },
  kepub: {
    name: 'KEPUB (Kobo)',
    what: 'Kobo\'s own version of EPUB (.kepub.epub): an EPUB whose text is cut into numbered spans that Kobo e-readers use.',
    can: ['Everything an EPUB holds (re-flowable text, contents, cover, metadata, fonts).', 'On a Kobo: reading statistics, the time left in a chapter and in the book, quicker and more accurate page turns, and finer highlights.', 'Other programs mostly open it as a plain EPUB, but the extra markup does nothing there.'],
    versus: [['epub', 'The same book in the same open container; a KEPUB only adds Kobo\'s markup. Use EPUB to read anywhere, KEPUB for the best result on a Kobo.'], ['mobi', 'MOBI belongs to Amazon\'s Kindle and does not work on a Kobo; a KEPUB is the Kobo equivalent and keeps modern styling.'], ['pdf', 'A PDF is fixed and does not re-flow on a Kobo\'s small screen; a KEPUB does.']],
  },
  mobi: {
    name: 'MOBI (.mobi)',
    what: 'An older e-book format from Mobipocket, bought by Amazon and used by Kindles; MOBI 6 is the original and KF8 the newer form.',
    can: ['Re-flowable text with a contents list, bookmarks, notes and a cover.', 'MOBI 6 knows only a small part of HTML and CSS and has no embedded fonts; KF8 (AZW3) understands more.', 'Read by Kindles and many apps, and by Leaf. Amazon no longer sends MOBI to Kindles and prefers EPUB.'],
    versus: [['epub', 'EPUB is the open successor: better styling, embedded fonts, richer layout and wider support. A MOBI is the safer choice only for old Kindles.'], ['kepub', 'KEPUB is the Kobo counterpart. MOBI does not open on a Kobo.'], ['pdf', 'A PDF keeps the page fixed; a MOBI re-flows to the screen like other e-books, but with less control over the design.']],
  },
  pdf: {
    name: 'PDF (.pdf)',
    what: 'Adobe\'s fixed-layout page format, now an ISO standard: every page is kept exactly as designed.',
    can: ['The same look on every computer and printer: fonts, layout, pictures and vector drawings are embedded.', 'Searchable text (when it has any), links, a contents list, forms, notes and highlights, passwords and encryption.', 'A scanned book is a PDF of pictures, so it has no text to select until it is read by text recognition.', 'Pages do not re-flow: on a phone or small e-reader the person zooms and pans.'],
    versus: [['epub', 'An EPUB re-flows and is better on small screens; a PDF is better when the layout matters (comics, magazines, textbooks, forms).'], ['docx', 'A .docx is easy to edit; a PDF is hard to edit but looks identical everywhere.'], ['cbz', 'A comic archive (.cbz) is just the page pictures; a PDF can also hold text, links and a contents list, at the cost of a larger and more complicated file.'], ['images', 'A PDF holds many pages in one file, with text; loose pictures are one file per page.']],
  },
  cbz: {
    name: 'Comic Archive (.cbz)',
    what: 'A zip file of page pictures (JPEG, PNG, WebP) that are shown in the order of their names; the usual format for comics and manga.',
    can: ['Every page is a picture, so the look is exactly as drawn and it opens fast with no fonts to find.', 'Details such as title, series and number can be kept in a ComicInfo.xml file inside.', 'No text, no links and no contents list: nothing to search or select (unless it is read by text recognition).', 'Read by comic apps on every system, and by Leaf.'],
    versus: [['pdf', 'Simpler and lighter than a PDF made of the same pictures, and every comic app reads it. A PDF can add text, links and a contents list.'], ['images', 'A .cbz is the loose page pictures packed into one file, in order, so they stay together.'], ['epub', 'An EPUB re-flows text; a .cbz is fixed pictures, so it cannot adapt to a small screen, but it keeps the artwork exactly.']],
  },
  images: {
    name: 'Pictures (.jpg, .png, …)',
    what: 'Loose picture files, one per page: JPEG, PNG, GIF, WebP, BMP and AVIF.',
    can: ['JPEG: small files for photographs, with some loss of quality. PNG: no loss, sharp for text and line art, larger files, and transparency.', 'WebP and AVIF: smaller than JPEG and PNG at the same quality (AVIF the smallest), but not understood by every old program. GIF: 256 colors and simple animation. BMP: no compression, very large.', 'No text, links or contents: each file is just a picture, and the order of the pages is the order of the names.'],
    versus: [['cbz', 'A .cbz packs the same pictures into one file in order, which is easier to keep and read than a folder of pictures.'], ['pdf', 'A PDF puts the pictures on pages of one file (and can hold text); loose pictures are separate files with no page size.']],
  },
};
const esc = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const formatInfoIds = () => Object.keys(INFO);
// The words for the "?" beside the menu that holds `id`, as HTML ('' for a format it knows nothing about). `labels` (id -> name) names the formats it is compared with.
export function formatHelpHtml(id, labels = {}) {
  const info = INFO[id]; if (!info) return '';
  const nameOf = other => (INFO[other] && INFO[other].name) || labels[other] || other;
  return '<p><strong>' + esc(info.name) + '</strong>: ' + esc(info.what) + '</p>'
    + '<p><strong>What It Can Do</strong></p><ul>' + info.can.map(line => '<li>' + esc(line) + '</li>').join('') + '</ul>'
    + '<p><strong>Compared With Similar Formats</strong></p><ul>' + info.versus.map(([other, line]) => '<li><b>' + esc(nameOf(other)) + '</b>: ' + esc(line) + '</li>').join('') + '</ul>';
}
