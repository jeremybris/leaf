'use strict';
// Writes a Word document (.docx, Office Open XML) from the common document model: headings, paragraphs with bold, italic, underline, strike, sub- and superscript, links and fonts for code, bulleted and numbered lists (nested), quotes,
// tables, pictures (JPEG, PNG, GIF, BMP), rules and page breaks, and the details of the book. Elements are written in the order the schema asks for, which Word insists on.
const { buildZip } = require('./zip.cjs');
const xml = require('./xml.cjs');
const { sniffImage, extensionForType, runsText } = require('./docmodel.cjs');

const e = xml.escapeText, a = xml.escapeAttr;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const PAGE_WIDTH = 12240, PAGE_HEIGHT = 15840, MARGIN = 1440, CONTENT = PAGE_WIDTH - 2 * MARGIN;
const MAX_EMU_WIDTH = (CONTENT / 20) * 12700, MAX_EMU_HEIGHT = ((PAGE_HEIGHT - 2 * MARGIN) / 20) * 12700 * 0.9;
const EMBEDDABLE = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/bmp']);

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="52"/><w:szCs w:val="52"/></w:rPr></w:style>
${[1, 2, 3, 4, 5, 6].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${n === 1 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/><w:szCs w:val="${[40, 32, 28, 26, 24, 22][n - 1]}"/></w:rPr></w:style>`).join('\n')}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="120" w:after="120"/><w:ind w:left="720" w:right="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style>
</w:styles>
`;

function numberingXml(orderedCount) {
  const levels = (bullet) => Array.from({ length: 9 }, (_, i) => {
    const left = 720 * (i + 1), text = bullet ? ['•', '◦', '▪'][i % 3] : '%' + (i + 1) + '.';
    const format = bullet ? 'bullet' : (['decimal', 'lowerLetter', 'lowerRoman'][i % 3]);
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr>${bullet ? '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:hint="default"/></w:rPr>' : ''}</w:lvl>`;
  }).join('');
  let out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">';
  out += `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(true)}</w:abstractNum>`;
  out += `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels(false)}</w:abstractNum>`;
  out += '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
  for (let i = 0; i < orderedCount; i++) out += `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`;
  return out + '</w:numbering>\n';
}

function writeDocx(doc) {
  const media = [], mediaOf = new Map(), links = [], linkOf = new Map();
  let drawingId = 0, orderedLists = 0;
  const rels = [];   // [{ id, type, target, external }]
  const relId = () => 'rId' + (10 + rels.length);
  const pictureRel = key => {
    if (mediaOf.has(key)) return mediaOf.get(key);
    const resource = doc.resources.get(key), info = resource && resource.data ? sniffImage(resource.data) : null;
    if (!info || !EMBEDDABLE.has(info.type)) { mediaOf.set(key, null); return null; }
    const id = relId(), name = 'image' + (media.length + 1) + extensionForType(info.type);
    media.push({ name, data: resource.data, type: info.type });
    rels.push({ id, type: 'image', target: 'media/' + name });
    const entry = { id, name, width: info.width, height: info.height };
    mediaOf.set(key, entry);
    return entry;
  };
  const linkRel = href => {
    if (linkOf.has(href)) return linkOf.get(href);
    const id = relId();
    rels.push({ id, type: 'hyperlink', target: href, external: true });
    linkOf.set(href, id);
    return id;
  };

  const rPr = run => {
    let out = '';
    if (run.href) out += '<w:rStyle w:val="Hyperlink"/>';
    if (run.code) out += '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
    if (run.b) out += '<w:b/>';
    if (run.i) out += '<w:i/>';
    if (run.smallCaps) out += '<w:smallCaps/>';
    if (run.s) out += '<w:strike/>';
    if (run.code) out += '<w:sz w:val="20"/><w:szCs w:val="20"/>';
    if (run.u && !run.href) out += '<w:u w:val="single"/>';
    if (run.sup) out += '<w:vertAlign w:val="superscript"/>';
    else if (run.sub) out += '<w:vertAlign w:val="subscript"/>';
    return out ? '<w:rPr>' + out + '</w:rPr>' : '';
  };
  const textRuns = (text, run) => {
    const pieces = String(text).split(/(\t)/), props = rPr(run);
    return pieces.filter(piece => piece !== '').map(piece => piece === '\t' ? '<w:r>' + props + '<w:tab/></w:r>' : '<w:r>' + props + '<w:t xml:space="preserve">' + e(piece) + '</w:t></w:r>').join('');
  };
  const drawing = (key, alt) => {
    const picture = pictureRel(key);
    if (!picture) return '';
    let cx = picture.width > 0 ? picture.width * 9525 : 3 * 914400, cy = picture.height > 0 ? picture.height * 9525 : 2.25 * 914400;
    const scale = Math.min(1, MAX_EMU_WIDTH / cx, MAX_EMU_HEIGHT / cy);
    cx = Math.max(9525, Math.round(cx * scale)); cy = Math.max(9525, Math.round(cy * scale));
    const id = ++drawingId;
    return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + id + '" name="Picture ' + id + '" descr="' + a(alt || '') + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + a(picture.name) + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + picture.id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  };
  const runsXml = runs => {
    let out = '';
    for (const run of runs) {
      if (run.br) out += '<w:r><w:br/></w:r>';
      else if (run.image) out += drawing(run.image.key, run.image.alt);
      else if (run.text !== undefined) {
        const inner = textRuns(run.text, run);
        out += run.href ? '<w:hyperlink r:id="' + linkRel(run.href) + '" w:history="1">' + inner + '</w:hyperlink>' : inner;
      }
    }
    return out;
  };
  const jc = align => (align === 'center' ? '<w:jc w:val="center"/>' : align === 'right' ? '<w:jc w:val="right"/>' : align === 'justify' ? '<w:jc w:val="both"/>' : '');
  const paragraph = (runs, { style = '', num = null, align = '', indent = false, extra = '' } = {}) => {
    let pPr = '';
    if (style) pPr += '<w:pStyle w:val="' + style + '"/>';
    if (num) pPr += '<w:numPr><w:ilvl w:val="' + Math.min(8, num.level) + '"/><w:numId w:val="' + num.id + '"/></w:numPr>';
    pPr += extra;
    if (indent) pPr += '<w:ind w:firstLine="360"/>';
    pPr += jc(align);
    return '<w:p>' + (pPr ? '<w:pPr>' + pPr + '</w:pPr>' : '') + runsXml(runs) + '</w:p>';
  };

  const blocksXml = (blocks, ctx = { level: 0 }) => {
    let out = '';
    for (const block of blocks) {
      switch (block.t) {
        case 'heading': out += paragraph(block.runs, { style: 'Heading' + Math.min(6, Math.max(1, block.level || 1)), align: block.align }); break;
        case 'para': out += paragraph(block.runs, { style: block.code ? 'Code' : ctx.quote ? 'Quote' : '', align: block.align, indent: block.indent && !ctx.quote }); break;
        case 'quote': out += blocksXml(block.blocks, { ...ctx, quote: true }); break;
        case 'image': { const run = drawing(block.key, block.alt); if (run) out += '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' + run + '</w:p>'; break; }
        case 'rule': out += '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>'; break;
        case 'pagebreak': out += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'; break;
        case 'list': out += listXml(block, ctx); break;
        case 'table': out += tableXml(block, ctx); break;
        default: break;
      }
    }
    return out;
  };
  const listXml = (list, ctx) => {
    const level = ctx.level || 0;
    let id = 1;
    if (list.ordered) { orderedLists++; id = orderedLists + 1; }
    let out = '';
    for (const item of list.items) {
      let first = true;
      for (const block of item.blocks) {
        if (first && (block.t === 'para' || block.t === 'heading')) { out += paragraph(block.runs, { style: 'ListParagraph', num: { id: ctx.numId && !list.ordered ? 1 : id, level } }); first = false; }
        else if (block.t === 'list') { out += listXml(block, { ...ctx, level: level + 1 }); first = false; }
        else { out += blocksXml([block], ctx); first = false; }
      }
    }
    return out;
  };
  const tableXml = (table, ctx) => {
    const columns = Math.max(1, ...table.rows.map(row => row.reduce((sum, cell) => sum + (cell.colspan || 1), 0)));
    const width = Math.floor(CONTENT / columns);
    let out = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="' + CONTENT + '" w:type="dxa"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>' + '<w:gridCol w:w="' + width + '"/>'.repeat(columns) + '</w:tblGrid>';
    table.rows.forEach((row, rowIndex) => {
      out += '<w:tr>' + (rowIndex === 0 && row.every(cell => cell.header) ? '<w:trPr><w:tblHeader/></w:trPr>' : '');
      for (const cell of row) {
        const span = Math.max(1, cell.colspan || 1);
        let inner = blocksXml(cell.blocks.map(block => (cell.header && block.t === 'para' ? { ...block, runs: block.runs.map(run => (run.text !== undefined ? { ...run, b: true } : run)) } : block)), { ...ctx, level: 0 });
        if (!inner.endsWith('</w:p>')) inner += '<w:p/>';
        out += '<w:tc><w:tcPr><w:tcW w:w="' + width * span + '" w:type="dxa"/>' + (span > 1 ? '<w:gridSpan w:val="' + span + '"/>' : '') + '</w:tcPr>' + inner + '</w:tc>';
      }
      out += '</w:tr>';
    });
    return out + '</w:tbl><w:p/>';
  };

  let body = '';
  if (doc.cover) { const run = drawing(doc.cover, 'Cover'); if (run) body += '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' + run + '</w:p><w:p><w:r><w:br w:type="page"/></w:r></w:p>'; }
  doc.sections.forEach((section, index) => {
    if (index > 0 && section.title) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    body += blocksXml(section.blocks);
  });
  if (!body.endsWith('</w:p>')) body += '<w:p/>';
  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ' + NS + '><w:body>' + body + '<w:sectPr><w:pgSz w:w="' + PAGE_WIDTH + '" w:h="' + PAGE_HEIGHT + '"/><w:pgMar w:top="' + MARGIN + '" w:right="' + MARGIN + '" w:bottom="' + MARGIN + '" w:left="' + MARGIN + '" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>\n';
  const types = { image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink' };
  const relsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>' +
    rels.map(rel => '<Relationship Id="' + rel.id + '" Type="' + types[rel.type] + '" Target="' + a(rel.target) + '"' + (rel.external ? ' TargetMode="External"' : '') + '/>').join('') + '</Relationships>\n';
  const extensions = [...new Set(media.map(item => item.name.split('.').pop()))];
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    extensions.map(ext => '<Default Extension="' + ext + '" ContentType="' + (ext === 'jpg' ? 'image/jpeg' : 'image/' + ext) + '"/>').join('') +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>\n';
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + e(doc.meta.title || '') + '</dc:title><dc:creator>' + e((doc.meta.authors || []).join('; ')) + '</dc:creator>' + (doc.meta.description ? '<dc:description>' + e(doc.meta.description) + '</dc:description>' : '') + (doc.meta.language ? '<dc:language>' + e(doc.meta.language) + '</dc:language>' : '') + '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + now + '</dcterms:modified></cp:coreProperties>\n';
  return buildZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>\n' },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/_rels/document.xml.rels', data: relsXml },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: numberingXml(orderedLists) },
    { name: 'word/settings.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>\n' },
    { name: 'docProps/core.xml', data: core },
    { name: 'docProps/app.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Leaf Book Library</Application></Properties>\n' },
    ...media.map(item => ({ name: 'word/media/' + item.name, data: item.data, store: true })),
  ]);
}

module.exports = { writeDocx };
