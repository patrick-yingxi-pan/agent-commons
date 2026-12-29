import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SheetCell, SheetGrid, WorkbookSheet } from './content.ts'
import { parseAuthoredSheet, parseAuthoredWorkbook, spreadsheetSheets } from './workbook.ts'
import { cloneSheetCell, sheetCellAddress, sheetCellSource, sheetColumnLabel } from './sheetCell.ts'
import {
  calculateSheet,
  calculateWorkbook,
  removeSheetColumn,
  removeSheetRow,
  removeWorkbookRow,
  renameWorkbookSheet,
} from './workbookCalculation.ts'

const formula = (source: string): SheetCell => ({ formula: source })
const grid = (rows: SheetCell[][]): SheetGrid => ({ columns: rows[0].map((_, i) => `Column ${i}`), rows })
const texts = (body: SheetGrid) => calculateSheet(body).map((row) => row.map((cell) => cell.text))
const one = (source: string) => calculateSheet(grid([[formula(source)]]))[0][0]

test('formula cells are explicit, closed, detached and share existing source budgets', () => {
  const raw = { type: 'sheet', ...grid([['=1+2', formula('=1+2'), formula('')]]) }
  const parsed = parseAuthoredSheet(raw)!
  assert.deepEqual(parsed, raw)
  assert.notEqual(parsed.rows[0][1], raw.rows[0][1])
  assert.deepEqual(texts(parsed), [['=1+2', '3', '#FORMULA!']])
  assert.equal(sheetCellSource(parsed.rows[0][1]), '=1+2')
  assert.notEqual(cloneSheetCell(raw.rows[0][1]), raw.rows[0][1])
  const projected = spreadsheetSheets(parsed)
  assert.notEqual(projected[0].rows[0][1], parsed.rows[0][1])
  for (const cell of [null, 4, {}, { formula: 1 }, { formula: '1', value: 1 }, { formula: '1', [Symbol('extra')]: 1 },
    Object.create({ formula: '1' }), { formula: '1'.repeat(2001) }, Object.defineProperty({}, 'formula', { get() { throw new Error('must not invoke') } })]) {
    assert.equal(parseAuthoredSheet({ type: 'sheet', columns: ['A'], rows: [[cell]] }), undefined)
  }
  assert.ok(parseAuthoredSheet({ type: 'sheet', ...grid([[formula('x'.repeat(2000))]]) }))
  assert.equal(parseAuthoredWorkbook({ type: 'workbook', sheets: [
    { id: 's', name: 'Sheet', ...grid([Array.from({ length: 11 }, () => formula('x'.repeat(2000)))]) },
  ] }), undefined)
  assert.equal(sheetColumnLabel(0), 'A')
  assert.equal(sheetColumnLabel(25), 'Z')
  assert.equal(sheetColumnLabel(26), 'AA')
  assert.equal(sheetCellAddress(199, 31), 'AF200')
})

test('arithmetic, unary signs, precedence, finite literals and deterministic display', () => {
  for (const [source, text] of [
    ['=1+2*3', '7'], [' (1 + 2) * -3 ', '-9'], ['=10-3-2', '5'], ['=8/2/2', '2'],
    ['=--2 + +.5', '2.5'], ['=1e2 + 2.5E-1', '100.25'], ['=-0', '0'], ['=0.1+0.2', '0.3'],
    ['=SUM()', '0'], ['=sum(1, 2*3, SUM(4, -2))', '9'],
  ]) assert.equal(one(source).text, text, source)
  const decimal = one('=1/3')
  assert.deepEqual(decimal, { kind: 'number', value: 1 / 3, text: '0.333333333333333' })
})

