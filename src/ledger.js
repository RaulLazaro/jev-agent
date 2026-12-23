import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const DEFAULT_USD_PER_MTOK = 0.042
export const MAX_RECORDS = 5000
export const KEEP_RECORDS = 2500

export function dayKey(when) {
  const d = new Date(when)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function costUsd(inputTokens, usdPerMtok) {
  const rate = Number(usdPerMtok) >= 0 && Number.isFinite(Number(usdPerMtok))
    ? Number(usdPerMtok)
    : DEFAULT_USD_PER_MTOK
  return (Number(inputTokens) || 0) / 1e6 * rate
}

export class Ledger {
  constructor(file, { now = () => Date.now() } = {}) {
    this.file = file
    this.now = now
    this.records = []
    this.persistent = this.prepare()
    this.load()
  }

  prepare() {
    if (!this.file) return false
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      return true
    } catch {
      return false
    }
  }

  load() {
    if (!this.file) return
    if (!existsSync(this.file)) return
    let text
    try {
      text = readFileSync(this.file, 'utf8')
    } catch {
      return
    }
    const out = []
    for (const line of text.split('\n')) {
      if (line === '') continue
      try {
        const rec = JSON.parse(line)
        if (rec !== null && typeof rec === 'object' && typeof rec.t === 'number') out.push(rec)
      } catch {
        // Ignore a torn line.
      }
    }
    this.records = out.slice(-MAX_RECORDS)
  }

  append(record) {
    const rec = { t: this.now(), ...record }
    this.records.push(rec)
    if (this.records.length > MAX_RECORDS) this.records = this.records.slice(-KEEP_RECORDS)
    if (this.persistent) {
      try {
        appendFileSync(this.file, `${JSON.stringify(rec)}\n`)
        if (this.records.length === KEEP_RECORDS) this.rewrite()
      } catch {
        // Best effort; in-memory accounting still works.
      }
    }
    return rec
  }

  rewrite() {
    if (!this.persistent) return
    try {
      const body = this.records.map((r) => JSON.stringify(r)).join('\n')
      writeFileSync(this.file, body === '' ? '' : `${body}\n`)
    } catch {
      // ignore
    }
  }

  summary(when = this.now()) {
    const key = dayKey(when)
    const today = this.records.filter((r) => dayKey(r.t) === key)
    const inputTokens = today.reduce((s, r) => s + (Number(r.inputTokens) || 0), 0)
    const outputTokens = today.reduce((s, r) => s + (Number(r.outputTokens) || 0), 0)
    const failures = today.filter((r) => r.ok === false).length
    const costOf = (list) => list.reduce((s, r) => {
      if (typeof r.costUsd === 'number' && Number.isFinite(r.costUsd)) return s + r.costUsd
      return s + costUsd(r.inputTokens, r.usdPerMtok)
    }, 0)
    const allInput = this.records.reduce((s, r) => s + (Number(r.inputTokens) || 0), 0)
    return {
      day: key,
      calls: today.length,
      failures,
      inputTokens,
      outputTokens,
      costUsd: costOf(today),
      total: { calls: this.records.length, inputTokens: allInput, costUsd: costOf(this.records) },
      last: this.records.length > 0 ? this.records[this.records.length - 1].t : null,
      file: this.file || null,
    }
  }
}
