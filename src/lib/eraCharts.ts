import { chartKey } from "./chartRank.ts"
import type { Genre } from "../types.ts"

/**
 * Most-popular shelves sourced from Billboard lists on Wikipedia.
 * No API key. Decades use the year-end Hot 100. Scenes use rock and
 * alternative radio number ones, ranked by weeks at number one.
 * Playback stays on YouTube. This module only reads titles and ranks.
 */

export const ERA_SHELF_IDS = [
  "50s",
  "60s",
  "70s",
  "80s",
  "90s",
  "00s",
  "10s",
  "20s",
  "rock-80s",
  "rock-90s",
  "rock-00s",
  "rock-10s",
  "grunge",
  "punk",
  "alt-90s",
] as const

export type EraShelfId = (typeof ERA_SHELF_IDS)[number]

export interface EraShelf {
  id: EraShelfId
  label: string
  group: "decade" | "scene"
  /** One sentence under the chips. Names the chart and Wikipedia. */
  source: string
  /** When set, added songs take this genre instead of a title guess. */
  genre: Genre | null
  /** Used when a row has no year of its own. */
  fallbackYear: number
}

export const ERA_SHELVES: readonly EraShelf[] = [
  {
    id: "50s",
    label: "50s",
    group: "decade",
    source:
      "Billboard year-end pop singles, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 1955,
  },
  {
    id: "60s",
    label: "60s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 1965,
  },
  {
    id: "70s",
    label: "70s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 1975,
  },
  {
    id: "80s",
    label: "80s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 1985,
  },
  {
    id: "90s",
    label: "90s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 1995,
  },
  {
    id: "00s",
    label: "00s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 2005,
  },
  {
    id: "10s",
    label: "10s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 2015,
  },
  {
    id: "20s",
    label: "20s",
    group: "decade",
    source:
      "Billboard year-end Hot 100, highest ranks across the decade. Via Wikipedia.",
    genre: null,
    fallbackYear: 2022,
  },
  {
    id: "rock-80s",
    label: "80s Rock",
    group: "scene",
    source:
      "Billboard Mainstream Rock number ones of the 1980s, ranked by weeks at number one. Via Wikipedia.",
    genre: null,
    fallbackYear: 1985,
  },
  {
    id: "rock-90s",
    label: "90s Rock",
    group: "scene",
    source:
      "Billboard Mainstream Rock number ones of the 1990s, ranked by weeks at number one. Via Wikipedia.",
    genre: null,
    fallbackYear: 1994,
  },
  {
    id: "rock-00s",
    label: "00s Rock",
    group: "scene",
    source:
      "Billboard Mainstream Rock number ones of the 2000s, ranked by weeks at number one. Via Wikipedia.",
    genre: null,
    fallbackYear: 2004,
  },
  {
    id: "rock-10s",
    label: "10s Rock",
    group: "scene",
    source:
      "Billboard Mainstream Rock number ones of the 2010s, ranked by weeks at number one. Via Wikipedia.",
    genre: null,
    fallbackYear: 2014,
  },
  {
    id: "grunge",
    label: "Grunge",
    group: "scene",
    source:
      "Grunge songs that reached number one on Billboard rock or alternative radio in the 1990s, ranked by weeks there. Via Wikipedia.",
    genre: "Grunge",
    fallbackYear: 1992,
  },
  {
    id: "punk",
    label: "Punk",
    group: "scene",
    source:
      "Punk songs that reached number one on Billboard's alternative chart, ranked by weeks at number one. Via Wikipedia.",
    genre: "Punk",
    fallbackYear: 1994,
  },
  {
    id: "alt-90s",
    label: "90s Alternative",
    group: "scene",
    source:
      "Billboard Modern Rock number ones of the 1990s, ranked by weeks at number one. Via Wikipedia.",
    genre: "Alternative",
    fallbackYear: 1995,
  },
]

export function eraShelf(id: EraShelfId): EraShelf {
  const shelf = ERA_SHELVES.find((row) => row.id === id)
  if (!shelf) throw new Error(`Unknown shelf ${id}`)
  return shelf
}

export function isEraShelfId(value: string): value is EraShelfId {
  return (ERA_SHELF_IDS as readonly string[]).includes(value)
}

