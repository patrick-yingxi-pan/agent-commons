/** Typed OOXML writer. Pure finite numbers emit native `<c><v>...</v></c>`
 * numeric cells, validated workbook formula cells emit live `<f>...</f>` paired
 * with their cached evaluated `<v>` values, and literal text (including plain
 * strings starting with `=`, `+`, `-`, `@`) stays safely typed as `t="s"`.
 * No archive reads, external relationships, resource fetches, or arbitrary parts.
 * ST_Xstring escaping follows MS-OE376 §2.1.1127, including literal escape text:
 * https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oe376/bd0aa042-434a-4ca7-b25f-4e1fd25a954d */
import { artifactExportFilename, spreadsheetSheets, XLSX_MEDIA_TYPE, type ArtifactContent, type ArtifactSpreadsheetExport, type WorkbookSheet } from '../contract/index.ts'
import { isFormulaCell, type SheetCell } from '../contract/sheetCell.ts'
import { calculateWorkbook, type CalculatedCell } from '../contract/workbookCalculation.ts'
import { parseWorkbookFormula } from '../contract/workbookFormula.ts'
import { writeOfficeZip } from './artifactOfficeZip.ts'

type SpreadsheetBody = Extract<ArtifactContent, { type: 'sheet' | 'workbook' }>
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const PURE_FINITE_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u
const EXCEL_ERRORS = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'])

/** Escape original text in one pass so newly emitted escapes are never escaped
 * again. Iterate code points to retain valid surrogate pairs; lone UTF-16 units
 * and XML-invalid characters use the reversible SpreadsheetML escape. */
export function spreadsheetText(value: string): string {
  return value.replace(/_[xX][0-9a-fA-F]{4}_|[&<>"']|[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|[\ud800-\udfff]/gu, (match) => {
    if (match.startsWith('_')) return `_x005F_${match.slice(1)}`
    const entity = ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' } as Record<string, string>)[match]
    return entity ?? `_x${match.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`
  })
}

function xmlFormulaText(value: string): string {
  return value.replace(/[&<>]/gu, (ch) => (ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : '&gt;'))
}

function isPureNumericLiteral(value: string): boolean {
  if (!PURE_FINITE_NUMBER.test(value)) return false
  const numeric = Number(value)
  return Number.isFinite(numeric) && !Object.is(numeric, -0)
}

