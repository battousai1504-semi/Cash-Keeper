import {t} from '../i18n';
const encoder = new TextEncoder();
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRelationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const contentTypes = `
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

const workbook = `
<workbook xmlns="${spreadsheet}" xmlns:r="${officeRelationships}">
  <bookViews><workbookView/></bookViews>
  <sheets><sheet name="Thu chi" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

const styles = `
<styleSheet xmlns="${spreadsheet}">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF17634B"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function relationships(entries: [string, string][]) {
  const references = entries.map(([type, target], index) => (
    `<Relationship Id="rId${index + 1}" Type="${officeRelationships}/${type}" Target="${target}"/>`
  ));
  return `<Relationships xmlns="${packageRelationships}">${references.join('')}</Relationships>`;
}

function columnName(index: number) {
  let name = '';
  for (let column = index + 1; column > 0; column = Math.floor((column - 1) / 26)) {
    name = String.fromCharCode(65 + (column - 1) % 26) + name;
  }
  return name;
}

function cellText(value: unknown) {
  return String(value)
    .replace(/_x[0-9a-f]{4}_/gi, (escape: string) => `_x005F_${escape.slice(1)}`)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, (character: string) => (
      `_x${character.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase()}_`
    ))
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('\r', '&#13;');
}

export type Cell = string | number | null | undefined;
function makeSheet(rows: Cell[][]) {
  if (rows.length > 1_048_576 || rows.some((row) => row.length > 16_384)) {
    throw new RangeError(t('Bảng vượt giới hạn số hàng hoặc cột của Excel.'));
  }

  const sheetRows = rows.map((row, index) => {
    const rowNumber = index + 1;
    const cells = row.map((value, columnIndex) => {
      if (value == null) return '';
      const address = `${columnName(columnIndex)}${rowNumber}`;
      const header = rowNumber === 1;
      if (typeof value === 'number' && Number.isFinite(value)) {
        const style = header ? 1 : Number.isInteger(value) ? 2 : 3;
        return `<c r="${address}" s="${style}"><v>${value}</v></c>`;
      }
      const headerStyle = header ? ' s="1"' : '';
      return `<c r="${address}"${headerStyle} t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
    });
    return `<row r="${rowNumber}">${cells.join('')}</row>`;
  });

  return `<worksheet xmlns="${spreadsheet}">
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols><col min="1" max="10" width="21" customWidth="1"/></cols>
    <sheetData>${sheetRows.join('')}</sheetData>
  </worksheet>`;
}

const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStored(files: [string, string][]) {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localSize = 0;
  let centralSize = 0;

  for (const [path, xml] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(declaration + xml);
    const checksum = crc32(data);

    // ZIP method 0 stores each XML part directly, so this works without compression support.
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(12, 33, true); // DOS date, January 1, 1980.
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    central.set(local.subarray(4, 30), 6);
    centralView.setUint32(42, localSize, true);
    central.set(name, 46);

    localParts.push(local, data);
    centralParts.push(central);
    localSize += local.length + data.length;
    centralSize += central.length;
  }

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localSize, true);

  const archive = new Uint8Array(localSize + centralSize + end.length);
  let offset = 0;
  for (const part of [...localParts, ...centralParts, end]) {
    archive.set(part, offset);
    offset += part.length;
  }
  return archive;
}

export function buildWorkbook(rows: Cell[][]): Uint8Array {
  return zipStored(<[string, string][]>[
    ['[Content_Types].xml', contentTypes],
    ['_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', workbook],
    ['xl/_rels/workbook.xml.rels', relationships([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']])],
    ['xl/styles.xml', styles],
    ['xl/worksheets/sheet1.xml', makeSheet(rows)],
  ]);
}
