import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  becauseLine,
  neighborsOf,
  offerFromVault,
  offerTrackAfter,
  suggestionsFromVault,
} from "../src/lib/vaultOffer.ts"

function songs(artist: string, count: number): { artist: string }[] {
  return Array.from({ length: count }, () => ({ artist }))
}

describe("offerFromVault", () => {
  it("offers nothing when the vault has no known neighbors", () => {
    assert.equal(offerFromVault([]), null)
    assert.equal(offerFromVault([{ artist: "Someone New" }]), null)
  })

  it("offers the closest artist who is not already in the vault", () => {
    const offer = offerFromVault(songs("Nirvana", 1))
    assert.ok(offer)
    assert.equal(offer.artist, "Pearl Jam")
    assert.deepEqual(offer.because, ["Nirvana"])
  })

  it("does not offer an artist the vault already has", () => {
    const offer = offerFromVault([
      ...songs("Nirvana", 1),
      ...songs("Pearl Jam", 1),
    ])
    assert.ok(offer)
    assert.notEqual(offer.artist.toLowerCase(), "pearl jam")
    assert.notEqual(offer.artist.toLowerCase(), "nirvana")
    assert.equal(offer.artist, "Soundgarden")
    assert.deepEqual(offer.because, ["Nirvana", "Pearl Jam"])
  })

  it("prefers an artist that more of the vault points at", () => {
    const offer = offerFromVault([
      ...songs("Metallica", 3),
      ...songs("Rage Against the Machine", 2),
      ...songs("Soundgarden", 1),
    ])
    assert.ok(offer)
    assert.equal(offer.artist, "Audioslave")
    assert.deepEqual(offer.because, [
      "Rage Against the Machine",
      "Soundgarden",
    ])
  })

  it("weighs the artists they have more songs by", () => {
    const offer = offerFromVault([
      ...songs("Metallica", 3),
      ...songs("Nirvana", 1),
    ])
    assert.ok(offer)
    assert.equal(offer.artist, "Megadeth")
    assert.deepEqual(offer.because, ["Metallica"])
  })
})

describe("suggestionsFromVault", () => {
  it("does not lead with a neighbor of the alphabetically first artist", () => {
    const tracks = [
      ...songs("AC/DC", 1),
      ...songs("Metallica", 3),
      ...songs("Rage Against the Machine", 2),
      ...songs("Soundgarden", 1),
    ]
    const suggestions = suggestionsFromVault(tracks)
    assert.equal(suggestions[0], "Audioslave")
    assert.ok(suggestions.indexOf("Megadeth") < suggestions.indexOf("Motorhead"))
    assert.ok(suggestions.indexOf("Motorhead") > 11)
  })
})

describe("neighborsOf", () => {
  it("names bands similar to the artist that is playing", () => {
    assert.deepEqual(neighborsOf("Metallica", songs("Metallica", 3)), [
      "Megadeth",
      "Slayer",
      "Anthrax",
      "Testament",
      "Exodus",
      "Pantera",
    ])
  })

  it("skips bands already in the vault", () => {
    assert.deepEqual(
      neighborsOf("Metallica", [
        ...songs("Metallica", 1),
        ...songs("Megadeth", 1),
        ...songs("Slayer", 1),
      ]),
      ["Anthrax", "Testament", "Exodus", "Pantera"],
    )
  })

  it("offers nothing for an artist with no known neighbors", () => {
    assert.deepEqual(neighborsOf("Someone New", songs("Someone New", 1)), [])
  })
})

describe("offerTrackAfter", () => {
  const library = [{ id: "met" }, { id: "nir" }]

  it("stays on the arrival offer until a library track is chosen", () => {
    assert.equal(
      offerTrackAfter(library, null, { type: "click", trackId: "nope" }),
      null,
    )
    assert.equal(
      offerTrackAfter(library, null, {
        type: "play",
        trackId: "guest",
        previousId: null,
      }),
      null,
    )
  })

  it("follows a clicked library track while another song is in focus", () => {
    assert.equal(
      offerTrackAfter(library, null, { type: "click", trackId: "nir" }),
      "nir",
    )
    assert.equal(
      offerTrackAfter(library, "met", { type: "click", trackId: "nir" }),
      "nir",
    )
  })

  it("follows a different library song when playback moves to it", () => {
    assert.equal(
      offerTrackAfter(library, null, {
        type: "play",
        trackId: "met",
        previousId: null,
      }),
      "met",
    )
    assert.equal(
      offerTrackAfter(library, "nir", {
        type: "play",
        trackId: "met",
        previousId: "nir",
      }),
      "met",
    )
  })

  it("keeps a click when the song already playing resumes", () => {
    assert.equal(
      offerTrackAfter(library, "nir", {
        type: "play",
        trackId: "met",
        previousId: "met",
      }),
      "nir",
    )
  })

  it("leaves the offer alone for a song that is not in the library", () => {
    assert.equal(
      offerTrackAfter(library, "met", {
        type: "play",
        trackId: "preview",
        previousId: "met",
      }),
      "met",
    )
  })

  it("returns to the arrival offer when playback stops", () => {
    assert.equal(offerTrackAfter(library, "met", { type: "stop" }), null)
  })
})

describe("becauseLine", () => {
  it("names the vault artists that led here", () => {
    assert.equal(becauseLine(["Nirvana"]), "Because you have Nirvana")
    assert.equal(
      becauseLine(["Nirvana", "Pearl Jam"]),
      "Because you have Nirvana and Pearl Jam",
    )
    assert.equal(
      becauseLine(["Nirvana", "Pearl Jam", "Soundgarden"]),
      "Because you have Nirvana, Pearl Jam, and Soundgarden",
    )
    assert.equal(
      becauseLine(["Nirvana", "Pearl Jam", "Soundgarden", "Alice in Chains"]),
      "Because you have Nirvana, Pearl Jam, Soundgarden, and others",
    )
  })
})
