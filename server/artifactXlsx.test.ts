import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ZipReader, Uint8ArrayReader, TextWriter } from '@zip.js/zip.js'
import { SaxesParser } from 'saxes'
import { extractWorkbook } from '../src/lib/xlsxExtraction.ts'
import { sheetXlsx, spreadsheetColumn, spreadsheetText } from './artifactXlsx.ts'

async function parts(content: string): Promise<Record<string, string>> {
  const zip = new ZipReader(new Uint8ArrayReader(Buffer.from(content, 'base64')), { checkSignature: true })
  try {
    const entries = await zip.getEntries()
    assert.equal(new Set(entries.map((entry) => entry.filename)).size, entries.length)
    return Object.fromEntries(await Promise.all(entries.map(async (entry) => [entry.filename, await entry.getData!(new TextWriter(), { checkSignature: true })])))
  } finally { await zip.close() }
}

type ParsedCell = {
  type: string
  value: string
  formula?: string
}

const unescapeXstring = (raw: string) =>
  raw.replace(/_x([0-9a-fA-F]{4})_/g, (_whole, hex: string) => String.fromCharCode(parseInt(hex, 16)))

// Independent XML parser plus one-pass ST_Xstring decoding, never the writer's
// escaping helper. Inspects cell type (`t`), optional `<f>`, and `<v>`.
function parseWorksheetCells(files: Record<string, string>, worksheet = 'xl/worksheets/sheet1.xml'): Record<string, ParsedCell> {
  const strings: string[] = []
  let stored = ''
  const stringsParser = new SaxesParser({ xmlns: true })
  stringsParser.on('opentag', (tag) => {
    if (tag.local === 't') { stored = ''; assert.equal(tag.attributes['xml:space'].value, 'preserve') }
  })
  stringsParser.on('text', (text) => { stored += text })
  stringsParser.on('closetag', (tag) => {
    if (tag.local === 't') strings.push(unescapeXstring(stored))
  })
  stringsParser.write(files['xl/sharedStrings.xml']).close()

  const result: Record<string, ParsedCell> = {}
  const parser = new SaxesParser({ xmlns: true })
  let address = ''
  let cellType = 'n'
  let text = ''
  let formula: string | undefined
  let readingValue = false
  let readingFormula = false
  parser.on('opentag', (tag) => {
    if (tag.local === 'c') {
      address = tag.attributes.r.value
      cellType = tag.attributes.t?.value ?? 'n'
      formula = undefined
    }
    if (tag.local === 'f') {
      readingFormula = true
      text = ''
    }
    if (tag.local === 'v') {
      readingValue = true
      text = ''
    }
  })
  parser.on('text', (chunk) => {
    if (readingValue || readingFormula) text += chunk
  })
  parser.on('closetag', (tag) => {
    if (tag.local === 'f') {
      formula = text
      readingFormula = false
    }
    if (tag.local === 'v') {
      readingValue = false
      let decoded = text
      if (cellType === 's') {
        assert.match(text, /^(0|[1-9]\d*)$/)
        assert.ok(Number(text) < strings.length)
        decoded = strings[Number(text)]
      } else if (cellType === 'str') {
        decoded = unescapeXstring(text)
      } else if (cellType === 'b') {
        assert.ok(text === '0' || text === '1')
        decoded = text === '1' ? 'TRUE' : 'FALSE'
      } else if (cellType === 'n') {
        assert.ok(Number.isFinite(Number(text)), `numeric cell ${address} must hold finite number, got ${text}`)
      }
      result[address] = { type: cellType, value: decoded, ...(formula !== undefined ? { formula } : {}) }
    }
  })
  parser.write(files[worksheet]).close()
  return result
}

function cells(files: Record<string, string>, worksheet = 'xl/worksheets/sheet1.xml'): Record<string, string> {
  return Object.fromEntries(Object.entries(parseWorksheetCells(files, worksheet)).map(([addr, cell]) => [addr, cell.value]))
}

function tabNames(files: Record<string, string>): string[] {
  const names: string[] = []
  const parser = new SaxesParser({ xmlns: true })
  parser.on('opentag', (tag) => {
    if (tag.local === 'sheet') names.push(unescapeXstring(tag.attributes.name.value))
  })
  parser.write(files['xl/workbook.xml']).close()
  return names
}

