/**
 * GET /api/era-charts?shelf=90s
 *
 * Billboard lists published on Wikipedia. No key. Titles and ranks only.
 * Wikipedia asks for a descriptive User-Agent and a cache, so each shelf
 * stays in memory for 12 hours.
 */

import {
  eraShelf,
  isEraShelfId,
  parseWeeksWikitext,
  parseYearEndWikitext,
  rankWeeks,
  rankYearEnd,
  wikipediaUrl,
  type EraChartsPayload,
  type EraShelfId,
  type WeeksPage,
  type YearEndPage,
} from "../../src/lib/eraCharts.ts"

export type EraChartsResult = {
  status: number
  body: EraChartsPayload | { error: string; code: "bad_shelf" | "upstream" }
  cacheControl?: string
}

const CACHE_MS = 12 * 60 * 60 * 1000
const USER_AGENT =
  "DJVault/1.0 (https://jasonreis.dev/djvault/; era charts) node"

const GRUNGE_ARTISTS = [
  "nirvana",
  "pearl jam",
  "soundgarden",
  "alice in chains",
  "stone temple pilots",
  "hole",
  "screaming trees",
  "mad season",
  "temple of the dog",
  "mudhoney",
  "mother love bone",
]

const PUNK_ARTISTS = [
  "green day",
  "offspring",
  "rancid",
  "bad religion",
  "blink-182",
  "nofx",
  "pennywise",
  "social distortion",
  "sum 41",
  "rise against",
  "ramones",
  "sex pistols",
  "clash",
  "buzzcocks",
  "stooges",
  "dead kennedys",
  "minor threat",
  "fugazi",
  "alkaline trio",
  "black flag",
  "misfits",
  "bad brains",
  "against me",
  "descendents",
]

const ROCK = "List of Billboard Mainstream Rock number-one songs of the "
const ALT_90S = "List of Billboard Modern Rock Tracks number ones of the 1990s"
const ALT_00S = "List of Billboard Alternative Songs number ones of the 2000s"
const ALT_10S = "List of Billboard Alternative Songs number ones of the 2010s"

interface PageRef {
  title: string
  /** Set for year-end Hot 100 pages. The Wikipedia title redirects for 1950–1958. */
  year?: number
}

interface ShelfPlan {
  pages: PageRef[]
  mode: "year-end" | "weeks"
  artists?: readonly string[]
  limit: number
}

let memory: Map<string, { expires: number; body: EraChartsPayload }> | null = null

export function resetEraChartsCache(): void {
  memory = null
}

function decadePages(from: number, to: number): PageRef[] {
  const pages: PageRef[] = []
  for (let year = from; year <= to; year++) {
    pages.push({
      title: `Billboard Year-End Hot 100 singles of ${year}`,
      year,
    })
  }
  return pages
}

function planFor(id: EraShelfId, nowYear: number): ShelfPlan {
  switch (id) {
    case "50s":
      return { mode: "year-end", pages: decadePages(1950, 1959), limit: 12 }
    case "60s":
      return { mode: "year-end", pages: decadePages(1960, 1969), limit: 12 }
    case "70s":
      return { mode: "year-end", pages: decadePages(1970, 1979), limit: 12 }
    case "80s":
      return { mode: "year-end", pages: decadePages(1980, 1989), limit: 12 }
    case "90s":
      return { mode: "year-end", pages: decadePages(1990, 1999), limit: 12 }
    case "00s":
      return { mode: "year-end", pages: decadePages(2000, 2009), limit: 12 }
    case "10s":
      return { mode: "year-end", pages: decadePages(2010, 2019), limit: 12 }
    case "20s":
      return {
        mode: "year-end",
        pages: decadePages(2020, Math.max(2020, nowYear)),
        limit: 12,
      }
    case "rock-80s":
      return { mode: "weeks", pages: [{ title: `${ROCK}1980s` }], limit: 12 }
    case "rock-90s":
      return { mode: "weeks", pages: [{ title: `${ROCK}1990s` }], limit: 12 }
    case "rock-00s":
      return { mode: "weeks", pages: [{ title: `${ROCK}2000s` }], limit: 12 }
    case "rock-10s":
      return { mode: "weeks", pages: [{ title: `${ROCK}2010s` }], limit: 12 }
    case "grunge":
      return {
        mode: "weeks",
        pages: [{ title: `${ROCK}1990s` }, { title: ALT_90S }],
        artists: GRUNGE_ARTISTS,
        limit: 16,
      }
    case "punk":
      return {
        mode: "weeks",
        pages: [{ title: ALT_90S }, { title: ALT_00S }, { title: ALT_10S }],
        artists: PUNK_ARTISTS,
        limit: 16,
      }
    case "alt-90s":
      return { mode: "weeks", pages: [{ title: ALT_90S }], limit: 12 }
  }
}

