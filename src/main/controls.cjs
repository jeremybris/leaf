'use strict';
// Help > Controls: the explanation of how to bring up the reading interface, turn the page, rotate the pages and draw with the pen, and the menu item that opens it.
// One list of text serves the in-app dialog (it is sent to the page, which underlines the title of each section) and a plain message box (for a window that has no dialog of its own, such as a shared library's: the title is underlined with a line of dashes).

const SECTIONS = [
  {
    heading: 'The Reading Interface',
    items: [
      ['Tab key', 'Press the Tab key to show the reading interface, and press it again to hide it (the reading interface is the bars at the top and the bottom of the reader). The Tab key does not move through the buttons of the interface; it only shows and hides it. (While you are typing in the search box or the page number box, Tab does nothing.)'],
      ['Right click', 'Right click anywhere in the reader to show the reading interface, and right click again to hide it. (With a mouse or a pen, a click in the middle of the page does not hide it: the right click and the Tab key do.)'],
      ['Zooming out', 'The page never zooms out beyond 100%. When you zoom out from a zoomed-in page it stops at 100%. Zoom out once more (hold Ctrl and turn the mouse wheel down, or pinch in again), after a short pause, and the reading interface appears instead. It also appears when you try to zoom out and the page is already at 100%.'],
      ['Hiding it', 'Right click, or press the Tab key. On a touch screen, tap the page with a finger anywhere that is not in the 20% at the left or right edge of the window (those edges turn the page) to hide it; a mouse click or a pen\'s tap in the middle of the page does nothing, so you cannot dismiss it by accident while reading.'],
      ['It stays', 'Once the reading interface has appeared it stays on the screen until you dismiss it.'],
      ['The screen stays on', 'While a book is open the screen of the computer stays on: it does not go dark or to sleep, and the screen saver does not start, for as long as you read, however long you leave the page still. Closing the book (or the window being put away in the tray) lets the computer go to sleep again as its settings say.'],
      ['The mouse pointer', 'While you read, the mouse pointer disappears when the mouse has been still for 3 seconds: no movement, no button pressed and no turn of the wheel. Moving the mouse, pressing a button or turning the wheel brings it back at once. It does this over the book and over the reading interface alike, and only for the mouse: a finger or a pen has no pointer to hide.'],
      ['Double click', 'Double click in the middle of the page — the middle 60% of the window, not the 20% at the left or right edge — to go fullscreen: across two monitors when two are attached, on this monitor when not. Double click again to leave fullscreen (the Esc key leaves it too). A double click at the left or right edge does not go fullscreen: at the edges every click turns a page, quick ones too, so two quick clicks there turn two pages. A double click does nothing on the reading interface itself. With the pen on, the mouse and a stylus draw instead (a finger\'s double tap still goes fullscreen), and while Highlight waits for text to be selected a double click selects a word.'],
      ['Text books', 'An EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book has no zoom and no print button at the foot of the reader: A− and A+ at the right of the foot set the size of its text, the Font box its typeface, and Ctrl+P opens the print dialog to print what is on the screen. (A PDF or a comic keeps the zoom slider and the print button.)']
    ]
  },
  {
    heading: 'Turning the Page',
    items: [
      ['Right and Left arrow keys', 'The Right arrow key goes on to the next page and the Left arrow key goes back to the previous page.'],
      ['Clicking the edges', 'Click in the left 20% of the window to go back a page, or in the right 20% to go on — with a mouse, a pen or a finger. (A document that scrolls on and on has no pages to turn this way.) There is no swipe: a finger, a pen or a mouse dragged across the page turns no page.'],
      ['Going to a page', 'Click the page number at the bottom left of the reader, type the number of the page you want and press Enter. If you click somewhere else, or type something that is not a number or a page the book does not have, the old number comes back.'],
      ['Down arrow key', 'The Down arrow key scrolls the page down; it does not show or hide the reading interface (the Tab key does that). In a document that scrolls on and on the Up arrow, Page Up, Page Down, Space, Home and End move around it too.'],
      ['Manga layouts', 'In "1 Page - Fit Both Manga", "1 Page - Fit to Height Manga", "1 Page - Fit to Width Manga", "2 Pages - Manga", "2 Pages - Manga Offset" and "Animation Mode - Manga" the book is read from right to left, so both are turned round: the Left arrow key and a click on the left edge go on, and the Right arrow key and a click on the right edge go back.']
    ]
  },
  {
    heading: 'Rotating the Pages',
    items: [
      ['Rotate', 'Under Edit at the top of the application, Rotate (Ctrl+Alt+R, which also works while the menu bar is hidden in fullscreen) turns every page of the book you are reading by 90 degrees, clockwise, each time you click it. It works for PDF books; for any other book it is not shown. Turning a book marks it up: when you close it Leaf asks whether to save the changes, and Yes saves a copy of the book in the new orientation (the original file is never changed). Turned four times the book is as it was and nothing is left to save. The pen is not available while the pages are turned, and a book with pen markings must have them saved or taken away before it is turned.']
    ]
  },
  {
    heading: 'Inserting, Deleting and Moving Pages',
    items: [
      ['Insert Pages', 'Under Edit at the top of the application, Insert Pages… (above Delete Pages) puts pictures into the PDF you are reading as new pages. Choose one picture or several: Leaf puts them in the order of the numbers in their names ("daw 4", "sdve 5" and "qwd 7" go in as 4, 5, 7, whatever the names say otherwise); the numbers only give the order. Then choose where they go: type the page they go in front of (or end) or click a page, and a line under the pictures says what will happen before you press Insert. Each picture is one page, the size of the page it goes next to, the picture as large as it goes and centred. Pictures without a number in their name cannot be put in order: a message says so, and you choose them again.'],
      ['Delete Pages', 'Under Edit at the top of the application, Delete Pages… opens a window with a small picture of every page of the PDF you are reading. Click the pages to delete (a second click takes a page off again; Shift+click adds all the pages between), or type their numbers, for example 7-8, 12. The pages after them move down to fill the gap: delete pages 7 and 8 and the old page 10 becomes page 8. A book keeps at least one page.'],
      ['Move Pages', 'Move Pages… (under Edit, below Delete Pages) works the same way: choose the pages to move, then the page they go in front of, or the end of the book. Move pages 4 and 5 in front of page 12 and pages 6 to 11 move toward the front to fill the gap, pages 4 and 5 follow them in their own order, and pages 12 and 13 come after. A line under the pictures says what will happen before you press Move.'],
      ['Keeping the changes', 'The change shows in the book at once, but the file is not changed. When you close the book Leaf asks "Do you want to save the changes?": Yes saves them in the marked up copy of the book (the copy the book already has is written over; a book without one gets a copy written beside it, and the original file is never changed); No leaves the book as it was. The four items under Edit - Rotate, Insert Pages, Delete Pages and Move Pages - are shown only while a PDF is open (they are not in the menu for any other book), and the last three are switched off for a PDF of a shared library (it is on another computer); a book with pen markings or turned pages must have them saved or taken away first. Rotate has Ctrl+Alt+R; Insert Pages, Delete Pages and Move Pages have no key (Delete is the key of text, and Ctrl+Alt with a letter is AltGr on some keyboards), so while the menu bar is hidden in fullscreen leave fullscreen with a double click to use them.']
    ]
  },
  {
    heading: 'Reading Aloud',
    items: [
      ['Speaker button', 'The speaker button (a person with sound waves) at the bottom left of the reader reads the page on screen aloud, and goes on to the next page by itself when the page is done. Download Voices in Settings > Application for the best voice; until then the voices Windows itself provides are used.'],
      ['Pause and resume', 'Click the speaker button while it reads to pause. Click it again to go on: the voice starts over from the beginning of the sentence that was cut off, so nothing is missed. If you turn to another page while the voice is paused, it goes on from the start of the page on screen — a paused summary too: the summary is left behind, and the page you turned to is read.'],
      ['Hold to stop', 'Press and hold the speaker button for three seconds to stop the reading altogether. The voice forgets where it was; the next click reads the page on screen from its beginning.'],
      ['Summaries', 'The summary pop-up (the i in a circle beside the title, then Summarize Page, Section or Chapter) has the same speaker button at its bottom left: click it and the pop-up closes and the summary is read aloud. A chapter\'s or section\'s summary is read with the book following along: the page each part of the summary tells of is brought on screen, and when the summary moves on to another page the voice waits ten seconds, turns the page, and goes on. The speaker button at the bottom left of the reader pauses and resumes a summary too, and a three-second hold stops it. Once a summary has been stopped — by the hold, by turning the page while it was paused, or by coming to its end — the voice is back to normal: the next click reads the page (or two pages) on screen from the beginning, not the summary again.']
    ]
  },
  {
    heading: 'Drawing with the Pen',
    items: [
      ['Mouse and stylus', 'With the pen on (the pen button at the top right of the reader, which is there for a PDF shown as pages and for no other book), the mouse and a stylus draw on the page; the eraser takes away the whole line it touches.'],
      ['Touch input', 'A finger does not draw. With the pen on, touch works as it always does: pinch to zoom (not in a text book, which has a text size instead), drag to move a zoomed page, tap the left and right edges to turn the page, tap the middle of the page to hide the reading interface, double tap the page to go fullscreen (or leave it), and tap a link to follow it. A finger dragged across the page turns no page: there is no swipe.']
    ]
  },
  {
    heading: 'Annotating a Book',
    items: [
      ['Selecting text', 'In an EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book, select some text (drag across it with the mouse or a finger). In a PDF, rest the pointer on the page and drag across its text with the mouse (a page that is only a picture has no text to select: press the mouse once where there is no text, wait a few seconds for the text recognizer, then drag across the words; a zoomed page is panned by dragging where there is no text, or with Alt held; a double click still goes full screen, and a drag that ends beside the page turns no page). A small menu appears over the selection: Copy puts the selected text on the clipboard; Annotate opens the Create Annotation sheet at the foot of the reader.'],
      ['Selecting with a finger', 'On a touch screen, press and hold a finger on a word of the book (a text book, or a PDF that has a text layer) for more than half a second, without moving it: the word is selected and the selection is on. Drag the finger over the words you want, in any direction, and the selection follows it. Lift the finger to end the selection: it then covers whole words, and the small menu with Copy and Annotate opens over it, as after a selection made with the mouse. Tap anywhere else in the book to cancel: the selection goes and the menu closes (a tap on a button does not cancel it, and a tap on an annotation opens that annotation as usual). No other selection or Copy bubble appears while you hold: the system\'s own word selection and Copy menu are held back, and nothing opens a Copy menu until you lift the finger. A finger that moves before the half second is up is a swipe or a pan, as always, and selects nothing. It does not work while the pen is on: the pen and a finger\'s selection never work together.'],
      ['Looking up a word', 'Select (highlight) just one word, in a text book or in a PDF that has a text layer, and a small pop-up opens under the word, beside the Copy and Annotate menu, with its definition: how it is pronounced, then each part of speech (noun, verb...) with its first meanings, an example and similar words. A word in another form, such as running, dogs or quoted, also shows the word it comes from. Show more gives the rest of the meanings. Save to Lexicon, under the meanings, keeps the word and its definition in your Lexicon (see The Lexicon below); for a word that is already saved the button reads Remove from Lexicon, in red letters, and takes the word out of the Lexicon again. Click anywhere else, press Esc, turn the page, or press the cross to close it; selecting two words or more shows no definition. The definitions come from Open English WordNet, a dictionary file (about 6 MB) that comes with Leaf; it has no words such as the, of or and, and few names. If the file is ever missing, the pop-up says so (once) and nothing else changes.'],
      ['The Lexicon', 'The Lexicon button, at the top of the library next to Scan library and Settings (an open book with a line on it), opens a pop-up menu with all the words you saved with Save to Lexicon, from A to Z: each with how it is pronounced, its definition as it was shown, the book you were reading and the day you saved it. Click a definition to see all of it; type in the search box (shown once you have six words) to find a word, a meaning or a book; Remove, clicked twice, takes a word out. Go to word, at the right of a word, opens the book at the place where you found it and marks that very word for a few seconds (the book is opened for you; a word saved before this existed has no place to go to). Click anywhere else or press Esc to close the menu. A word is kept once. Your words belong to your profile: when this computer is connected to another Leaf library and both use the same profile, the words (and the words you take out) are kept in step on both computers, within a few seconds of a change, and Go to word finds the same book on either of them.'],
      ['Creating an annotation', 'In the Create Annotation sheet choose one of the five colours and click Create. The passage is marked in that colour in the book, and the mark is clickable: click it to open the View Annotation sheet, which shows who made the annotation and when, the passage, and any note, with Edit (to change the colour or write a note under the passage) and Delete (click it twice).'],
      ['The Annotations panel', 'The marker button at the top right of the reader (a text book, or a PDF while the pen is off) opens the Annotations panel at the right. Each annotation is a card in its colour: who made it and when, the passage, its note; the page button takes you to the passage, the pen writes or changes the note, and the bin deletes the annotation (click it twice).'],
      ['Annotations and the pen', 'In a PDF the annotations and the pen do not work together: while the pen is on, text cannot be selected, annotations cannot be made or opened, and the marker button is hidden; the highlights stay on the page. Turn the pen off to annotate again. Selecting by holding a finger on the page (Selecting with a finger) is off while the pen is on, too.'],
      ['The marked up copy', 'The first annotation of a text book in the library writes a copy of the book beside it, named "<the book> (with annotations)", which carries the annotations (inside an EPUB or KEPUB; in a file beside a MOBI, AZW3, AZW or FB2) and stands in for the book in the library. The original file is never changed. Remove local copy, on the copy\'s cover menu, brings the original back. The annotations of a PDF are kept with the book in the library and are not written into a copy of the file; they go to a downloaded copy and back to the host like those of a text book.']
    ]
  },
  {
    heading: 'Listening to Audiobooks',
    items: [
      ['The player', 'An M4B, MP3, M4A, OPUS, OGG or FLAC book opens in a player instead of a page. It shows the cover, the title, the author and the narrator, the chapter that is playing, a scrubber over the whole book with the time gone and the time left (the chapters are marks on it), and the buttons below. The place is kept like a page: the book opens where you stopped, on this computer and on the host or a downloaded copy.'],
      ['Play and skip', 'Play and Pause, back and forward (10 and 30 seconds; the skip buttons are set from the choices beside them: 5, 10, 15 or 30 back and 10, 15, 30 or 60 forward), and the chapter before and after (the chapter before starts the chapter again when you are more than three seconds into it). Speed goes from 0.5 to 3 in steps of 0.05. The sleep timer stops the sound after 15, 30, 45 or 60 minutes, or at the end of the chapter.'],
      ['Bookmarks', 'Bookmark (or the B key) marks the place with the chapter and the time; the Bookmarks tab of the chapter sheet lists them, a click goes there and a bin deletes one; the B key at a place that already has a bookmark takes it away again. Bookmarks are kept like annotations: a downloaded copy and the host share them.'],
      ['The keys', 'Space or K plays and pauses; Left or J goes back, Right or L goes on; Up and Down change the volume; N and P go to the next and the previous chapter; B makes a bookmark; [ and ] slow down and speed up. The media keys of the keyboard (play, pause, next, previous) work as well, and so does the Esc key to close the book. A book you close within its last two minutes (the last tenth of a book shorter than twenty minutes) is marked read.']
    ]
  }
];