test('XLSX types pure finite numbers and booleans while keeping formula-injection strings and padded text as shared strings', async () => {
  const values = ['=1+1', '+SUM(1)', '-SUM(1)', '@external', '+42', '00123', '-12.5', '123.45', 'TRUE', 'FALSE', '', '  spaces\t\n\r\r\n  ', '<&>"\'', '日本語 😀', '_x000A_ _x005F_ _xFFFF_ _X000A_', '\0\u000b\ufffe\uffff', '\ud800lone\udfff']
  const body = { type: 'sheet' as const, columns: ['Literal'], rows: values.map((value) => [value]), note: '  Note\r\n_x000A_  ', revision: 7 }
  const exported = await sheetXlsx('../CON.bad', body)
  assert.equal(exported.filename, '_CON.xlsx')
  assert.equal(exported.revision, 7)
  assert.equal(exported.encoding, 'base64')
  const files = await parts(exported.content)
  const parsed = parseWorksheetCells(files)
  assert.deepEqual(values.map((_value, index) => parsed[`A${index + 2}`].value), values)

  // Formula-injection strings and zero-padded IDs stay safe shared strings (`t="s"`) without `<f>`
  for (const rowOffset of [0, 1, 2, 3, 4, 5]) {
    const cell = parsed[`A${rowOffset + 2}`]
    assert.equal(cell.type, 's', `row ${rowOffset} (${values[rowOffset]}) must remain t="s"`)
    assert.equal(cell.formula, undefined)
  }
  // Pure finite numbers emit OpenXML numeric cells (default `t="n"`)
  assert.deepEqual(parsed.A8, { type: 'n', value: '-12.5' })
  assert.deepEqual(parsed.A9, { type: 'n', value: '123.45' })
  assert.match(files['xl/worksheets/sheet1.xml'], /<c r="A9" s="3"><v>123\.45<\/v><\/c>/)
  // Booleans emit OpenXML boolean cells (`t="b"`)
  assert.deepEqual(parsed.A10, { type: 'b', value: 'TRUE' })
  assert.deepEqual(parsed.A11, { type: 'b', value: 'FALSE' })

  assert.equal(parsed[`A${values.length + 4}`].value, body.note)
  assert.equal(parsed.A1.value, 'Literal')
  assert.equal(parsed.A1.type, 's')
  assert.doesNotMatch(Object.values(files).join(''), /<f[\s>]/, 'literal strings never emit formula nodes')
  assert.equal(spreadsheetText('😀'), '😀', 'valid pairs are kept as Unicode, not replacement characters')
  assert.deepEqual(body.rows, values.map((value) => [value]), 'export must not mutate its snapshot')
})

