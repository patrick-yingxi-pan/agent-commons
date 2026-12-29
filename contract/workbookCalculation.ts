import type { SheetGrid, WorkbookSheet } from './content.ts'
import { isFormulaCell } from './sheetCell.ts'
import {
  CalculationFailure, failFormula as fail, FORMULA_MESSAGES, FORMULA_NUMBER,
  MAX_FORMULA_DEPTH, parseWorkbookFormula, referenceInBounds, workbookReferenceResolver,
  type FormulaExpression, type FormulaReference, type SheetCalculationError,
} from './workbookFormula.ts'
export type { SheetCalculationError } from './workbookFormula.ts'
export { renameWorkbookSheet, removeWorkbookSheet, removeWorkbookRow, removeWorkbookColumn, removeSheetRow, removeSheetColumn } from './workbookStructure.ts'

export type CalculatedCell =
  | { kind: 'literal'; text: string }
  | { kind: 'number'; value: number; text: string }
  | { kind: 'string'; value: string; text: string }
  | { kind: 'boolean'; value: boolean; text: 'TRUE' | 'FALSE' }
  | { kind: 'error'; code: SheetCalculationError; text: SheetCalculationError; message: string }

type EvalValue =
  | { kind: 'empty' }
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }

function errorCell(code: SheetCalculationError): CalculatedCell {
  return { kind: 'error', code, text: code, message: FORMULA_MESSAGES[code] }
}
function normalizeZero(value: number): number { return Object.is(value, -0) ? 0 : value }
function finite(value: number): number { return Number.isFinite(value) ? normalizeZero(value) : fail('#NUM!') }
function display(value: number): string { return Number(normalizeZero(value).toPrecision(15)).toString() }

function toNumber(value: EvalValue): number {
  if (value.kind === 'number') return value.value
  if (value.kind === 'empty') return 0
  if (value.kind === 'boolean') return value.value ? 1 : 0
  return fail('#VALUE!')
}

function toBoolean(value: EvalValue): boolean {
  if (value.kind === 'boolean') return value.value
  if (value.kind === 'number') return value.value !== 0
  if (value.kind === 'empty') return false
  if (/^\s*true\s*$/iu.test(value.value)) return true
  if (/^\s*false\s*$/iu.test(value.value)) return false
  return fail('#VALUE!')
}

function compareValues(operator: string, rawLeft: EvalValue, rawRight: EvalValue): boolean {
  let left = rawLeft
  let right = rawRight
  if (left.kind === 'empty' && right.kind === 'empty') {
    left = { kind: 'number', value: 0 }
    right = { kind: 'number', value: 0 }
  } else if (left.kind === 'empty') {
    left = right.kind === 'string' ? { kind: 'string', value: '' }
      : right.kind === 'boolean' ? { kind: 'boolean', value: false }
      : { kind: 'number', value: 0 }
  } else if (right.kind === 'empty') {
    right = left.kind === 'string' ? { kind: 'string', value: '' }
      : left.kind === 'boolean' ? { kind: 'boolean', value: false }
      : { kind: 'number', value: 0 }
  }
  let cmp: number
  if (left.kind === 'number' && right.kind === 'number') {
    cmp = left.value < right.value ? -1 : left.value > right.value ? 1 : 0
  } else if (left.kind === 'string' && right.kind === 'string') {
    const a = left.value.toLowerCase()
    const b = right.value.toLowerCase()
    cmp = a < b ? -1 : a > b ? 1 : 0
  } else if (left.kind === 'boolean' && right.kind === 'boolean') {
    cmp = left.value === right.value ? 0 : left.value ? 1 : -1
  } else {
    const rank = (v: EvalValue) => v.kind === 'number' ? 0 : v.kind === 'string' ? 1 : 2
    cmp = rank(left) - rank(right)
  }
  switch (operator) {
    case '=': return cmp === 0
    case '<>': return cmp !== 0
    case '<': return cmp < 0
    case '<=': return cmp <= 0
    case '>': return cmp > 0
    case '>=': return cmp >= 0
    default: return fail('#UNSUPPORTED!')
  }
}