// The text for a plain message box (a title is underlined with a line of dashes).
function plainText(sections = SECTIONS) {
  return sections.map(section => section.heading + '\n' + '-'.repeat(section.heading.length) + '\n' + section.items.map(([name, text]) => '  ' + name + ': ' + text).join('\n')).join('\n\n');
}

// The menus Electron makes for an app that has none, should it be asked for.
function fallbackTemplate() {
  return [{ role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }, { role: 'help', submenu: [] }];
}

// Puts "Controls" at the top of the Help menu of `menu` (a Menu that is already made), keeping whatever else is there; asking twice does not add it twice. Returns the menu.
function addControlsToHelp(menu, MenuItem, onControls) {
  const help = menu.items.find(item => item.role === 'help' || /^&?help$/i.test(String(item.label || '')));
  const controls = () => new MenuItem({ id: 'controls', label: 'Controls', click: (_item, window) => onControls(window) });
  if (!help) { menu.append(new MenuItem({ label: '&Help', role: 'help', submenu: [{ id: 'controls', label: 'Controls', click: (_item, window) => onControls(window) }] })); return menu; }
  const submenu = help.submenu;
  if (!submenu) return menu;
  if (submenu.items.some(item => item.id === 'controls')) return menu;
  const others = submenu.items.length;
  submenu.insert(0, controls());
  if (others) submenu.insert(1, new MenuItem({ type: 'separator' }));
  return menu;
}