test('references name data coordinates, never headings; ranges and dependencies share numeric rules', () => {
  const body = grid([
    [' 2 ', '3e1', formula('=a1+B1')],
    ['', '-.5', formula('=SUM(A1:B2, C1/2)')],
    ['text', '=2+3', formula('=SUM(B2:A1)')],
  ])
  const before = structuredClone(body)
  assert.deepEqual(texts(body), [[' 2 ', '3e1', '32'], ['', '-.5', '47.5'], ['text', '=2+3', '31.5']])
  assert.deepEqual(body, before)
  for (const text of ['text', '=2+3', '1,000', '0x10', 'Infinity', '1x']) {
    assert.equal(texts(grid([[text, formula('=A1+0')]]))[0][1], '#VALUE!', text)
    assert.equal(texts(grid([[text, formula('=+A1')]]))[0][1], '#VALUE!', text)
    assert.equal(texts(grid([[text, formula('=A1')]]))[0][1], text, text)
  }
  assert.equal(texts(grid([['+2.5', formula('=A1')]]))[0][1], '2.5')
})

test('absolute and mixed cell and range references ($A$1, $A1, A$1, $A$1:$C$5) resolve and rewrite cleanly', () => {
  const body = grid([
    ['10', '20', '30'],
    ['40', '50', '60'],
    ['70', '80', '90'],
    ['100', '110', '120'],
    ['130', '140', '150'],
    [formula('=$A$1+$B1+C$1'), formula('=SUM($A$1:$C$5)'), formula('=AVERAGE($a$1:c$2)')],
  ])
  assert.deepEqual(texts(body)[5], ['60', '1200', '35'])

  const sheets: WorkbookSheet[] = [
    {
      id: 'summary',
      name: 'Summary',
      columns: ['Pinned', 'Range'],
      rows: [[formula('=Detail!$A$2'), formula("=AVERAGE('Detail'!$A$1:$B$2)")]],
    },
    {
      id: 'detail',
      name: 'Detail',
      columns: ['A', 'B'],
      rows: [['10', '20'], ['30', '40']],
    },
  ]
  assert.deepEqual(calculateWorkbook(sheets)[0].rows[0].map((c) => c.text), ['30', '25'])
  const renamed = renameWorkbookSheet(sheets, 'detail', 'Metrics 2026')
  assert.equal((renamed[0].rows[0][0] as { formula: string }).formula, "='Metrics 2026'!$A$2")
  assert.equal(calculateWorkbook(renamed)[0].rows[0][0].text, '30')
  const rowRemoved = removeWorkbookRow(sheets, 'detail', 0)
  assert.equal(calculateWorkbook(rowRemoved)[0].rows[0][0].text, '30')
  assert.equal(calculateWorkbook(rowRemoved)[0].rows[0][1].text, '35')
})

test('AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, and ABS follow spreadsheet semantics', () => {
  const body = grid([
    ['10', 'label', ''],
    ['20', '   ', '-5.5'],
    ['30', '=literal', '0'],
    [
      formula('=AVERAGE(A1:A3)'),
      formula('=AVERAGE(B1:C1)'),
      formula('=MIN(A1:C3)'),
    ],
    [
      formula('=MAX(A1:C3)'),
      formula('=COUNT(A1:C3)'),
      formula('=COUNTA(A1:C3)'),
    ],
  ])
  assert.deepEqual(texts(body)[3], ['20', '#DIV/0!', '-5.5'])
  assert.deepEqual(texts(body)[4], ['30', '5', '8'])

  // Empty range behavior for MIN/MAX vs AVERAGE
  const blanks = grid([
    ['', 'note'],
    [formula('=MIN(A1:B1)'), formula('=MAX(A1:B1)')],
    [formula('=AVERAGE(A1:B1)'), formula('=COUNT(A1:B1)')],
  ])
  assert.deepEqual(texts(blanks)[1], ['0', '0'])
  assert.deepEqual(texts(blanks)[2], ['#DIV/0!', '0'])

  // ROUND and ABS including half-away-from-zero, decimal drift, negative digits, and default digits
  for (const [source, expected] of [
    ['=ABS(-42.75)', '42.75'],
    ['=abs(0)', '0'],
    ['=ROUND(2.5)', '3'],
    ['=ROUND(-2.5)', '-3'],
    ['=ROUND(2.49)', '2'],
    ['=ROUND(1.005, 2)', '1.01'],
    ['=ROUND(-1.005, 2)', '-1.01'],
    ['=ROUND(3.14159, 3)', '3.142'],
    ['=ROUND(1250, -2)', '1300'],
    ['=ROUND(1.25e-7, 8)', '1.3e-7'],
  ]) {
    assert.equal(one(source).text, expected, source)
  }
})