function roundHalfAwayFromZero(value: number, rawDigits: number): number {
  if (value === 0) return 0
  const digits = Math.trunc(rawDigits)
  if (digits > 15) return value
  if (digits < -308) return 0
  const sign = value < 0 ? -1 : 1
  const abs = Math.abs(value)
  const [mantissa, expPart] = abs.toString().split(/[eE]/u)
  const shiftedExp = (expPart ? Number(expPart) : 0) + digits
  const shifted = Number(`${mantissa}e${shiftedExp}`)
  if (!Number.isFinite(shifted)) {
    const factor = 10 ** digits
    return finite(sign * (Math.floor(abs * factor + 0.5) / factor))
  }
  const rounded = Math.floor(shifted + 0.5)
  const [rMantissa, rExpPart] = rounded.toString().split(/[eE]/u)
  const unshiftedExp = (rExpPart ? Number(rExpPart) : 0) - digits
  const unshifted = Number(`${rMantissa}e${unshiftedExp}`)
  return finite(sign * (Number.isFinite(unshifted) ? unshifted : rounded / 10 ** digits))
}

function toCalculatedCell(value: EvalValue): CalculatedCell {
  if (value.kind === 'empty') return { kind: 'number', value: 0, text: '0' }
  if (value.kind === 'number') {
    const normalized = normalizeZero(value.value)
    return { kind: 'number', value: normalized, text: display(normalized) }
  }
  if (value.kind === 'boolean') return { kind: 'boolean', value: value.value, text: value.value ? 'TRUE' : 'FALSE' }
  return { kind: 'string', value: value.value, text: value.value }
}

/** Single-sheet compatibility has no named-sheet namespace. */
export function calculateSheet(grid: SheetGrid): CalculatedCell[][] {
  return calculate([{ ...grid, id: 'sheet-1', name: 'Sheet' }], false)[0].rows
}

/** Detached projection; dependency height and work are bounded across the whole
 * workbook. Errors are not memoized between roots: a depth-limited traversal
 * grants no result to a shallower root. Work overflow fails every formula,
 * never returns partially calculated tabs. Literal text stays unchanged. */
export function calculateWorkbook(sheets: readonly WorkbookSheet[]): Array<{ id: string; rows: CalculatedCell[][] }> {
  return calculate(sheets, true)
}