// Adds "Rotate" to the end of the Edit menu (a menu of its own when there is none). It is off until a PDF or a picture is open in the reader. Asking twice does not add it twice. Returns the menu.
function addRotateToEdit(menu, MenuItem, onRotate) {
  const entry = () => new MenuItem({ id: 'leaf-rotate', label: 'Rotate', accelerator: 'CommandOrControl+Alt+R', enabled: false, click: (_item, window) => onRotate(window) });
  const edit = menu.items.find(item => /^editmenu$/i.test(String(item.role || '')) || /^&?edit$/i.test(String(item.label || '')));
  if (!edit) { const at = menu.items.findIndex(item => /^filemenu$/i.test(String(item.role || '')) || /^&?file$/i.test(String(item.label || ''))); const made = new MenuItem({ label: '&Edit', submenu: [{ id: 'leaf-rotate', label: 'Rotate', accelerator: 'CommandOrControl+Alt+R', enabled: false, click: (_item, window) => onRotate(window) }] }); if (at >= 0) menu.insert(at + 1, made); else menu.append(made); return menu; }
  const submenu = edit.submenu; if (!submenu || submenu.items.some(item => item.id === 'leaf-rotate')) return menu;
  if (submenu.items.length) submenu.append(new MenuItem({ type: 'separator' }));
  submenu.append(entry());
  return menu;
}

