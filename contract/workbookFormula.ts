import type { WorkbookSheet } from './content.ts'
import { foldWorksheetName } from './workbook.ts'

export type SheetCalculationError = '#FORMULA!' | '#UNSUPPORTED!' | '#REF!' | '#VALUE!' | '#DIV/0!' | '#NUM!' | '#CYCLE!' | '#LIMIT!'
export const FORMULA_MESSAGES: Record<SheetCalculationError, string> = {
  '#FORMULA!': 'Check the formula syntax.',
  '#UNSUPPORTED!': 'Use numbers, strings, workbook A1 references, arithmetic, comparisons, and supported functions only.',
  '#REF!': 'A referenced worksheet or data cell is missing or was deleted.',
  '#VALUE!': 'A referenced value has the wrong type for this formula.',
  '#DIV/0!': 'Division by zero is not defined.',
  '#NUM!': 'The result is outside the finite number range.',
  '#CYCLE!': 'This formula depends on itself.',
  '#LIMIT!': 'The formula exceeds the calculation size or depth limit.',
}
export const MAX_FORMULA_DEPTH = 32
export const FORMULA_NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u
export class CalculationFailure extends Error {
  code: SheetCalculationError
  constructor(code: SheetCalculationError) { super(FORMULA_MESSAGES[code]); this.code = code }
}
export function failFormula(code: SheetCalculationError): never { throw new CalculationFailure(code) }

type Span = { start: number; end: number }
type Token = Span & { text: string }
export type WorksheetQualifier = Span & { name: string }
export type FormulaReference = Span & {
  kind: 'ref'; row: number; column: number; addressStart: number; sheet?: WorksheetQualifier
}
export type FormulaCallName = 'SUM' | 'AVERAGE' | 'MIN' | 'MAX' | 'COUNT' | 'COUNTA' | 'ROUND' | 'ABS' | 'IF'
export type FormulaComparisonOperator = '=' | '<>' | '<' | '<=' | '>' | '>='
export type FormulaExpression =
  | FormulaReference
  | (Span & { kind: 'range'; from: FormulaReference; to: FormulaReference })
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'error' }
  | { kind: 'unary'; operator: string; child: FormulaExpression }
  | { kind: 'binary'; operator: string; left: FormulaExpression; right: FormulaExpression }
  | { kind: 'sum'; fn: FormulaCallName; args: FormulaExpression[] }

const CALL_ARITY: Record<FormulaCallName, { min: number; max: number; ranges: boolean }> = {
  SUM: { min: 0, max: Infinity, ranges: true },
  AVERAGE: { min: 1, max: Infinity, ranges: true },
  MIN: { min: 1, max: Infinity, ranges: true },
  MAX: { min: 1, max: Infinity, ranges: true },
  COUNT: { min: 1, max: Infinity, ranges: true },
  COUNTA: { min: 1, max: Infinity, ranges: true },
  ROUND: { min: 1, max: 2, ranges: false },
  ABS: { min: 1, max: 1, ranges: false },
  IF: { min: 2, max: 3, ranges: false },
}

const INVALID_XML_CHARS = /[\u0000-\u0008\u000b-\u001f\ufffe\uffff]|[\ud800-\udfff]/u

/** Closed grammar, never JavaScript or an Excel interpreter. Qualifiers name
 * only sheets in this workbook; quoted tokens decode doubled apostrophes.
 * Source spans let edits preserve every byte outside changed references. */