export interface EraChartTrack {
  key: string
  title: string
  artist: string
  /** Chart fact, such as "1985 · #1" or "15 weeks at #1". */
  detail: string
  year: number | null
  pageUrl: string
}

export interface EraChartsPayload {
  shelf: EraShelfId
  label: string
  source: string
  sourceUrl: string
  updatedAt: string
  tracks: EraChartTrack[]
}

export interface ParsedYearEnd {
  rank: number
  title: string
  artist: string
}

export interface ParsedWeek {
  title: string
  artist: string
  weeks: number
  year: number | null
}

export interface YearEndPage {
  year: number
  pageTitle: string
  rows: ParsedYearEnd[]
}

export interface WeeksPage {
  pageTitle: string
  rows: ParsedWeek[]
}

const ATTR =
  /^(?:align|style|scope|bgcolor|colspan|rowspan|id|class|width|valign|abbr|headers|nowrap)\b/i

export function wikipediaUrl(title: string): string {
  const slug = title.trim().replace(/ /g, "_")
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(slug)}`
}

export function artistMatchesScene(
  artist: string,
  names: readonly string[],
): boolean {
  const hay = fold(artist)
  return names.some((name) => {
    const needle = fold(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    if (!needle) return false
    return new RegExp(`(?:^|[^a-z0-9])${needle}(?:[^a-z0-9]|$)`).test(hay)
  })
}

function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
}

/** Year-end Hot 100 rows. Keeps every rank; callers decide the cutoff. */
export function parseYearEndWikitext(wikitext: string): ParsedYearEnd[] {
  let best: ParsedYearEnd[] = []
  for (const table of wikitables(wikitext)) {
    const rows = parseYearEndTable(table)
    if (rows.length > best.length) best = rows
  }
  return best
}

/** Number-one radio tables, with a year when the page states one. */
export function parseWeeksWikitext(wikitext: string): ParsedWeek[] {
  let best: ParsedWeek[] = []
  for (const table of wikitables(wikitext)) {
    const rows = parseWeeksTable(table)
    if (rows.length > best.length) best = rows
  }
  return best
}

/** Top of a decade: year-end ranks 1–10, highest first, earlier years on a tie. */
export function rankYearEnd(pages: readonly YearEndPage[], limit: number): EraChartTrack[] {
  const totals = new Map<
    string,
    {
      title: string
      artist: string
      score: number
      rank: number
      year: number
      pageTitle: string
    }
  >()

  for (const page of pages) {
    for (const row of page.rows) {
      if (row.rank < 1 || row.rank > 10) continue
      const key = chartKey(row.artist, row.title)
      if (!key || key === "|") continue
      const score = 11 - row.rank
      const current = totals.get(key)
      if (!current) {
        totals.set(key, {
          title: row.title,
          artist: row.artist,
          score,
          rank: row.rank,
          year: page.year,
          pageTitle: page.pageTitle,
        })
        continue
      }
      current.score += score
      if (row.rank < current.rank || (row.rank === current.rank && page.year < current.year)) {
        current.rank = row.rank
        current.year = page.year
        current.pageTitle = page.pageTitle
        current.title = row.title
        current.artist = row.artist
      }
    }
  }

  return [...totals.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.rank - b.rank ||
        a.year - b.year ||
        a.title.localeCompare(b.title),
    )
    .slice(0, limit)
    .map((row) => ({
      key: chartKey(row.artist, row.title),
      title: row.title,
      artist: row.artist,
      detail: `${row.year} · #${row.rank}`,
      year: row.year,
      pageUrl: wikipediaUrl(row.pageTitle),
    }))
}

/**
 * Radio number ones. Weeks add up inside one page (a song can return to
 * number one). Across pages, the longer run wins, so two charts are not
 * added together.
 */
