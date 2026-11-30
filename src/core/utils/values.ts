import type { ColumnDataType, FilterValue } from '../types'

/**
 * null, undefined or the empty string — the three that must bucket together.
 */
export function isBlank(value: unknown): boolean {
  return value === null || value === undefined || value === ''
}

/** A number, or undefined. Never NaN, so "skip me" is expressible. */
export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isNaN(value) ? undefined : value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return undefined
    const n = Number(trimmed)
    return Number.isNaN(n) ? undefined : n
  }
  if (value instanceof Date) {
    const t = value.getTime()
    return Number.isNaN(t) ? undefined : t
  }
  return undefined
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

function daysInMonth(year: number, month: number): number {
  if (month !== 2) return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31
  const y = year < 100 ? 1900 + year : year
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
}

/**
 * Milliseconds since epoch, reading bare `YYYY-MM-DD` as local midnight
 * rather than UTC. `undefined` when the value will not parse.
 *
 * `Date.parse` treats those bare strings as UTC, which shifts the calendar day backwards for
 * anyone west of Greenwich and makes date filters miss their own boundary.
 */
export function toTime(value: unknown): number | undefined {
  if (value instanceof Date) {
    const t = value.getTime()
    return Number.isNaN(t) ? undefined : t
  }
  if (typeof value === 'number') return Number.isNaN(value) ? undefined : value
  if (typeof value === 'string') {
    const match = DATE_ONLY.exec(value.trim())
    if (match) {
      const year = Number(match[1])
      const month = Number(match[2])
      const day = Number(match[3])
      // `2024-02-31` would roll over to 2 March; a day the calendar lacks is unreadable, not the
      // next month's. Checked arithmetically: reading `getMonth`/`getDate` back cost ~25% of a
      // date sort. `new Date(24, ...)` maps to 1924, so the leap rule follows that year.
      if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return undefined
      return new Date(year, month - 1, day).getTime()
    }
    const t = Date.parse(value)
    return Number.isNaN(t) ? undefined : t
  }
  return undefined
}

/** Local-midnight timestamp for the calendar day a value falls on. */
export function startOfDay(value: unknown): number | undefined {
  const t = toTime(value)
  if (t === undefined) return undefined
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** `YYYY-MM-DD` in local time — the facet key for date columns. */
export function toIsoDate(value: unknown): string | undefined {
  const t = toTime(value)
  if (t === undefined) return undefined
  const d = new Date(t)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** true/false from booleans, numbers, or the usual strings. */
export function toBoolean(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isNaN(value) ? undefined : value !== 0
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase()
    if (v === 'true' || v === 'yes' || v === '1') return true
    if (v === 'false' || v === 'no' || v === '0') return false
  }
  return undefined
}

/**
 * Collapses a raw cell value into the JSON-safe form used inside filters and
 * facet lists. Blanks always become `null` so they group together.
 */
export function toFilterValue(value: unknown, type: ColumnDataType = 'text'): FilterValue {
  if (isBlank(value)) return null
  switch (type) {
    case 'number':
      return toNumber(value) ?? null
    case 'boolean':
      return toBoolean(value) ?? null
    case 'date':
      return toIsoDate(value) ?? null
    case 'enum':
    case 'text':
    default:
      return typeof value === 'string' ? value : String(value)
  }
}

/** Stable map key for a filter value (`null` and `'null'` must not collide). */
export function facetKey(value: FilterValue): string {
  if (value === null) return '\0blank'
  return `${typeof value}:${String(value)}`
}
