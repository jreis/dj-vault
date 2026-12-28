import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  artistMatchesScene,
  parseWeeksWikitext,
  parseYearEndWikitext,
  plainWiki,
  rankWeeks,
  rankYearEnd,
} from "../src/lib/eraCharts.ts"
import { handleEraCharts, resetEraChartsCache } from "../functions/_lib/eraCharts.ts"

const YEAR_END = `
{| class="wikitable sortable"
|-
! scope="col"| No.
! scope="col"| Title
! scope="col"| Artist(s)
|-
|1 || "[[Careless Whisper]]" || [[George Michael]]
|-
|2 || "[[Like a Virgin (song)|Like a Virgin]]" || [[Madonna]]
|-
|4 || "[[Sam's Song (song)|Sam's Song]]" || rowspan="2"| [[Gary Crosby (actor)|Gary]] & [[Bing Crosby]]
|-
|5 || "[[Play a Simple Melody]]"
|-
|11 || "[[Too Low to Count]]" || [[Someone]]
|}
`

const WEEKS = `
{| class="wikitable"
|-
!Issue date
!Song
!Artist(s)
!Weeks at<br />number one
!Ref
|-
!colspan=5|{{anchor|1991}}1991
|-
| March 21
| "[[Smells Like Teen Spirit]]"
| [[Nirvana (band)|Nirvana]]
| 1
|<ref>a long note with | pipes</ref>
|-
| April 4
| "[[Mysterious Ways (song)|Mysterious Ways]]" (1992)
| {{sortname|The|U2}}
| 4
|
|-
| May 2
| "[[Smells Like Teen Spirit]]"
| [[Nirvana (band)|Nirvana]]
| 2
|
|-
!colspan=5|1994
|-
| July 2
| bgcolor="#ffff99"| "[[Black Hole Sun]]" {{dagger}}
| [[Soundgarden]]
| 7
|
|-
| August 1
| "[[1979 (song)|1979]]"
| [[The Smashing Pumpkins]]
| 3
|
|}
`

describe("plainWiki", () => {
  it("keeps the visible label of a piped link and a sortname", () => {
    assert.equal(
      plainWiki("[[Like a Virgin (song)|Like a Virgin]]"),
      "Like a Virgin",
    )
    assert.equal(plainWiki("{{sortname|The|Rolling Stones}}"), "The Rolling Stones")
  })
})

describe("parseYearEndWikitext", () => {
  it("reads ranks, piped titles, and an artist shared with rowspan", () => {
    const rows = parseYearEndWikitext(YEAR_END)
    assert.equal(rows[0]?.title, "Careless Whisper")
    assert.equal(rows[0]?.artist, "George Michael")
    assert.equal(rows[1]?.title, "Like a Virgin")
    assert.equal(rows[3]?.title, "Play a Simple Melody")
    assert.equal(rows[3]?.artist, "Gary & Bing Crosby")
    assert.equal(rows.find((row) => row.rank === 11)?.title, "Too Low to Count")
  })
})

describe("rankYearEnd", () => {
  it("orders year-end number ones by year and lets a repeat outrank a one-year number one", () => {
    const ranked = rankYearEnd(
      [
        {
          year: 1984,
          pageTitle: "Billboard Year-End Hot 100 singles of 1984",
          rows: [
            { rank: 1, title: "When Doves Cry", artist: "Prince" },
            { rank: 2, title: "Jump", artist: "Van Halen" },
          ],
        },
        {
          year: 1983,
          pageTitle: "Billboard Year-End Hot 100 singles of 1983",
          rows: [
            { rank: 1, title: "Every Breath You Take", artist: "The Police" },
            { rank: 5, title: "Jump", artist: "Van Halen" },
          ],
        },
      ],
      12,
    )
    assert.equal(ranked[0]?.title, "Jump")
    assert.equal(ranked[0]?.detail, "1984 · #2")
    assert.equal(ranked[1]?.title, "Every Breath You Take")
    assert.equal(ranked[1]?.detail, "1983 · #1")
    assert.equal(ranked[2]?.title, "When Doves Cry")
    assert.ok(ranked[0]?.pageUrl.includes("1984"))
  })

  it("drops ranks past the top 10", () => {
    const ranked = rankYearEnd(
      [
        {
          year: 1985,
          pageTitle: "Billboard Year-End Hot 100 singles of 1985",
          rows: parseYearEndWikitext(YEAR_END),
        },
      ],
      12,
    )
    assert.equal(
      ranked.some((row) => row.title === "Too Low to Count"),
      false,
    )
    assert.equal(ranked[0]?.detail, "1985 · #1")
  })
})