export function rankWeeks(
  pages: readonly WeeksPage[],
  limit: number,
  artists?: readonly string[],
): EraChartTrack[] {
  const totals = new Map<
    string,
    {
      title: string
      artist: string
      weeks: number
      year: number | null
      pageTitle: string
    }
  >()

  for (const page of pages) {
    const onPage = new Map<string, { title: string; artist: string; weeks: number; year: number | null }>()
    for (const row of page.rows) {
      if (artists && !artistMatchesScene(row.artist, artists)) continue
      const key = chartKey(row.artist, row.title)
      if (!key || key === "|") continue
      const current = onPage.get(key)
      if (!current) {
        onPage.set(key, {
          title: row.title,
          artist: row.artist,
          weeks: row.weeks,
          year: row.year,
        })
        continue
      }
      current.weeks += row.weeks
      if (row.year !== null && (current.year === null || row.year < current.year)) {
        current.year = row.year
      }
    }

    for (const [key, row] of onPage) {
      const current = totals.get(key)
      if (!current || row.weeks > current.weeks) {
        totals.set(key, { ...row, pageTitle: page.pageTitle })
      }
    }
  }

  return [...totals.values()]
    .sort(
      (a, b) =>
        b.weeks - a.weeks ||
        (a.year ?? 9999) - (b.year ?? 9999) ||
        a.artist.localeCompare(b.artist) ||
        a.title.localeCompare(b.title),
    )
    .slice(0, limit)
    .map((row) => ({
      key: chartKey(row.artist, row.title),
      title: row.title,
      artist: row.artist,
      detail: weeksDetail(row.weeks, row.year),
      year: row.year,
      pageUrl: wikipediaUrl(row.pageTitle),
    }))
}

function weeksDetail(weeks: number, year: number | null): string {
  const span = `${weeks} ${weeks === 1 ? "week" : "weeks"} at #1`
  return year ? `${year} · ${span}` : span
}

function parseYearEndTable(table: string): ParsedYearEnd[] {
  const parsed = walkTable(table)
  if (!parsed) return []
  const { cols, data } = parsed
  if (cols.rank === null || cols.title === null || cols.artist === null) return []
  if (cols.weeks !== null) return []

  const rows: ParsedYearEnd[] = []
  let carryArtist = ""
  for (const cells of data) {
    const rank = leadingInt(plainWiki(cells[cols.rank] ?? ""))
    const title = cleanTitle(plainWiki(cells[cols.title] ?? ""))
    let artist = cleanArtist(plainWiki(cells[cols.artist] ?? ""))
    if (!artist && title && carryArtist) artist = carryArtist
    if (artist) carryArtist = artist
    if (!rank || !title || !artist) continue
    rows.push({ rank, title, artist })
  }
  return rows
}

function parseWeeksTable(table: string): ParsedWeek[] {
  const parsed = walkTable(table)
  if (!parsed) return []
  const { cols, data, years } = parsed
  if (cols.title === null || cols.artist === null || cols.weeks === null) return []

  const rows: ParsedWeek[] = []
  for (let index = 0; index < data.length; index++) {
    const cells = data[index] ?? []
    const title = cleanTitle(plainWiki(cells[cols.title] ?? ""))
    const artist = cleanArtist(plainWiki(cells[cols.artist] ?? ""))
    const weeks = leadingInt(plainWiki(cells[cols.weeks] ?? ""))
    if (!title || !artist || !weeks || weeks > 80) continue
    // A title like "1979" is not the chart year. Read the year from
    // another cell, then from the section heading carried in `years`.
    let stated: number | null = null
    for (let cellIndex = 0; cellIndex < cells.length; cellIndex++) {
      if (cellIndex === cols.title) continue
      stated = yearIn(cells[cellIndex] ?? "")
      if (stated) break
    }
    rows.push({
      title,
      artist,
      weeks,
      year: stated ?? years[index] ?? null,
    })
  }
  return rows
}

interface Cols {
  rank: number | null
  title: number | null
  artist: number | null
  weeks: number | null
}

function walkTable(
  table: string,
): { cols: Cols; data: string[][]; years: Array<number | null> } | null {
  const rawRows = splitRows(table)
  let cols: Cols | null = null
  const data: string[][] = []
  const years: Array<number | null> = []
  let currentYear: number | null = null

  for (const raw of rawRows) {
    const cells = rowCells(raw)
    if (cells.length === 0) continue
    if (!cols) {
      if (isHeaderRow(raw)) {
        const found = colsFromHeader(cells)
        if (found.title !== null && found.artist !== null) cols = found
      }
      continue
    }
    const banner = yearBanner(cells)
    if (banner) {
      currentYear = banner
      continue
    }
    data.push(cells)
    years.push(currentYear)
  }

  if (!cols || data.length === 0) return null
  return { cols, data, years }
}