test('XLSX exports ordered workbook tabs with names and literal cells on every sheet', async () => {
  const body = {
    type: 'workbook' as const,
    revision: 12,
    sheets: [
      { id: 'overview', name: 'Overview & status', columns: ['Task', 'Value'], rows: [['=1+1', '00123'], ['Escaped _x000A_', '日本語']], note: 'First & foremost' },
      { id: 'second', name: 'O\'Brien', columns: ['Only'], rows: [['<literal>']] },
    ],
  }
  const exported = await sheetXlsx('Quarterly', body)
  assert.equal(exported.revision, 12)
  const files = await parts(exported.content)
  for (const text of Object.values(files)) new SaxesParser({ xmlns: true }).write(text).close()
  const workbook = files['xl/workbook.xml']
  assert.match(workbook, /<sheet name="Overview &amp; status" sheetId="1" r:id="rId1"\/>/)
  assert.match(workbook, /<sheet name="O&apos;Brien" sheetId="2" r:id="rId2"\/>/)
  assert.deepEqual(Object.keys(files).filter((path) => /xl\/worksheets\/sheet\d+\.xml/u.test(path)).sort(), [
    'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml',
  ])
  const first = cells(files, 'xl/worksheets/sheet1.xml')
  const second = cells(files, 'xl/worksheets/sheet2.xml')
  assert.equal(first.A1, 'Task')
  assert.equal(first.A2, '=1+1')
  assert.equal(first.B2, '00123')
  assert.equal(first.A3, 'Escaped _x000A_')
  assert.equal(first.A5, 'Note')
  assert.equal(first.A6, 'First & foremost')
  assert.equal(second.A1, 'Only')
  assert.equal(second.A2, '<literal>')
  assert.equal(files['xl/_rels/workbook.xml.rels'].match(/Type="[^"]*\/worksheet"/gu)?.length, 2)
  assert.match(files['[Content_Types].xml'], /PartName="\/xl\/worksheets\/sheet2\.xml"/)
  assert.doesNotMatch(Object.values(files).join(''), /<f[\s>]|TargetMode="External"|hyperlink/)
  assert.deepEqual(body.sheets.map((sheet) => sheet.name), ['Overview & status', "O'Brien"])
})

test('XLSX workbook tab names preserve literal escape sequences after one ST_Xstring decode', async () => {
  const names = ['_x0041_', '_x005F_', 'R&D "日本語"']
  const body = {
    type: 'workbook' as const,
    sheets: names.map((name, index) => ({ id: `sheet-${index + 1}`, name, columns: ['Value'], rows: [[name]] })),
  }
  const exported = await sheetXlsx('Tab names', body)
  const files = await parts(exported.content)
  for (const xml of Object.values(files)) new SaxesParser({ xmlns: true }).write(xml).close()
  assert.deepEqual(tabNames(files), names)
})

test('XLSX exports live OOXML <f> formulas paired with cached numeric, string, boolean, and error values', async () => {
  const body = {
    type: 'workbook' as const,
    revision: 4,
    sheets: [{
      id: 'totals',
      name: 'Totals',
      columns: ['A', 'B', 'Sum', 'Conditional', 'Check', 'DivZero', 'Unsupported', 'Literal'],
      rows: [[
        '2',
        '3',
        { formula: '=SUM($A$1:$B$1)' },
        { formula: '=IF(A1<>0, "A&B", "Zero")' },
        { formula: '=B1>=A1' },
        { formula: '=A1/0' },
        { formula: '=NOW()' },
        '=A1+B1',
      ]],
    }],
  }
  const exported = await sheetXlsx('Totals', body)
  const rawBytes = Buffer.from(exported.content, 'base64')
  const files = await parts(exported.content)
  for (const xml of Object.values(files)) new SaxesParser({ xmlns: true }).write(xml).close()

  const sheetXml = files['xl/worksheets/sheet1.xml']
  assert.match(sheetXml, /<c r="A2" s="3"><v>2<\/v><\/c>/)
  assert.match(sheetXml, /<c r="B2" s="3"><v>3<\/v><\/c>/)
  assert.match(sheetXml, /<c r="C2" s="3"><f>SUM\(\$A\$1:\$B\$1\)<\/f><v>5<\/v><\/c>/)
  assert.match(sheetXml, /<c r="D2" s="3" t="str"><f>IF\(A1&lt;&gt;0, "A&amp;B", "Zero"\)<\/f><v>A&amp;B<\/v><\/c>/)
  assert.match(sheetXml, /<c r="E2" s="3" t="b"><f>B1&gt;=A1<\/f><v>1<\/v><\/c>/)
  assert.match(sheetXml, /<c r="F2" s="3" t="e"><f>A1\/0<\/f><v>#DIV\/0!<\/v><\/c>/)

  const parsed = parseWorksheetCells(files)
  assert.deepEqual(parsed.C2, { type: 'n', value: '5', formula: 'SUM($A$1:$B$1)' })
  assert.deepEqual(parsed.D2, { type: 'str', value: 'A&B', formula: 'IF(A1<>0, "A&B", "Zero")' })
  assert.deepEqual(parsed.E2, { type: 'b', value: 'TRUE', formula: 'B1>=A1' })
  assert.deepEqual(parsed.F2, { type: 'e', value: '#DIV/0!', formula: 'A1/0' })
  assert.deepEqual(parsed.G2, { type: 's', value: '#UNSUPPORTED!' }, 'untrusted/unsupported formulas never emit <f>')
  assert.deepEqual(parsed.H2, { type: 's', value: '=A1+B1' }, 'leading equals in a plain text cell stays a shared string')
  assert.deepEqual(body.sheets[0]!.rows[0], [
    '2', '3', { formula: '=SUM($A$1:$B$1)' }, { formula: '=IF(A1<>0, "A&B", "Zero")' },
    { formula: '=B1>=A1' }, { formula: '=A1/0' }, { formula: '=NOW()' }, '=A1+B1',
  ])

  // Verify Agent Commons' own strict OOXML reader accepts the package and sees cached formula values
  const reimported = await extractWorkbook(new Uint8Array(rawBytes))
  assert.equal(reimported.documentImport.status, 'ready')
  const cellsByCol = new Map(reimported.workbook!.worksheets[0]!.cells.filter((c) => c.row === 2).map((c) => [c.column, c]))
  assert.deepEqual(cellsByCol.get(3), { row: 2, column: 3, value: '5', formula: 'cached' })
  assert.deepEqual(cellsByCol.get(4), { row: 2, column: 4, value: 'A&B', formula: 'cached' })
  assert.deepEqual(cellsByCol.get(5), { row: 2, column: 5, value: 'TRUE', formula: 'cached' })
  assert.deepEqual(cellsByCol.get(8), { row: 2, column: 8, value: '=A1+B1' })
})

test('XLSX preserves named cross-tab <f> formulas with cached values and schema-valid cycle strings', async () => {
  const body = {
    type: 'workbook' as const,
    sheets: [
      { id: 'overview', name: 'Overview', columns: ['Result', 'Literal'], rows: [[{ formula: "='detail TAB'!A1*2" }, '=A1']] },
      { id: 'detail', name: 'Detail tab', columns: ['Value'], rows: [['21']] },
      { id: 'loop-a', name: 'Loop', columns: ['Value'], rows: [[{ formula: "='Loop two'!A1" }]] },
      { id: 'loop-b', name: 'Loop two', columns: ['Value'], rows: [[{ formula: '=LOOP!A1' }]] },
    ],
  }
  const exported = await sheetXlsx('Cross tab', body)
  const files = await parts(exported.content)
  for (const xml of Object.values(files)) new SaxesParser({ xmlns: true }).write(xml).close()
  const overview = parseWorksheetCells(files, 'xl/worksheets/sheet1.xml')
  const detail = parseWorksheetCells(files, 'xl/worksheets/sheet2.xml')
  const loop = parseWorksheetCells(files, 'xl/worksheets/sheet3.xml')
  const loopTwo = parseWorksheetCells(files, 'xl/worksheets/sheet4.xml')
  assert.deepEqual(overview.A2, { type: 'n', value: '42', formula: "'detail TAB'!A1*2" })
  assert.deepEqual(overview.B2, { type: 's', value: '=A1' }, 'formula-looking literal strings stay literal')
  assert.deepEqual(detail.A2, { type: 'n', value: '21' })
  assert.deepEqual(loop.A2, { type: 'str', value: '#CYCLE!', formula: "'Loop two'!A1" })
  assert.deepEqual(loopTwo.A2, { type: 'str', value: '#CYCLE!', formula: 'LOOP!A1' })
  const reimported = await extractWorkbook(new Uint8Array(Buffer.from(exported.content, 'base64')))
  assert.equal(reimported.documentImport.status, 'ready')
})

test('XLSX is one self-contained valid XML package with readable saved-value formatting', async () => {
  const body = { type: 'sheet' as const, columns: ['Person', 'Status'], rows: [['Ada', 'Ready'], ['Grace', 'Review\nNext week']] }
  const first = await sheetXlsx('Team.sheet', body)
  assert.deepEqual(await sheetXlsx('Team.sheet', body), first, 'same saved input produces the same package bytes')
  const files = await parts(first.content)
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/sharedStrings.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort())
  for (const text of Object.values(files)) {
    new SaxesParser({ xmlns: true }).write(text).close()
    assert.doesNotMatch(text, /TargetMode="External"|<f[\s>]|externalLink|vbaProject|hyperlink/)
  }
  const sheet = files['xl/worksheets/sheet1.xml']
  assert.match(sheet, /autoFilter ref="A1:B3"/)
  assert.match(sheet, /state="frozen"/)
  assert.match(sheet, /showGridLines="0"/)
  assert.match(files['xl/styles.xml'], /wrapText="1"/)
  assert.equal(Object.keys(cells(files)).length, 6, 'no invented note or other data')
})

test('XLSX retains the last cell at the maximum rectangular authoring bounds', async () => {
  const columns = Array.from({ length: 32 }, (_, index) => `Column ${index + 1}`)
  const rows = Array.from({ length: 200 }, () => Array.from({ length: 32 }, () => ''))
  rows[199][31] = 'Last cell'
  const exported = await sheetXlsx('Maximum.xlsx', { type: 'sheet', columns, rows })
  assert.ok(exported.content.length < 2 * 1024 * 1024, 'all accepted cells fit the download decoder ceiling')
  const decoded = cells(await parts(exported.content))
  assert.equal(Object.keys(decoded).length, 32 * 201)
  assert.equal(decoded.AF201, 'Last cell')
  assert.deepEqual([0, 25, 26, 31].map(spreadsheetColumn), ['A', 'Z', 'AA', 'AF'])
})
