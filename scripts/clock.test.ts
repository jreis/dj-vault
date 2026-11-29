import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { formatClock } from "../src/lib/clock.ts"

describe("formatClock", () => {
  it("pads seconds and keeps minutes unpadded under an hour", () => {
    assert.equal(formatClock(0), "0:00")
    assert.equal(formatClock(5), "0:05")
    assert.equal(formatClock(59.9), "0:59")
    assert.equal(formatClock(65), "1:05")
    assert.equal(formatClock(600), "10:00")
  })

  it("adds hours only past an hour", () => {
    assert.equal(formatClock(3600), "1:00:00")
    assert.equal(formatClock(3661), "1:01:01")
  })

  it("treats missing times as the start", () => {
    assert.equal(formatClock(Number.NaN), "0:00")
    assert.equal(formatClock(-4), "0:00")
    assert.equal(formatClock(Number.POSITIVE_INFINITY), "0:00")
  })
})