describe("parseWeeksWikitext", () => {
  it("sums a return to number one, reads section years, and ignores a year inside the title", () => {
    const rows = parseWeeksWikitext(WEEKS)
    const spirit = rows.filter((row) => row.title === "Smells Like Teen Spirit")
    assert.equal(spirit.length, 2)
    assert.equal(spirit[0]?.artist, "Nirvana")
    assert.equal(spirit[0]?.year, 1991)
    const ways = rows.find((row) => row.title === "Mysterious Ways")
    assert.equal(ways?.artist, "The U2")
    assert.equal(ways?.year, 1991)
    const sun = rows.find((row) => row.title === "Black Hole Sun")
    assert.equal(sun?.weeks, 7)
    assert.equal(sun?.year, 1994)
    const pumpkin = rows.find((row) => row.title === "1979")
    assert.equal(pumpkin?.year, 1994)
  })
})

describe("rankWeeks", () => {
  it("keeps the longer run across pages and filters to a scene", () => {
    const pages = [
      {
        pageTitle: "Mainstream",
        rows: parseWeeksWikitext(WEEKS),
      },
      {
        pageTitle: "Modern",
        rows: [
          { title: "Black Hole Sun", artist: "Soundgarden", weeks: 2, year: 1994 },
          { title: "Wonderwall", artist: "Oasis", weeks: 10, year: 1995 },
        ],
      },
    ]
    const ranked = rankWeeks(pages, 10, ["nirvana", "soundgarden"])
    assert.deepEqual(
      ranked.map((row) => row.title),
      ["Black Hole Sun", "Smells Like Teen Spirit"],
    )
    assert.equal(ranked[0]?.detail, "1994 · 7 weeks at #1")
    assert.equal(ranked[1]?.detail, "1991 · 3 weeks at #1")
  })
})

describe("artistMatchesScene", () => {
  it("matches a band name and skips a lookalike", () => {
    assert.equal(artistMatchesScene("Hole", ["hole"]), true)
    assert.equal(artistMatchesScene("Household", ["hole"]), false)
    assert.equal(artistMatchesScene("Ozzy Osbourne", ["ozzy"]), true)
    assert.equal(artistMatchesScene("Mötley Crüe", ["motley crue"]), true)
    assert.equal(artistMatchesScene("Studio", ["dio"]), false)
    assert.equal(artistMatchesScene("Ronnie James Dio", ["dio"]), true)
  })
})

function wikiResponse(title: string, wikitext: string): Response {
  return Response.json({
    query: {
      pages: [
        {
          title,
          revisions: [{ slots: { main: { content: wikitext } } }],
        },
      ],
    },
  })
}

function yearEndPage(year: number): string {
  return `
{| class="wikitable"
|-
! No.
! Title
! Artist(s)
|-
|1 || "[[Song ${year}]]" || [[Artist ${year}]]
|-
|2 || "[[Runner ${year}]]" || [[Other ${year}]]
|}
`
}

describe("handleEraCharts", () => {
  it("builds a decade from year-end pages and skips a missing year", async () => {
    resetEraChartsCache()
    const fetchImpl: typeof fetch = async (input) => {
      const title = new URL(String(input)).searchParams.get("titles") ?? ""
      const year = Number(title.match(/\d{4}/)?.[0])
      if (!year || year === 1982) {
        return Response.json({ query: { pages: [{ missing: true }] } })
      }
      return wikiResponse(title, yearEndPage(year))
    }
    const result = await handleEraCharts("80s", fetchImpl, 2026)
    assert.equal(result.status, 200)
    if (!("tracks" in result.body)) throw new Error("expected tracks")
    assert.equal(result.body.label, "80s")
    assert.equal(result.body.tracks[0]?.title, "Song 1980")
    assert.equal(
      result.body.tracks.some((track) => track.title === "Song 1982"),
      false,
    )
    assert.equal(result.body.tracks.length, 12)
  })

  it("keeps grunge artists and drops the rest of the radio chart", async () => {
    resetEraChartsCache()
    const fetchImpl: typeof fetch = async (input) => {
      const title = new URL(String(input)).searchParams.get("titles") ?? ""
      if (!title.includes("1990s")) {
        return Response.json({ query: { pages: [{ missing: true }] } })
      }
      return wikiResponse(title, WEEKS)
    }
    const result = await handleEraCharts("grunge", fetchImpl, 2026)
    assert.equal(result.status, 200)
    if (!("tracks" in result.body)) throw new Error("expected tracks")
    const titles = result.body.tracks.map((track) => track.title)
    assert.ok(titles.includes("Smells Like Teen Spirit"))
    assert.ok(titles.includes("Black Hole Sun"))
    assert.equal(titles.includes("Mysterious Ways"), false)
    assert.equal(titles.includes("1979"), false)
  })

  it("rejects an unknown shelf and returns 502 when every page fails", async () => {
    resetEraChartsCache()
    const bad = await handleEraCharts("disco", async () => {
      throw new Error("should not fetch")
    })
    assert.equal(bad.status, 400)

    const down: typeof fetch = async () => new Response("no", { status: 503 })
    const result = await handleEraCharts("90s", down, 2026)
    assert.equal(result.status, 502)
  })
})