test('logical comparisons and IF evaluate branches lazily without false #DIV/0! or #REF! errors', () => {
  for (const [source, expected, kind] of [
    ['=5=5', 'TRUE', 'boolean'],
    ['=5<>5', 'FALSE', 'boolean'],
    ['=3<5', 'TRUE', 'boolean'],
    ['=5<=5', 'TRUE', 'boolean'],
    ['=6>5', 'TRUE', 'boolean'],
    ['=4>=5', 'FALSE', 'boolean'],
    ['=2+3=1+4', 'TRUE', 'boolean'],
    ['="Paid"="paid"', 'TRUE', 'boolean'],
    ['="Alpha"<>"Beta"', 'TRUE', 'boolean'],
    ['=IF(TRUE, 10, 20)', '10', 'number'],
    ['=IF(FALSE, 10)', 'FALSE', 'boolean'],
    ['=IF(1=1, "Pass", "Fail")', 'Pass', 'string'],
  ] as const) {
    const cell = one(source)
    assert.equal(cell.kind, kind, source)
    assert.equal(cell.text, expected, source)
  }

  // Lazy branch evaluation: untaken branch may contain A1/B1 (0 divisor), 1/0, or out-of-bounds #REF!
  const safeDivide = grid([
    ['100', '0', formula('=IF(B1=0, 0, A1/B1)'), formula('=IF(B1<>0, A1/B1, "N/A")')],
    ['100', '4', formula('=IF(B2=0, 0, A2/B2)'), formula('=IF(B2>0, A2/B2, Z99)')],
    ['100', '', formula('=IF(B3=0, 0, A3/B3)'), formula('=IF(B3="", "Empty", A3/B3)')],
  ])
  assert.deepEqual(texts(safeDivide), [
    ['100', '0', '0', 'N/A'],
    ['100', '4', '25', '25'],
    ['100', '', '0', 'Empty'],
  ])
})

test('all failures are explicit inert errors with useful messages', () => {
  const cases = {
    '#FORMULA!': [
      '', '=', '=1+', '=SUM(1,)', '=()', '=A1:A2', '=1 2',
      '=$', '=$A', '=$1', '=A$', '=AVERAGE()', '=MIN()', '=MAX()', '=COUNT()', '=COUNTA()',
      '=ABS()', '=ABS(1, 2)', '=ROUND()', '=ROUND(1, 2, 3)', '=IF(1)', '=IF(1, 2, 3, 4)',
      '=IF(1, A1:A2, 0)', '=ROUND(A1:A2)', '="unterminated',
    ],
    '#UNSUPPORTED!': ['=NOW()', '=Sheet2!A1', '=2^2', '=1%', '=globalThis.alert(1)', '=https://example.com'],
    '#REF!': ['=B1', '=A0', '=$A$0', '=A99999999999999999999', '=SUM(A1:A2)', '=#REF!+1'],
    '#DIV/0!': ['=1/0', '=1/-0'],
    '#VALUE!': ['=ABS("bad")', '=ROUND("bad", 1)', '=IF("maybe", 1, 0)', '="x"+1'],
    '#NUM!': ['=1e309', '=1e308*10'],
    '#CYCLE!': ['=A1', '=SUM(A1:A1)', '=AVERAGE(A1:A1)'],
    '#LIMIT!': ['=SUM(A1:A1000000)', `=${'('.repeat(34)}1${')'.repeat(34)}`, `=${Array(140).fill('1').join('+')}`, '1'.repeat(2001)],
  }
  for (const [code, sources] of Object.entries(cases)) {
    for (const source of sources) {
      const result = one(source)
      assert.equal(result.kind, 'error', source)
      assert.equal(result.text, code, source)
      if (result.kind === 'error') assert.ok(result.message.length > 10)
    }
  }
  assert.deepEqual(texts(grid([[formula('=B1'), formula('=A1'), formula('=A1+2'), 'safe']])), [['#CYCLE!', '#CYCLE!', '#CYCLE!', 'safe']])
})

