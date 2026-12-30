// Excel のファイル（.xlsx）の読み書き。中身は、XML と画像を ZIP にまとめた物。

const utf8 = new TextEncoder();

// ---------- ZIP ----------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = (bytes) => ~bytes.reduce((c, b) => CRC[(c ^ b) & 255] ^ (c >>> 8), -1) >>> 0;

// 数を、決まったバイト数で並べる（[値, バイト数] の列）
function pack(fields) {
  const out = [];
  for (const [value, size] of fields) for (let i = 0; i < size; i++) out.push(Math.floor(value / 256 ** i) & 255);
  return new Uint8Array(out);
}

// files … { 名前: Uint8Array }。縮めずにまとめる（中身のほとんどは JPEG なので、縮めても変わらない）
function zip(files) {
  const [body, index] = [[], []];
  let at = 0;
  for (const [path, bytes] of Object.entries(files)) {
    const name = utf8.encode(path);
    const common = [[20, 2], [0, 2], [0, 2], [0, 2], [0x21, 2], [crc32(bytes), 4], [bytes.length, 4], [bytes.length, 4], [name.length, 2], [0, 2]];
    const head = pack([[0x04034b50, 4], ...common]);
    body.push(head, name, bytes);
    index.push(pack([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), name);
    at += head.length + name.length + bytes.length;
  }
  const size = index.reduce((n, b) => n + b.length, 0);
  const count = Object.keys(files).length;
  return [...body, ...index, pack([[0x06054b50, 4], [0, 4], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2]])];
}

// 返すのは「名前を渡すと、中身の文字を返す関数」
async function unzip(blob) {
  const view = new DataView(await blob.arrayBuffer());
  let end = view.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('ZIP ではない');
  const entries = new Map();
  for (let i = view.getUint16(end + 10, true), p = view.getUint32(end + 16, true); i > 0; i--) {
    const length = view.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(view.buffer, p + 46, length));
    entries.set(name, { method: view.getUint16(p + 10, true), size: view.getUint32(p + 20, true), at: view.getUint32(p + 42, true) });
    p += 46 + length + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return async (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
    const data = new Blob([new Uint8Array(view.buffer, start, entry.size)]);
    return entry.method ? new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : data.text();
  };
}

// ---------- 書き出し ----------

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU = 9525; // 1 画素
const HEAD_HEIGHT = 24;

const escape = (text) => text.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const letter = (i) => String.fromCharCode(65 + i); // shortcut: 26 列まで。それより増やすときに直す

const rels = (list) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${
  list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}">
<fonts count="2"><font><sz val="11"/><name val="Yu Gothic"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Yu Gothic"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4A4039"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
const [PLAIN, TEXT, HEADER] = [0, 1, 2]; // TEXT は「文字列」の書式。「2023-11」と打っても、日付に変えられない

/**
 * columns … [{ name, width, number }]（number の列だけ、数として扱う）
 * rows … 列の順の値。空は null
 * images … rows と同じ順の { bytes, width, height }（JPEG）。imageColumn 番目の列の、マスに収まる大きさで置く
 */
