import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  chartKey,
  extractYoutubeIds,
  genreHintForSources,
  isHolidayTitle,
  parseAppleChart,
  parseDeezerChart,
  parseXMentions,
  rankChartCandidates,
  xMentionPoints,
} from "../src/lib/chartRank.ts"
import { handleCharts, resetChartsCache } from "../functions/_lib/charts.ts"

describe("chartKey", () => {
  it("folds The, punctuation, and parentheticals", () => {
    assert.equal(
      chartKey("The Goo Goo Dolls", "Iris (Remastered)"),
      chartKey("Goo Goo Dolls", "Iris"),
    )
  })
})

describe("extractYoutubeIds", () => {
  it("reads watch, short, and youtu.be links", () => {
    const text = [
      "https://youtu.be/JWdZEumNRmI",
      "https://www.youtube.com/watch?v=0PItMuGp39Q&feature=youtu.be",
      "https://youtube.com/shorts/abcdefghijk",
      "https://example.com/watch?v=notanidxx",
    ].join(" ")
    assert.deepEqual(extractYoutubeIds(text), [
      "JWdZEumNRmI",
      "0PItMuGp39Q",
      "abcdefghijk",
    ])
  })
})

describe("rankChartCandidates", () => {
  it("adds scores when the same song is on two charts and prefers the Deezer preview", () => {
    const ranked = rankChartCandidates([
      {
        title: "Iris",
        artist: "The Goo Goo Dolls",
        source: "apple-rock",
        rank: 1,
        previewUrl: "https://audio.example/preview.m4a",
        pageUrl: "https://music.apple.com/iris",
      },
      {
        title: "Iris (Remastered)",
        artist: "Goo Goo Dolls",
        source: "deezer-rock",
        rank: 2,
        previewUrl: "https://cdnt-preview.dzcdn.net/api/1/preview.mp3",
      },
      {
        title: "Run-Around",
        artist: "Blues Traveler",
        source: "apple-rock",
        rank: 2,
      },
    ])
    assert.equal(ranked[0]?.title, "Iris")
    assert.equal(ranked[0]?.score, 12 + 11)
    assert.equal(ranked[0]?.sources.length, 2)
    assert.equal(
      ranked[0]?.previewUrl,
      "https://cdnt-preview.dzcdn.net/api/1/preview.mp3",
    )
    assert.ok((ranked[1]?.score ?? 0) < (ranked[0]?.score ?? 0))
  })

  it("keeps a real rock song above seasonal covers, including ones with no Christmas in the title", () => {
    const ranked = rankChartCandidates([
      {
        title: "Little Drummer Boy",
        artist: "Low",
        source: "deezer-rock",
        rank: 2,
      },
      {
        title: "Little Drummer Boy",
        artist: "Low",
        source: "deezer-alternative",
        rank: 3,
      },
      {
        title: "Rockin' Around the Christmas Tree",
        artist: "Brenda Lee",
        source: "deezer-rock",
        rank: 1,
      },
      {
        title: "Sweet Child O' Mine",
        artist: "Guns N' Roses",
        source: "deezer-rock",
        rank: 6,
      },
    ])
    assert.equal(ranked[0]?.title, "Sweet Child O' Mine")
    assert.equal(isHolidayTitle("Holiday"), false)
    assert.equal(isHolidayTitle("Little Drummer Boy"), true)
  })

  it("drops javascript preview urls", () => {
    const ranked = rankChartCandidates([
      {
        title: "Paranoid",
        artist: "Black Sabbath",
        source: "apple-metal",
        rank: 1,
        previewUrl: "javascript:alert(1)",
      },
    ])
    assert.equal(ranked[0]?.previewUrl, null)
  })
})

describe("x mentions", () => {
  it("sums likes per video and scores a viral post like a chart leader", () => {
    const mentions = parseXMentions({
      data: [
        {
          text: "play https://youtu.be/abcdefghijk",
          public_metrics: { like_count: 40 },
        },
        {
          text: "again",
          entities: {
            urls: [
              { expanded_url: "https://www.youtube.com/watch?v=abcdefghijk" },
            ],
          },
          public_metrics: { like_count: 60 },
        },
        {
          text: "other https://youtu.be/ZZZZZZZZZZZ",
          public_metrics: { like_count: 10 },
        },
      ],
    })
    assert.equal(mentions[0]?.youtubeId, "abcdefghijk")
    assert.equal(mentions[0]?.likes, 100)
    assert.equal(xMentionPoints(1000), 12)
    assert.equal(xMentionPoints(0), 6)
  })
})