const INVALID_FORMULA_XML_CHARS = /[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|[\ud800-\udfff]/u

function validFormulaBody(source: string): string | undefined {
  if (INVALID_FORMULA_XML_CHARS.test(source)) return undefined
  try {
    parseWorkbookFormula(source, true)
    return source.replace(/^\s*=/u, '').trim()
  } catch {
    return undefined
  }
}

export function spreadsheetColumn(index: number): string {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(65 + (n - 1) % 26) + label
  return label
}

function displayWidth(value: string): number {
  return Math.max(...value.split(/[\r\n]/u).map((line) => Array.from(line).reduce((sum, char) => sum + (char.codePointAt(0)! > 0xff ? 2 : 1), 0)))
}

function rowHeight(values: string[], widths: number[]): number {
  const lines = Math.max(1, ...values.map((text, column) => text.split(/\r\n|[\r\n]/u)
    .reduce((sum, line) => sum + Math.max(1, Math.ceil(displayWidth(line) / Math.max(1, (widths[column] ?? 18) - 2))), 0)))
  // Excel itself caps row height at 409 points. Longer values remain complete
  // in the cell and formula bar; no source content is truncated to fit a view.
  return Math.min(409, Math.max(24, lines * 15 + 8))
}

function stringRowXml(values: string[], row: number, widths: number[], style: number, stringId: (value: string) => number): string {
  const height = rowHeight(values, widths)
  return `<row r="${row}" ht="${height}" customHeight="1">${values.map((value, column) =>
    `<c r="${spreadsheetColumn(column)}${row}" s="${style}" t="s"><v>${stringId(value)}</v></c>`).join('')}</row>`
}

function dataCellXml(rawCell: SheetCell, calculated: CalculatedCell, addr: string, stringId: (value: string) => number): string {
  if (isFormulaCell(rawCell)) {
    const formulaBody = validFormulaBody(rawCell.formula)
    if (formulaBody !== undefined) {
      const fXml = `<f>${xmlFormulaText(formulaBody)}</f>`
      if (calculated.kind === 'number') return `<c r="${addr}" s="3">${fXml}<v>${calculated.text}</v></c>`
      if (calculated.kind === 'boolean') return `<c r="${addr}" s="3" t="b">${fXml}<v>${calculated.value ? '1' : '0'}</v></c>`
      if (calculated.kind === 'string') return `<c r="${addr}" s="3" t="str">${fXml}<v>${spreadsheetText(calculated.value)}</v></c>`
      if (calculated.kind === 'error') {
        return EXCEL_ERRORS.has(calculated.code)
          ? `<c r="${addr}" s="3" t="e">${fXml}<v>${calculated.code}</v></c>`
          : `<c r="${addr}" s="3" t="str">${fXml}<v>${spreadsheetText(calculated.text)}</v></c>`
      }
    }
    return `<c r="${addr}" s="0" t="s"><v>${stringId(calculated.text)}</v></c>`
  }
  if (isPureNumericLiteral(rawCell)) {
    return `<c r="${addr}" s="3"><v>${rawCell}</v></c>`
  }
  if (rawCell === 'TRUE' || rawCell === 'FALSE') {
    return `<c r="${addr}" s="3" t="b"><v>${rawCell === 'TRUE' ? '1' : '0'}</v></c>`
  }
  return `<c r="${addr}" s="0" t="s"><v>${stringId(rawCell)}</v></c>`
}

function dataRowXml(rawRow: SheetCell[], calculatedRow: CalculatedCell[], row: number, widths: number[], stringId: (value: string) => number): string {
  const height = rowHeight(calculatedRow.map((cell) => cell.text), widths)
  return `<row r="${row}" ht="${height}" customHeight="1">${rawRow.map((rawCell, column) =>
    dataCellXml(rawCell, calculatedRow[column]!, `${spreadsheetColumn(column)}${row}`, stringId)).join('')}</row>`
}

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="3"><font><sz val="11"/><color rgb="FF202A35"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><i/><sz val="11"/><color rgb="FF526174"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF283F54"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="49" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

export async function sheetXlsx(name: string, body: SpreadsheetBody): Promise<Omit<ArtifactSpreadsheetExport, 'artifactId'>> {
  const sheets = spreadsheetSheets(body)
  const calculatedSheets = new Map(calculateWorkbook(sheets).map((sheet) => [
    sheet.id, sheet.rows,
  ]))
  const strings = new Map<string, number>()
  let count = 0
  const stringId = (value: string): number => {
    count++
    if (!strings.has(value)) strings.set(value, strings.size)
    return strings.get(value)!
  }
  const worksheetParts: [string, string][] = sheets.map((sheet: WorkbookSheet, sheetIndex) => {
    const calculatedRows = calculatedSheets.get(sheet.id)!
    const widths = sheet.columns.map((column, index) => Math.min(60, Math.max(18, displayWidth(column) + 3, ...calculatedRows.map((row) => displayWidth(row[index]?.text ?? '') + 3))))
    const lastColumn = spreadsheetColumn(sheet.columns.length - 1)
    const dataEnd = sheet.rows.length + 1
    const hasNote = sheet.note !== undefined
    const worksheet = `${XML}<worksheet xmlns="${MAIN}"><dimension ref="A1:${lastColumn}${dataEnd + (hasNote ? 3 : 0)}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="24"/><cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${stringRowXml(sheet.columns, 1, widths, 1, stringId)}${sheet.rows.map((rawRow, index) => dataRowXml(rawRow, calculatedRows[index]!, index + 2, widths, stringId)).join('')}${hasNote ? stringRowXml(['Note'], dataEnd + 2, widths, 2, stringId) + stringRowXml([sheet.note!], dataEnd + 3, widths, 2, stringId) : ''}</sheetData><autoFilter ref="A1:${lastColumn}${dataEnd}"/></worksheet>`
    return [`xl/worksheets/sheet${sheetIndex + 1}.xml`, worksheet]
  })
  const sheetRelationships = sheets.map((_sheet, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')
  const styleRelationshipId = sheets.length + 1
  const stringsRelationshipId = sheets.length + 2
  const parts: [string, string][] = [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_sheet, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="${PACKAGE_REL}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((sheet, index) => `<sheet name="${spreadsheetText(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PACKAGE_REL}">${sheetRelationships}<Relationship Id="rId${styleRelationshipId}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${stringsRelationshipId}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
    ['xl/sharedStrings.xml', `${XML}<sst xmlns="${MAIN}" count="${count}" uniqueCount="${strings.size}">${Array.from(strings.keys(), (value) => `<si><t xml:space="preserve">${spreadsheetText(value)}</t></si>`).join('')}</sst>`],
    ['xl/styles.xml', STYLES],
    ...worksheetParts,
  ]
  // Stored entries avoid a worker/WASM/compressor dependency in the native
  // sidecar. Inputs are the already bounded saved sheet, not arbitrary uploads.
  const bytes = await writeOfficeZip(parts)
  return { filename: artifactExportFilename(name, 'xlsx'), mediaType: XLSX_MEDIA_TYPE, encoding: 'base64', content: Buffer.from(bytes).toString('base64'), revision: body.revision ?? 0 }
}
