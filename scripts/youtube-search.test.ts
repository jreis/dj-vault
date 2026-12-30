import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { handleTrackSearch, videoMatchesArtistQuery } from "../functions/_lib/youtubeSimilar.ts"
import {
  pickSignatureVideo,
  signatureSongs,
} from "../src/lib/signatureSongs.ts"

describe("signatureSongs", () => {
  it("names Ace of Spades and Overkill for Motörhead", () => {
    assert.deepEqual(signatureSongs("Motorhead"), [
      "Ace of Spades",
      "Overkill",
    ])
    assert.deepEqual(signatureSongs("Motörhead"), [
      "Ace of Spades",
      "Overkill",
    ])
  })

  it("leaves other artists to the regular search", () => {
    assert.equal(signatureSongs("Nirvana"), null)
  })
})

describe("pickSignatureVideo", () => {
  const videos = [
    {
      title: "Motörhead full concert live at Wacken 2006",
      channelTitle: "Motörhead",
    },
    {
      title: "Motörhead Greatest Hits - Ace of Spades",
      channelTitle: "Motörhead",
    },
    {
      title: "Motörhead - Ace of Spades (Official Video)",
      channelTitle: "Motörhead",
    },
  ]

  it("picks the song, not the concert or the hits bundle", () => {
    assert.equal(
      pickSignatureVideo(videos, "Motorhead", "Ace of Spades")?.title,
      "Motörhead - Ace of Spades (Official Video)",
    )
  })

  it("keeps a live performance of that song", () => {
    assert.equal(
      pickSignatureVideo(
        [
          {
            title: "Motörhead - Overkill (Live)",
            channelTitle: "Motörhead",
          },
        ],
        "Motorhead",
        "Overkill",
      )?.title,
      "Motörhead - Overkill (Live)",
    )
  })

  it("returns nothing when the song is not in the results", () => {
    assert.equal(
      pickSignatureVideo(videos, "Motorhead", "Overkill"),
      null,
    )
  })
})

describe("handleTrackSearch best of", () => {
  it("searches Ace of Spades and Overkill for Motörhead", async () => {
    const queries: string[] = []
    const original = globalThis.fetch
    globalThis.fetch = (async (input: string | URL) => {
      const url = new URL(String(input))
      const q = url.searchParams.get("q") ?? ""
      queries.push(q)
      const song = q.includes("Overkill") ? "Overkill" : "Ace of Spades"
      const id = song === "Overkill" ? "overkillxx1" : "aceofspades"
      return Response.json({
        items: [
          {
            id: { videoId: id },
            snippet: {
              title: `Motörhead - ${song} (Official Video)`,
              channelTitle: "Motörhead",
              thumbnails: {
                medium: { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` },
              },
            },
          },
        ],
      })
    }) as typeof fetch

    try {
      const result = await handleTrackSearch(
        new URLSearchParams({ q: "Motorhead", best: "1" }),
        { YOUTUBE_API_KEY: "test-key" },
      )
      assert.equal(result.status, 200)
      const items = result.body.items as Array<{ title: string }>
      assert.deepEqual(
        items.map((item) => item.title),
        [
          "Motörhead - Ace of Spades (Official Video)",
          "Motörhead - Overkill (Official Video)",
        ],
      )
      assert.deepEqual(queries, [
        "Motorhead Ace of Spades",
        "Motorhead Overkill",
      ])
    } finally {
      globalThis.fetch = original
    }
  })
})

describe("videoMatchesArtistQuery", () => {
  it("keeps official Elvis videos", () => {
    assert.equal(
      videoMatchesArtistQuery(
        {
          title: "Elvis Presley - Suspicious Minds (Official Music Video)",
          channelTitle: "ElvisPresleyVEVO",
        },
        "elvis",
      ),
      true,
    )
  })

  it("matches Motörhead videos when the query has no umlaut", () => {
    assert.equal(
      videoMatchesArtistQuery(
        {
          title: "Motörhead - Ace of Spades (Official Video)",
          channelTitle: "Motörhead",
        },
        "motorhead",
      ),
      true,
    )
  })

  it("drops unrelated mega-hits from a viewCount artist search", () => {
    assert.equal(
      videoMatchesArtistQuery(
        {
          title: "Eminem - Without Me (Official Music Video)",
          channelTitle: "EminemVEVO",
        },
        "elvis",
      ),
      false,
    )
  })

  it("keeps Linda Ronstadt videos when the last name is misspelled", () => {
    assert.equal(
      videoMatchesArtistQuery(
        {
          title: "Linda Ronstadt - Blue Bayou (Official Audio)",
          channelTitle: "LindaRonstadtVEVO",
        },
        "linda ronstandt",
      ),
      true,
    )
  })

  it("matches a two-word artist against a compound VEVO channel", () => {
    assert.equal(
      videoMatchesArtistQuery(
        {
          title: "You're No Good",
          channelTitle: "LindaRonstadtVEVO",
        },
        "linda ronstadt",
      ),
      true,
    )
  })
})