test('dependency depth is bounded even when a preceding root populated the memo', () => {
  const descending = grid(Array.from({ length: 66 }, (_, row) => [row === 0 ? '1' : formula(`=A${row}+1`)]))
  const result = texts(descending)
  assert.equal(result[64][0], '65')
  assert.equal(result[65][0], '#LIMIT!')
  const ascending = grid(Array.from({ length: 66 }, (_, row) => [row === 65 ? '1' : formula(`=A${row + 2}+1`)]))
  const forward = texts(ascending)
  assert.equal(forward[0][0], '#LIMIT!')
  assert.equal(forward[1][0], '65', 'an earlier depth failure cannot poison a shallower root')
  assert.equal(forward[64][0], '2')
})

test('whole-sheet work exhaustion never publishes partial formula success', () => {
  const body = grid(Array.from({ length: 200 }, (_, row) => Array.from({ length: 32 }, (_, col) =>
    col === 31 ? formula('=SUM(A1:AE200)') : row === 199 && col === 30 ? 'bad' : '')))
  const result = calculateSheet(body)
  assert.ok(result.every((row) => row[31].text === '#LIMIT!'))
  assert.equal(result[199][30].text, 'bad')
  assert.deepEqual(calculateSheet(body), result)
})

test('row deletion preserves logical reference identity and shrinks ranges', () => {
  const body = { id: 's', name: 'Example', ...grid([
    ['1', formula('= A3 + A2'), '=A3'],
    ['2', 'removed', ''],
    ['3', formula('=SUM(A1:A3)'), formula('=AVERAGE(A3:A1)')],
    ['4', formula('=SUM(A2:A2)'), formula('=IF(A1>0, SUM(A2:A3, A1), 0)')],
  ]) }
  const original = structuredClone(body)
  const changed = removeSheetRow(body, 1)
  assert.equal(changed.id, 's')
  assert.deepEqual(changed.rows, [
    ['1', formula('= A2 + #REF!'), '=A3'],
    ['3', formula('=SUM(A1:A2)'), formula('=AVERAGE(A2:A1)')],
    ['4', formula('=SUM(#REF!)'), formula('=IF(A1>0, SUM(A2:A2, A1), 0)')],
  ])
  assert.deepEqual(texts(changed), [['1', '#REF!', '=A3'], ['3', '4', '2'], ['4', '#REF!', '4']])
  assert.deepEqual(body, original)
  assert.deepEqual(removeSheetRow(changed, 0).rows[0][1], formula('=SUM(A1:A1)'))
})

test('column deletion preserves source outside changed references, including existing REF errors', () => {
  const body = grid([['1', '2', '3', formula('= SUM( C1 : A1 ) + B1 + #REF!'), '=C1'],
    ['4', '5', '6', formula('=SUM(B2:C2)'), formula('=SUM(B2:B2)')]])
  const changed = removeSheetColumn(body, 1)
  assert.deepEqual(changed.rows[0], ['1', '3', formula('= SUM( B1 : A1 ) + #REF! + #REF!'), '=C1'])
  assert.deepEqual(changed.rows[1], ['4', '6', formula('=SUM(B2:B2)'), formula('=SUM(#REF!)')])
  assert.deepEqual(removeSheetColumn(changed, 0).rows[0][1], formula('= SUM( A1 : A1 ) + #REF! + #REF!'))
  for (const index of [-1, 5, 1.1]) assert.deepEqual(removeSheetColumn(body, index), body)
  assert.deepEqual(removeSheetRow(grid([[formula('=1')]]), 0), grid([[formula('=1')]]))
  const unsupported = grid([['1', formula('=Other!A1'), formula('=SUM(A1,')]])
  assert.equal(sheetCellSource(removeSheetColumn(unsupported, 0).rows[0][0]), '=Other!A1')

  // Illegal XML 1.0 control characters anywhere in formula source fail closed as #FORMULA!
  assert.deepEqual(texts(grid([[formula("='Sheet\u0001'!A1"), formula('=1+\u000b2')]])), [['#FORMULA!', '#FORMULA!']])
})