function calculate(sheets: readonly WorkbookSheet[], qualified: boolean): Array<{ id: string; rows: CalculatedCell[][] }> {
  const parsed = new Map<string, FormulaExpression | SheetCalculationError>()
  const memo = new Map<string, { value: EvalValue; height: number }>()
  const active = new Set<string>()
  const resolve = workbookReferenceResolver(sheets)
  let work = 0
  let exhausted = false
  const tick = () => { if (++work > 100_000) { exhausted = true; fail('#LIMIT!') } }
  const literalCellValue = (raw: string): EvalValue => {
    if (raw === '') return { kind: 'empty' }
    const text = raw.trim()
    if (!text) return { kind: 'string', value: raw }
    const unsigned = /^[+-]/u.test(text) ? text.slice(1) : text
    if (FORMULA_NUMBER.test(unsigned)) return { kind: 'number', value: finite(Number(text)) }
    return { kind: 'string', value: raw }
  }
  const valueAt = (sheet: number, row: number, column: number, depth: number): { value: EvalValue; height: number } => {
    tick()
    if (!referenceInBounds(sheets, sheet, { row, column })) fail('#REF!')
    const cell = sheets[sheet].rows[row][column]
    if (!isFormulaCell(cell)) {
      return { value: literalCellValue(cell), height: 0 }
    }
    if (depth >= 64) fail('#LIMIT!')
    const key = `${sheet}:${row}:${column}`
    const saved = memo.get(key)
    if (saved) {
      if (depth + saved.height > 64) fail('#LIMIT!')
      return saved
    }
    if (active.has(key)) fail('#CYCLE!')
    let tree = parsed.get(cell.formula)
    if (tree === undefined) {
      try { tree = parseWorkbookFormula(cell.formula, qualified) } catch (error) {
        if (!(error instanceof CalculationFailure)) throw error
        tree = error.code
      }
      parsed.set(cell.formula, tree)
    }
    if (typeof tree === 'string') fail(tree)
    active.add(key)
    let height = 1
    const read = (target: number, ref: Pick<FormulaReference, 'row' | 'column'>): EvalValue => {
      const result = valueAt(target, ref.row, ref.column, depth + 1)
      height = Math.max(height, result.height + 1)
      return result.value
    }
    const visitRange = (
      arg: Extract<FormulaExpression, { kind: 'range' }>,
      visit: (target: number, r: number, c: number) => void,
    ): void => {
      const target = resolve(arg.from, sheet)
      const endTarget = resolve(arg.to, target)
      if (target < 0 || endTarget < 0) fail('#REF!')
      if (target !== endTarget) fail('#UNSUPPORTED!')
      const top = Math.min(arg.from.row, arg.to.row), bottom = Math.max(arg.from.row, arg.to.row)
      const start = Math.min(arg.from.column, arg.to.column), end = Math.max(arg.from.column, arg.to.column)
      if ((bottom - top + 1) * (end - start + 1) > 6_400) fail('#LIMIT!')
      if (!referenceInBounds(sheets, target, arg.from) || !referenceInBounds(sheets, target, arg.to)) fail('#REF!')
      for (let r = top; r <= bottom; r += 1) {
        for (let c = start; c <= end; c += 1) visit(target, r, c)
      }
    }
    const evaluate = (node: FormulaExpression, nesting = 0): EvalValue => {
      tick()
      if (nesting > MAX_FORMULA_DEPTH) fail('#LIMIT!')
      if (node.kind === 'number') return { kind: 'number', value: finite(node.value) }
      if (node.kind === 'string') return { kind: 'string', value: node.value }
      if (node.kind === 'boolean') return { kind: 'boolean', value: node.value }
      if (node.kind === 'error') fail('#REF!')
      if (node.kind === 'ref') return read(resolve(node, sheet), node)
      if (node.kind === 'range') fail('#FORMULA!')
      if (node.kind === 'unary') {
        const numeric = toNumber(evaluate(node.child, nesting + 1))
        return { kind: 'number', value: finite((node.operator === '-' ? -1 : 1) * numeric) }
      }
      if (node.kind === 'binary') {
        if (node.operator === '=' || node.operator === '<>' || node.operator === '<' ||
            node.operator === '<=' || node.operator === '>' || node.operator === '>=') {
          const left = evaluate(node.left, nesting + 1)
          const right = evaluate(node.right, nesting + 1)
          return { kind: 'boolean', value: compareValues(node.operator, left, right) }
        }
        const left = toNumber(evaluate(node.left, nesting + 1))
        const right = toNumber(evaluate(node.right, nesting + 1))
        if (node.operator === '/' && right === 0) fail('#DIV/0!')
        const out = node.operator === '+' ? left + right
          : node.operator === '-' ? left - right
          : node.operator === '*' ? left * right
          : left / right
        return { kind: 'number', value: finite(out) }
      }
      // Function calls (`node.kind === 'sum'`)
      if (node.fn === 'IF') {
        const condition = toBoolean(evaluate(node.args[0], nesting + 1))
        if (condition) return evaluate(node.args[1], nesting + 1)
        return node.args.length === 3 ? evaluate(node.args[2], nesting + 1) : { kind: 'boolean', value: false }
      }
      if (node.fn === 'ABS') {
        return { kind: 'number', value: finite(Math.abs(toNumber(evaluate(node.args[0], nesting + 1)))) }
      }
      if (node.fn === 'ROUND') {
        const val = toNumber(evaluate(node.args[0], nesting + 1))
        const digits = node.args.length === 2 ? toNumber(evaluate(node.args[1], nesting + 1)) : 0
        return { kind: 'number', value: roundHalfAwayFromZero(val, digits) }
      }
      if (node.fn === 'COUNT' || node.fn === 'COUNTA') {
        let count = 0
        const countCell = (target: number, r: number, c: number) => {
          const rawCell = sheets[target].rows[r][c]
          if (!isFormulaCell(rawCell)) {
            tick()
            if (node.fn === 'COUNTA') {
              if (rawCell !== '') count += 1
            } else {
              const trimmed = rawCell.trim()
              if (trimmed) {
                const unsigned = /^[+-]/u.test(trimmed) ? trimmed.slice(1) : trimmed
                if (FORMULA_NUMBER.test(unsigned) && Number.isFinite(Number(trimmed))) count += 1
              }
            }
            return
          }
          try {
            const evaluated = read(target, { row: r, column: c })
            if (node.fn === 'COUNTA' || evaluated.kind === 'number') count += 1
          } catch (error) {
            if (!(error instanceof CalculationFailure) || error.code === '#CYCLE!' || error.code === '#LIMIT!') throw error
            if (node.fn === 'COUNTA') count += 1
          }
        }
        for (const arg of node.args) {
          if (arg.kind === 'range') {
            visitRange(arg, countCell)
          } else if (arg.kind === 'ref') {
            const target = resolve(arg, sheet)
            if (!referenceInBounds(sheets, target, arg)) fail('#REF!')
            countCell(target, arg.row, arg.column)
          } else {
            const evaluated = evaluate(arg, nesting + 1)
            if (node.fn === 'COUNTA' ? evaluated.kind !== 'empty' : evaluated.kind === 'number') count += 1
          }
        }
        return { kind: 'number', value: count }
      }
      // Numeric aggregations: SUM, AVERAGE, MIN, MAX
      let total = 0
      let count = 0
      let min = Infinity
      let max = -Infinity
      const pushNumeric = (n: number) => {
        const clean = finite(n)
        total = finite(total + clean)
        count += 1
        if (clean < min) min = clean
        if (clean > max) max = clean
      }
      for (const arg of node.args) {
        if (arg.kind === 'range') {
          visitRange(arg, (target, r, c) => {
            const v = read(target, { row: r, column: c })
            if (v.kind === 'number') pushNumeric(v.value)
          })
        } else if (arg.kind === 'ref') {
          const v = read(resolve(arg, sheet), arg)
          if (v.kind === 'number') pushNumeric(v.value)
        } else {
          pushNumeric(toNumber(evaluate(arg, nesting + 1)))
        }
      }
      if (node.fn === 'AVERAGE') {
        if (count === 0) fail('#DIV/0!')
        return { kind: 'number', value: finite(total / count) }
      }
      if (node.fn === 'MIN') return { kind: 'number', value: count === 0 ? 0 : normalizeZero(min) }
      if (node.fn === 'MAX') return { kind: 'number', value: count === 0 ? 0 : normalizeZero(max) }
      return { kind: 'number', value: normalizeZero(total) }
    }
    try {
      const result = { value: evaluate(tree), height }
      memo.set(key, result)
      return result
    } finally { active.delete(key) }
  }
  const result = sheets.map((grid, sheet) => ({ id: grid.id, rows: grid.rows.map((row, rowIndex) => row.map((cell, column): CalculatedCell => {
    if (!isFormulaCell(cell)) return { kind: 'literal', text: cell }
    if (exhausted) return errorCell('#LIMIT!')
    try {
      const { value } = valueAt(sheet, rowIndex, column, 0)
      return toCalculatedCell(value)
    } catch (error) {
      if (!(error instanceof CalculationFailure)) throw error
      return errorCell(error.code)
    }
  })) }))
  return exhausted ? result.map((sheet, index) => ({ ...sheet, rows: sheet.rows.map((row, r) => row.map((cell, c) =>
    isFormulaCell(sheets[index].rows[r][c]) ? errorCell('#LIMIT!') : cell)) })) : result
}