interface WikiPage {
  title: string
  wikitext: string
}

async function fetchWikiPage(
  fetchImpl: typeof fetch,
  title: string,
): Promise<WikiPage | null> {
  const url = new URL("https://en.wikipedia.org/w/api.php")
  url.searchParams.set("action", "query")
  url.searchParams.set("prop", "revisions")
  url.searchParams.set("rvprop", "content")
  url.searchParams.set("rvslots", "main")
  url.searchParams.set("titles", title)
  url.searchParams.set("redirects", "1")
  url.searchParams.set("format", "json")
  url.searchParams.set("formatversion", "2")

  const res = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      "Api-User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) return null
  const json = (await res.json()) as {
    query?: {
      pages?: Array<{
        title?: string
        missing?: boolean
        invalid?: boolean
        revisions?: Array<{ slots?: { main?: { content?: string } } }>
      }>
    }
  }
  const page = json.query?.pages?.[0]
  if (!page || page.missing || page.invalid) return null
  const wikitext = page.revisions?.[0]?.slots?.main?.content
  if (typeof wikitext !== "string" || !wikitext.trim()) return null
  return { title: page.title?.trim() || title, wikitext }
}

async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor
        cursor += 1
        results[index] = await fn(items[index]!)
      }
    },
  )
  await Promise.all(workers)
  return results
}

async function loadShelf(
  fetchImpl: typeof fetch,
  id: EraShelfId,
  nowYear: number,
): Promise<EraChartsPayload | null> {
  const plan = planFor(id, nowYear)
  const shelf = eraShelf(id)
  const loaded = await mapPool(plan.pages, 4, async (page) => {
    try {
      const wiki = await fetchWikiPage(fetchImpl, page.title)
      return wiki ? { page, wiki } : null
    } catch (err) {
      console.error(
        "[era-charts] page failed",
        page.title,
        err instanceof Error ? err.message : err,
      )
      return null
    }
  })
  const hits = loaded.filter((row): row is NonNullable<typeof row> => row !== null)
  if (hits.length === 0) return null

  const tracks =
    plan.mode === "year-end"
      ? rankYearEnd(
          hits.flatMap(({ page, wiki }): YearEndPage[] => {
            const year = page.year
            if (!year) return []
            return [
              {
                year,
                pageTitle: wiki.title,
                rows: parseYearEndWikitext(wiki.wikitext),
              },
            ]
          }),
          plan.limit,
        )
      : rankWeeks(
          hits.map(
            ({ wiki }): WeeksPage => ({
              pageTitle: wiki.title,
              rows: parseWeeksWikitext(wiki.wikitext),
            }),
          ),
          plan.limit,
          plan.artists,
        )

  if (tracks.length === 0) return null
  const sourceTitle = hits[0]?.wiki.title ?? plan.pages[0]?.title ?? shelf.label
  return {
    shelf: id,
    label: shelf.label,
    source: shelf.source,
    sourceUrl: wikipediaUrl(sourceTitle),
    updatedAt: new Date().toISOString(),
    tracks,
  }
}

export async function handleEraCharts(
  shelfId: string | null,
  fetchImpl: typeof fetch = fetch,
  nowYear = new Date().getFullYear(),
): Promise<EraChartsResult> {
  const requested = (shelfId ?? "90s").trim()
  if (!isEraShelfId(requested)) {
    return {
      status: 400,
      body: { error: "Unknown chart.", code: "bad_shelf" },
    }
  }

  const now = Date.now()
  const useCache = fetchImpl === fetch
  const cache = memory ?? new Map()
  if (useCache) {
    const hit = cache.get(requested)
    if (hit && hit.expires > now) {
      return {
        status: 200,
        body: hit.body,
        cacheControl: "public, max-age=43200",
      }
    }
  }

  try {
    const body = await loadShelf(fetchImpl, requested, nowYear)
    if (!body) {
      return {
        status: 502,
        body: {
          error: "That chart is unavailable right now.",
          code: "upstream",
        },
      }
    }
    if (useCache) {
      if (!memory) memory = cache
      memory.set(requested, { expires: now + CACHE_MS, body })
    }
    return {
      status: 200,
      body,
      cacheControl: "public, max-age=43200",
    }
  } catch (err) {
    console.error(
      "[era-charts] sources failed",
      err instanceof Error ? err.message : err,
    )
    return {
      status: 502,
      body: {
        error: "That chart is unavailable right now.",
        code: "upstream",
      },
    }
  }
}
