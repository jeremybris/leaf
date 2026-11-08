// Summaries (the ⓘ beside the title in the reader): which pages a chapter or a section runs over, what the
// summary dialog is titled, and how the summary's text is laid out. The summary itself is made in the main
// process (src/main/summary), on this computer.
import { headingsForPage } from './sections.js';

// The pages a chapter or section covers, from where it begins to just before the next one (the next chapter
// bounds a section too). Returns null when the book has no chapters (or sections). A page before the first
// chapter is "the pages before the first chapter".
export function pageRangeFor(kind, chapters, sections, page, total) {
  const list = kind === 'section' ? sections : chapters;
  if (!list?.length) return null;
  const last = Math.max(1, Number(total) || 1), { chapter, section } = headingsForPage(chapters, sections, page);
  if (kind === 'chapter') {
    if (!chapter) return { from: 1, to: Math.max(1, Math.min(last, chapters[0].page - 1)), label: 'the pages before the first chapter' };
    const index = chapters.indexOf(chapter), next = chapters[index + 1];
    return { from: chapter.page, to: next ? Math.max(chapter.page, next.page - 1) : last, label: chapter.label };
  }
  if (!section) {
    // Inside a chapter but before its first section (or before any section at all): the pages up to the first section that follows.
    const following = sections.find(candidate => candidate.page > page), start = chapter ? chapter.page : 1;
    return { from: start, to: Math.max(start, Math.min(last, (following ? following.page : last + 1) - 1)), label: chapter ? 'the start of ' + chapter.label : 'the pages before the first section' };
  }
  const chapterEnd = chapter ? (chapters[chapters.indexOf(chapter) + 1]?.page ?? last + 1) - 1 : last;
  const following = sections.find(candidate => candidate.page > section.page);
  return { from: section.page, to: Math.max(section.page, Math.min(chapterEnd, (following ? following.page : last + 1) - 1, last)), label: section.label };
}

export function pagesLabel(first, last, labelFor = page => String(page)) { return first === last ? 'page ' + labelFor(first) : 'pages ' + labelFor(first) + '–' + labelFor(last); }

export function summaryTitle(kind, label) {
  if (/^the (pages|start) /.test(label || '')) return 'Summary of ' + label;   // (the pages before the first chapter; the start of a chapter)
  if (kind === 'chapter') return 'Summary of the chapter' + (label ? ' “' + label + '”' : '');
  if (kind === 'section') return 'Summary of the section' + (label ? ' “' + label + '”' : '');
  return 'Summary of ' + (label || 'this page');
}

const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// The summary as paragraphs, headings ("Important takeaways:") and lists ("- " lines), escaped.
export function summaryHtml(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), out = [];
  let paragraph = [], list = [];
  const flushParagraph = () => { if (paragraph.length) { out.push('<p>' + escapeHtml(paragraph.join(' ')) + '</p>'); paragraph = []; } };
  const flushList = () => { if (list.length) { out.push('<ul>' + list.map(item => '<li>' + escapeHtml(item) + '</li>').join('') + '</ul>'); list = []; } };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushParagraph(); flushList(); continue; }
    const bullet = /^[-•*]\s+(.*)$/.exec(line) || /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet) { flushParagraph(); list.push(bullet[1]); continue; }
    if (/^[A-Za-z][^.!?]{0,60}:$/.test(line)) { flushParagraph(); flushList(); out.push('<h4>' + escapeHtml(line) + '</h4>'); continue; }
    flushList(); paragraph.push(line);
  }
  flushParagraph(); flushList();
  return out.join('');
}

// How many words a text has, roughly (to tell a page of text from a picture with a caption).
export function roughWordCount(text) { return (String(text || '').match(/[\p{L}\p{N}]{2,}/gu) || []).length; }

// Lines read by the text recognizer, as paragraphs: lines of one paragraph joined, paragraphs set apart.
export function paragraphsFromLines(lines) {
  const paragraphs = [];
  let current = null, text = [];
  for (const line of lines || []) {
    const words = (line.words || []).map(word => word.text).join(' ').trim();
    if (!words) continue;
    if (current !== null && line.paragraph !== current) { paragraphs.push(text.join(' ')); text = []; }
    current = line.paragraph ?? null; text.push(words);
  }
  if (text.length) paragraphs.push(text.join(' '));
  return paragraphs.join('\n\n');
}