export function parseWorkbookFormula(source: string, qualified = true): FormulaExpression {
  if (source.length > 2_000) failFormula('#LIMIT!')
  if (INVALID_XML_CHARS.test(source)) failFormula('#FORMULA!')
  const tokens: Token[] = []
  let offset = /^\s*=/u.exec(source)?.[0].length ?? 0
  while (offset < source.length) {
    if (/\s/u.test(source[offset])) { offset += 1; continue }
    if (source[offset] === '"') {
      const strMatch = /^"(?:[^"]|"")*"/u.exec(source.slice(offset))
      if (!strMatch || INVALID_XML_CHARS.test(strMatch[0])) failFormula('#FORMULA!')
      tokens.push({ text: strMatch[0], start: offset, end: offset + strMatch[0].length })
      if (tokens.length > 256) failFormula('#LIMIT!')
      offset += strMatch[0].length
      continue
    }
    const match = /^(?:#REF!|'(?:[^']|'')*'|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|(?:\$[A-Za-z]+\$?\d+|[A-Za-z]+\$\d+)(?![A-Za-z_0-9$])|[A-Za-z_][A-Za-z_0-9]*|<>|<=|>=|[+*/(),:!\-<>=])/u.exec(source.slice(offset))
    if (!match) failFormula(source[offset] === '$' ? '#FORMULA!' : '#UNSUPPORTED!')
    if (!qualified && (match[0] === '!' || match[0].startsWith("'"))) failFormula('#UNSUPPORTED!')
    tokens.push({ text: match[0], start: offset, end: offset + match[0].length })
    if (tokens.length > 256) failFormula('#LIMIT!')
    offset += match[0].length
  }
  let cursor = 0
  const take = (text: string) => tokens[cursor]?.text === text ? (cursor += 1, true) : false
  const reference = (first: Token): FormulaReference | undefined => {
    let token = first
    let sheet: WorksheetQualifier | undefined
    if (take('!')) {
      if (!/^(?:[A-Za-z_][A-Za-z_0-9]*|'(?:[^']|'')*')$/u.test(first.text)) failFormula('#UNSUPPORTED!')
      const name = first.text.startsWith("'") ? first.text.slice(1, -1).replaceAll("''", "'") : first.text
      // Quoting never admits an external workbook or a 3D sheet range.
      if (/[\[\]:]/u.test(name)) failFormula('#UNSUPPORTED!')
      sheet = { name, start: first.start, end: first.end }
      token = tokens[cursor++]
      if (!token) failFormula('#FORMULA!')
    }
    const match = /^\$?([A-Za-z]+)\$?(\d+)$/u.exec(token.text)
    if (!match) return undefined
    let column = 0
    for (const letter of match[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64
    return { kind: 'ref', column: column - 1, row: Number(match[2]) - 1, start: first.start, end: token.end, addressStart: token.start, ...(sheet ? { sheet } : {}) }
  }
  const expression = (minimum: number, depth: number): FormulaExpression => {
    if (depth > MAX_FORMULA_DEPTH) failFormula('#LIMIT!')
    const token = tokens[cursor++]
    if (!token) failFormula('#FORMULA!')
    let left: FormulaExpression
    const upper = token.text.toUpperCase()
    if (token.text === '+' || token.text === '-') {
      left = { kind: 'unary', operator: token.text, child: expression(4, depth + 1) }
    } else if (token.text === '(') {
      left = expression(0, depth + 1)
      if (!take(')')) failFormula('#FORMULA!')
    } else if (token.text.startsWith('"')) {
      left = { kind: 'string', value: token.text.slice(1, -1).replaceAll('""', '"') }
    } else if ((token.text === '#REF!' || FORMULA_NUMBER.test(token.text)) && tokens[cursor]?.text !== '!') {
      left = token.text === '#REF!' ? { kind: 'error' } : { kind: 'number', value: Number(token.text) }
    } else if ((upper === 'TRUE' || upper === 'FALSE') && tokens[cursor]?.text !== '!' && tokens[cursor]?.text !== '(') {
      left = { kind: 'boolean', value: upper === 'TRUE' }
    } else if (Object.hasOwn(CALL_ARITY, upper) && tokens[cursor]?.text !== '!') {
      const fn = upper as FormulaCallName
      const spec = CALL_ARITY[fn]
      if (!take('(')) failFormula('#FORMULA!')
      const args: FormulaExpression[] = []
      if (!take(')')) {
        do { args.push(expression(0, depth + 1)) } while (take(','))
        if (!take(')')) failFormula('#FORMULA!')
      }
      if (args.length < spec.min || args.length > spec.max) failFormula('#FORMULA!')
      left = { kind: 'sum', fn, args }
    } else {
      const ref = reference(token)
      if (!ref) failFormula(/^[A-Za-z_']/u.test(token.text) ? '#UNSUPPORTED!' : '#FORMULA!')
      left = ref
      if (take(':')) {
        const end = tokens[cursor++]
        const to = end && reference(end)
        if (!to) failFormula('#FORMULA!')
        left = { kind: 'range', from: ref, to, start: ref.start, end: to.end }
      }
    }
    while (cursor < tokens.length) {
      const operator = tokens[cursor].text
      const precedence =
        operator === '=' || operator === '<>' || operator === '<' || operator === '<=' || operator === '>' || operator === '>=' ? 1
        : operator === '+' || operator === '-' ? 2
        : operator === '*' || operator === '/' ? 3
        : 0
      if (!precedence || precedence < minimum) break
      cursor += 1
      left = { kind: 'binary', operator, left, right: expression(precedence + 1, depth + 1) }
    }
    return left
  }
  const result = expression(0, 0)
  if (cursor !== tokens.length) failFormula('#FORMULA!')
  const validateRanges = (node: FormulaExpression, allowRange = false): void => {
    if (node.kind === 'range') {
      if (!allowRange) failFormula('#FORMULA!')
      return
    }
    if (node.kind === 'sum') {
      const rangesAllowed = CALL_ARITY[node.fn].ranges
      for (const arg of node.args) validateRanges(arg, rangesAllowed && arg.kind === 'range')
    } else if (node.kind === 'unary') validateRanges(node.child)
    else if (node.kind === 'binary') {
      validateRanges(node.left)
      validateRanges(node.right)
    }
  }
  validateRanges(result)
  return result
}
/** Duplicate names never choose a winner, including callers outside admission. */
export function workbookReferenceResolver(sheets: readonly WorkbookSheet[]) {
  const names = new Map<string, number>()
  sheets.forEach((sheet, index) => {
    const key = foldWorksheetName(sheet.name)
    names.set(key, names.has(key) ? -1 : index)
  })
  return (ref: Pick<FormulaReference, 'sheet'>, current: number): number => ref.sheet ? names.get(foldWorksheetName(ref.sheet.name)) ?? -1 : current
}

export function referenceInBounds(sheets: readonly WorkbookSheet[], sheet: number, ref: Pick<FormulaReference, 'row' | 'column'>): boolean {
  const grid = sheets[sheet]
  return !!grid && Number.isSafeInteger(ref.row) && Number.isSafeInteger(ref.column) &&
    ref.row >= 0 && ref.row < grid.rows.length && ref.column >= 0 && ref.column < grid.columns.length
}