function colsFromHeader(cells: string[]): Cols {
  const cols: Cols = { rank: null, title: null, artist: null, weeks: null }
  cells.forEach((cell, index) => {
    const label = plainWiki(cell)
      .toLowerCase()
      .replace(/\./g, "")
      .replace(/\s+/g, " ")
      .trim()
    if (!label) return
    if (cols.rank === null && /^(no|№|rank|position)$/.test(label)) cols.rank = index
    else if (cols.title === null && /title|song|single/.test(label)) cols.title = index
    else if (cols.artist === null && /artist/.test(label)) cols.artist = index
    else if (cols.weeks === null && /week/.test(label)) cols.weeks = index
  })
  return cols
}

function yearBanner(cells: string[]): number | null {
  const texts = cells.map((cell) => plainWiki(cell)).filter(Boolean)
  if (texts.length === 0 || texts.length > 2) return null
  const joined = texts.join(" ").trim()
  return /^(19|20)\d{2}$/.test(joined) ? Number(joined) : null
}

function yearIn(raw: string): number | null {
  const match = raw.match(/\b(19[5-9]\d|20[0-2]\d)\b/)
  return match ? Number(match[1]) : null
}

function isHeaderRow(raw: string): boolean {
  const marks = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("|") || line.startsWith("!"))
  if (marks.length === 0) return raw.includes("!")
  const bangs = marks.filter((line) => line.startsWith("!")).length
  return bangs > 0 && bangs * 2 >= marks.length
}

function splitRows(table: string): string[] {
  const chunks: string[] = []
  let current: string[] = []
  for (const line of table.split("\n")) {
    if (/^\s*\|-/.test(line)) {
      if (current.length > 0) chunks.push(current.join("\n"))
      current = []
      continue
    }
    if (/^\s*\|\+/.test(line)) continue
    current.push(line)
  }
  if (current.length > 0) chunks.push(current.join("\n"))
  return chunks
}

function rowCells(row: string): string[] {
  const text = `\n${row.trim()}`
  const cells: string[] = []
  let buf = ""
  let depth = 0
  let started = false
  const push = () => {
    if (!started) {
      started = true
      buf = ""
      return
    }
    cells.push(cellContent(buf))
    buf = ""
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? ""
    if (ch === "{" || ch === "[") depth += 1
    else if (ch === "}" || ch === "]") depth = Math.max(0, depth - 1)

    if (depth === 0 && text.startsWith("||", i)) {
      push()
      i += 1
      continue
    }
    if (depth === 0 && ch === "\n") {
      const rest = text.slice(i + 1)
      const marker = /^[ \t]*[|!]/.exec(rest)
      if (marker && !/^[ \t]*\|-/.test(rest)) {
        push()
        i += marker[0].length
        continue
      }
    }
    buf += ch
  }
  push()
  return cells
}

function cellContent(raw: string): string {
  const parts = splitPipes(raw.replace(/^!+\s*/, ""))
  const kept = parts.map((part) => part.trim()).filter((part) => part && !ATTR.test(part))
  return kept[kept.length - 1] ?? ""
}

function wikitables(wikitext: string): string[] {
  const text = stripComments(stripRefs(wikitext))
  const tables: string[] = []
  let cursor = 0
  while (cursor < text.length) {
    const start = text.indexOf("{|", cursor)
    if (start < 0) break
    const end = scanClose(text, start, "{|", "|}")
    if (end < 0) break
    tables.push(text.slice(start + 2, end))
    cursor = end + 2
  }
  return tables
}

function stripComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, "")
}

function stripRefs(text: string): string {
  let out = ""
  let i = 0
  const lower = text.toLowerCase()
  while (i < text.length) {
    const start = lower.indexOf("<ref", i)
    if (start < 0) {
      out += text.slice(i)
      break
    }
    out += text.slice(i, start)
    const openEnd = lower.indexOf(">", start)
    if (openEnd < 0) break
    if (text[openEnd - 1] === "/") {
      i = openEnd + 1
      continue
    }
    const close = lower.indexOf("</ref>", openEnd)
    i = close < 0 ? openEnd + 1 : close + "</ref>".length
  }
  return out
}

