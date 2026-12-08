import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { handleYouTubeOEmbed } from "../functions/_lib/youtubeOembed.ts"
import { draftFromClipMeta } from "../src/lib/youtubeClipMeta.ts"

const VIDEO_ID = "abcdefghijk"

describe("GET /api/youtube/oembed", () => {
  it("returns the video title and channel for a pasted id", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = decodeURIComponent(String(input))
      assert.match(url, new RegExp(`youtube\\.com/oembed\\?format=json`))
      assert.match(url, new RegExp(`watch\\?v=${VIDEO_ID}`))
      return Response.json({
        title: "Metallica - Enter Sandman (Official Music Video)",
        author_name: "Metallica",
      })
    }

    const result = await handleYouTubeOEmbed(
      new URLSearchParams({ id: VIDEO_ID }),
      fetchImpl,
    )

    assert.equal(result.status, 200)
    assert.equal(result.cacheControl, "public, max-age=86400")
    assert.deepEqual(result.body, {
      youtubeId: VIDEO_ID,
      title: "Metallica - Enter Sandman (Official Music Video)",
      channelTitle: "Metallica",
    })
  })

  it("rejects an id that is not a YouTube video id", async () => {
    const result = await handleYouTubeOEmbed(
      new URLSearchParams({ id: "https://example.com" }),
      async () => {
        throw new Error("should not fetch")
      },
    )
    assert.equal(result.status, 400)
    if (!("code" in result.body)) throw new Error("expected error body")
    assert.equal(result.body.code, "bad_request")
  })

  it("says the video could not be read when YouTube hides it", async () => {
    const result = await handleYouTubeOEmbed(
      new URLSearchParams({ id: VIDEO_ID }),
      async () => new Response("nope", { status: 401 }),
    )
    assert.equal(result.status, 404)
    if (!("code" in result.body)) throw new Error("expected error body")
    assert.equal(result.body.code, "not_found")
  })

  it("fills the add-track draft from that title and channel", () => {
    assert.deepEqual(
      draftFromClipMeta({
        title: "Metallica - Enter Sandman (Official Music Video)",
        channelTitle: "Metallica",
      }),
      {
        title: "Enter Sandman",
        artist: "Metallica",
        genre: "Metal",
        year: 1991,
        era: "90s",
      },
    )
    assert.deepEqual(
      draftFromClipMeta({
        title: "Metallica: Enter Sandman (Official Music Video)",
        channelTitle: "Metallica",
      }),
      {
        title: "Enter Sandman",
        artist: "Metallica",
        genre: "Metal",
        year: 1991,
        era: "90s",
      },
    )
  })
})