describe("chart parsers", () => {
  it("reads an Apple RSS entry", () => {
    const rows = parseAppleChart(
      {
        feed: {
          entry: {
            "im:name": { label: "Enter Sandman" },
            "im:artist": { label: "Metallica" },
            "im:image": [{ label: "https://images.example/art.jpg" }],
            link: [
              {
                attributes: {
                  rel: "alternate",
                  type: "text/html",
                  href: "https://music.apple.com/sandman",
                },
              },
              {
                attributes: {
                  title: "Preview",
                  rel: "enclosure",
                  type: "audio/x-m4a",
                  href: "https://audio.example/sandman.m4a",
                },
              },
            ],
          },
        },
      },
      "apple-metal",
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.artist, "Metallica")
    assert.equal(rows[0]?.previewUrl, "https://audio.example/sandman.m4a")
    assert.equal(genreHintForSources(["apple-metal"]), "Metal")
  })

  it("reads a Deezer track", () => {
    const rows = parseDeezerChart(
      {
        data: [
          {
            title: "Paranoid (Remaster)",
            title_short: "Paranoid",
            position: 4,
            preview: "https://cdnt-preview.dzcdn.net/api/1/p.mp3",
            link: "https://www.deezer.com/track/1",
            artist: { name: "Black Sabbath" },
            album: { cover_medium: "https://cdn.example/cover.jpg" },
          },
        ],
      },
      "deezer-metal",
    )
    assert.equal(rows[0]?.title, "Paranoid")
    assert.equal(rows[0]?.rank, 4)
  })
})

describe("handleCharts", () => {
  it("merges a live-shaped Apple feed with an X post and survives an X 401", async () => {
    resetChartsCache()
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes("genre=21")) {
        return Response.json({
          feed: {
            entry: [
              {
                "im:name": { label: "Iris" },
                "im:artist": { label: "The Goo Goo Dolls" },
              },
            ],
          },
        })
      }
      if (url.includes("api.x.com")) return new Response("no", { status: 401 })
      return new Response("missing", { status: 404 })
    }

    const failedX = await handleCharts(
      { X_BEARER_TOKEN: "secret" },
      fetchImpl,
    )
    assert.equal(failedX.status, 200)
    assert.equal("xEnabled" in failedX.body && failedX.body.xEnabled, false)
    assert.equal(
      "tracks" in failedX.body && failedX.body.tracks[0]?.title,
      "Iris",
    )

    resetChartsCache()
    const withX: typeof fetch = async (input) => {
      const url = String(input)
      if (url.includes("itunes.apple.com") || url.includes("api.deezer.com")) {
        return new Response("down", { status: 503 })
      }
      if (url.includes("api.x.com")) {
        return Response.json({
          data: [
            {
              text: "https://youtu.be/abcdefghijk",
              public_metrics: { like_count: 80 },
            },
          ],
        })
      }
      if (url.includes("oembed")) {
        return Response.json({
          title: "Metallica - Enter Sandman",
          author_name: "MetallicaVEVO",
        })
      }
      return new Response("missing", { status: 404 })
    }
    const xOnly = await handleCharts({ X_BEARER_TOKEN: "secret" }, withX)
    assert.equal(xOnly.status, 200)
    if (!("tracks" in xOnly.body)) throw new Error("expected tracks")
    assert.equal(xOnly.body.xEnabled, true)
    assert.equal(xOnly.body.tracks[0]?.title, "Enter Sandman")
    assert.equal(xOnly.body.tracks[0]?.artist, "Metallica")
    assert.equal(xOnly.body.tracks[0]?.youtubeId, "abcdefghijk")
  })

  it("returns 502 when every source fails", async () => {
    resetChartsCache()
    const fetchImpl: typeof fetch = async () => new Response("no", { status: 503 })
    const result = await handleCharts({}, fetchImpl)
    assert.equal(result.status, 502)
  })
})