export function plainWiki(input: string): string {
  let text = replaceTemplates(input)
  text = replaceLinks(text)
  text = text.replace(/''+/g, "")
  text = text.replace(/<br\s*\/?>/gi, " ")
  text = text.replace(/<[^>]+>/g, " ")
  text = decodeEntities(text)
  text = text.replace(/[“”«»"]/g, "")
  text = text.replace(/\s+/g, " ").trim()
  text = text.replace(/\s*[†*]+\s*$/g, "").trim()
  return text
}

function cleanTitle(value: string): string {
  let title = value.replace(/\s*\((?:19|20)\d{2}\)$/g, "").trim()
  title = title.replace(/^["']+|["']+$/g, "").trim()
  if (title.length < 2) return ""
  if (/^(title|song|single|artist|no|№)$/i.test(title)) return ""
  if (/[[\]{}|]/.test(title)) return ""
  return title
}

function cleanArtist(value: string): string {
  const artist = value.replace(/\s+/g, " ").trim()
  if (artist.length < 2) return ""
  if (/^(artist|artists|various artists)$/i.test(artist)) return ""
  if (/[[\]{}|]/.test(artist)) return ""
  if (/^(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(artist)) {
    return ""
  }
  return artist
}

function leadingInt(value: string): number | null {
  const match = value.match(/\d{1,3}/)
  if (!match) return null
  const n = Number(match[0])
  return Number.isFinite(n) && n > 0 ? n : null
}

function replaceTemplates(input: string): string {
  let out = ""
  let i = 0
  while (i < input.length) {
    if (input.startsWith("{{", i)) {
      const end = scanClose(input, i, "{{", "}}")
      if (end < 0) {
        out += input[i]
        i += 1
        continue
      }
      out += renderTemplate(input.slice(i + 2, end))
      i = end + 2
      continue
    }
    out += input[i]
    i += 1
  }
  return out
}

function renderTemplate(body: string): string {
  const linked = replaceLinks(body)
  const parts = splitPipes(linked).map((part) => part.trim())
  const name = (parts[0] ?? "").toLowerCase().replace(/_/g, " ")
  const args = parts.slice(1).filter((part) => part && !part.includes("="))
  if (name === "sortname") return args.join(" ")
  if (name === "nowrap" || name === "small" || name === "nobr") return args.join(" ")
  if (name === "dts") return linked.match(/\b(19[5-9]\d|20[0-2]\d)\b/)?.[0] ?? ""
  if (name === "'s" || name === "'") return "'"
  if (name === "ndash" || name === "mdash") return "–"
  return ""
}

function replaceLinks(input: string): string {
  let out = ""
  let i = 0
  while (i < input.length) {
    if (input.startsWith("[[", i)) {
      const end = scanClose(input, i, "[[", "]]")
      if (end < 0) {
        out += input[i]
        i += 1
        continue
      }
      const parts = splitPipes(input.slice(i + 2, end)).map((part) => part.trim())
      const target = parts[0] ?? ""
      if (/^(file|image):/i.test(target)) {
        i = end + 2
        continue
      }
      const shown = (parts[1] ?? target).replace(/#.*$/, "")
      out += shown
      i = end + 2
      continue
    }
    out += input[i]
    i += 1
  }
  return out
}

function splitPipes(input: string): string[] {
  const parts: string[] = []
  let buf = ""
  let depth = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i] ?? ""
    if (ch === "{" || ch === "[") depth += 1
    else if (ch === "}" || ch === "]") depth = Math.max(0, depth - 1)
    if (ch === "|" && depth === 0) {
      parts.push(buf)
      buf = ""
      continue
    }
    buf += ch
  }
  parts.push(buf)
  return parts
}

function scanClose(text: string, start: number, open: string, close: string): number {
  let depth = 0
  let i = start
  while (i < text.length) {
    if (text.startsWith(open, i)) {
      depth += 1
      i += open.length
      continue
    }
    if (text.startsWith(close, i)) {
      depth -= 1
      if (depth === 0) return i
      i += close.length
      continue
    }
    i += 1
  }
  return -1
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, digits: string) => {
      const code = Number(digits)
      return code > 0 && code < 65536 ? String.fromCharCode(code) : ""
    })
    .replace(/&([a-z]+);/gi, (entity, name: string) => {
      const known: Record<string, string> = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
        nbsp: " ",
        ndash: "–",
        mdash: "—",
      }
      return known[name.toLowerCase()] ?? entity
    })
}