// Adds "Insert Pages…", "Delete Pages…" and "Move Pages…" to the Edit menu, under Rotate (Edit has Electron's own "Delete", which deletes text; these are the pages of a PDF). All are off until a PDF of this computer is open in the reader. Asking twice does not add them twice. Returns the menu.
function addPageEditsToEdit(menu, MenuItem, onEdit) {
  const items = [{ id: 'leaf-insert-pages', label: 'Insert Pages…', kind: 'insert' }, { id: 'leaf-delete-pages', label: 'Delete Pages…', kind: 'delete' }, { id: 'leaf-move-pages', label: 'Move Pages…', kind: 'move' }];
  const entry = item => ({ id: item.id, label: item.label, enabled: false, click: (_item, window) => onEdit(item.kind, window) });
  const edit = menu.items.find(item => /^editmenu$/i.test(String(item.role || '')) || /^&?edit$/i.test(String(item.label || '')));
  if (!edit || !edit.submenu) return menu;
  const submenu = edit.submenu; if (submenu.items.some(item => item.id === 'leaf-insert-pages' || item.id === 'leaf-delete-pages' || item.id === 'leaf-move-pages')) return menu;
  if (!submenu.items.some(item => item.id === 'leaf-rotate') && submenu.items.length) submenu.append(new MenuItem({ type: 'separator' }));
  for (const item of items) submenu.append(new MenuItem(entry(item)));
  return menu;
}

module.exports = { SECTIONS, plainText, fallbackTemplate, addControlsToHelp, addRotateToEdit, addPageEditsToEdit };