export function writeXlsx({ columns, rows, images, imageColumn, rowHeight }) {
  const styleOf = (c) => (columns[c].number ? PLAIN : TEXT);
  const cell = (value, r, c, style) => {
    const at = `r="${letter(c)}${r}" s="${style}"`;
    if (value === null || value === '') return `<c ${at}/>`;
    return typeof value === 'number' ? `<c ${at}><v>${value}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
  };
  const sheet = `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${columns.map(({ width }, c) => `<col min="${c + 1}" max="${c + 1}" width="${width}" style="${styleOf(c)}" customWidth="1"/>`).join('')}</cols>
<sheetData><row r="1" ht="${HEAD_HEIGHT}" customHeight="1">${columns.map(({ name }, c) => cell(name, 1, c, HEADER)).join('')}</row>${
  rows.map((row, i) => `<row r="${i + 2}" ht="${rowHeight}" customHeight="1">${row.map((v, c) => cell(v, i + 2, c, styleOf(c))).join('')}</row>`).join('')}</sheetData>
${images.length ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;

  const pictures = [...new Set(images)]; // 同じ絵（看板）は 1 つだけ入れる
  // 絵の左上と右下の角
  const corner = (name, i, x, y) => `<xdr:${name}><xdr:col>${imageColumn}</xdr:col><xdr:colOff>${Math.round((4 + x) * EMU)}</xdr:colOff><xdr:row>${i + 1}</xdr:row><xdr:rowOff>${Math.round((4 + y) * EMU)}</xdr:rowOff></xdr:${name}>`;
  // シートの左上からの位置。Excel は使わないが、macOS のプレビューはこちらを見る（0 だと、絵がすべて左上に重なる）
  const left = columns.slice(0, imageColumn).reduce((n, { width }) => n + width * 8 + 5, 4);
  const top = (i) => ((HEAD_HEIGHT + rowHeight * i) * 4) / 3 + 4; // 行の高さはポイント
  const drawing = `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${
    images.map((image, i) => `<xdr:twoCellAnchor editAs="oneCell">${corner('from', i, 0, 0)}${corner('to', i, image.width, image.height)}<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="絵 ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>`
      + `<xdr:blipFill><a:blip r:embed="rId${pictures.indexOf(image) + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
      + `<xdr:spPr><a:xfrm><a:off x="${Math.round(left * EMU)}" y="${Math.round(top(i) * EMU)}"/><a:ext cx="${Math.round(image.width * EMU)}" cy="${Math.round(image.height * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`).join('')}</xdr:wsDr>`;

  const type = (name, kind) => `<Override PartName="/xl/${name}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`;
  const files = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>${
      type('workbook.xml', 'spreadsheetml.sheet.main')}${type('worksheets/sheet1.xml', 'spreadsheetml.worksheet')}${type('styles.xml', 'spreadsheetml.styles')}${images.length ? type('drawings/drawing1.xml', 'drawing') : ''}</Types>`,
    '_rels/.rels': rels([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="作品" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']]),
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheet,
    ...(images.length && {
      'xl/worksheets/_rels/sheet1.xml.rels': rels([['drawing', '../drawings/drawing1.xml']]),
      'xl/drawings/drawing1.xml': drawing,
      'xl/drawings/_rels/drawing1.xml.rels': rels(pictures.map((_, i) => ['image', `../media/image${i + 1}.jpeg`])),
    }),
  };
  const bytes = Object.fromEntries(Object.entries(files).map(([name, text]) => [name, utf8.encode(text)]));
  pictures.forEach((p, i) => { bytes[`xl/media/image${i + 1}.jpeg`] = p.bytes; });
  return new Blob(zip(bytes), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- 読み込み ----------

const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
// Excel は、漢字のふりがな（rPh）も同じ所に入れるので、除く
const textOf = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')
  .replace(/_x([0-9a-f]{4})_/gi, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/\r\n?/g, '\n');

// 1 枚目のシートの値を、行ごとに返す（数はそのまま、ほかは文字。空は undefined）
export async function readXlsx(blob) {
  try {
    const read = await unzip(blob);
    const xml = async (name) => {
      const text = await read(name);
      return text === null ? null : new DOMParser().parseFromString(text, 'application/xml');
    };
    const id = all(await xml('xl/workbook.xml'), 'sheet')[0].getAttributeNS(REL, 'id');
    const target = all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').find((r) => r.getAttribute('Id') === id).getAttribute('Target');
    const sheet = await xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const strings = await xml('xl/sharedStrings.xml');
    const shared = strings ? all(strings, 'si').map(textOf) : [];
    return all(sheet, 'row').map((row) => {
      const out = [];
      for (const c of all(row, 'c')) {
        const at = [.../^[A-Z]*/.exec(c.getAttribute('r') ?? '')[0]].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1;
        const kind = c.getAttribute('t') ?? 'n';
        const value = all(c, 'v')[0]?.textContent ?? '';
        out[at < 0 ? out.length : at] = kind === 'inlineStr' ? textOf(c) : kind === 's' ? shared[value] : kind === 'n' && value !== '' ? Number(value) : value || undefined;
      }
      return out;
    });
  } catch (err) {
    console.warn(err);
    throw new Error('Excel のファイル（.xlsx）として読み取れませんでした。パスワード付きのファイルや、.xls・.csv は読み込めません');
  }
}
