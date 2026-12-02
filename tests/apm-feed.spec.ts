/**
 * Unit tests for Foxpost APM feed helper.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { fetchFoxpostApmList, clearApmCache, APM_FEED_URL } from "../src/client/apm-feed.js"

const FIXTURE = [
  { operator_id: "hu693", place_id: "693", name: "Budapest Foxpost #1", city: "Budapest", zip: "1051", address: "Vörösmarty tér 1." },
  { operator_id: "hu010", place_id: "10", name: "Győr Foxpost", city: "Győr", zip: "9021", address: "Aradi vértanúk útja 3." },
]

function mockFetch(body: unknown, status = 200) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status < 400 ? "OK" : "Error",
    json: async () => body,
  } as unknown as Response)
}

describe("fetchFoxpostApmList", () => {
  beforeEach(() => clearApmCache())
  afterEach(() => vi.restoreAllMocks())

  it("returns parsed APM list from fixture JSON", async () => {
    mockFetch(FIXTURE)
    const points = await fetchFoxpostApmList()
    expect(points).toHaveLength(2)
    expect(points[0].operator_id).toBe("hu693")
    expect(points[0].name).toBe("Budapest Foxpost #1")
    expect(points[0].city).toBe("Budapest")
  })

  it("fetches the official foxplus.json URL", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => FIXTURE,
    } as unknown as Response)
    clearApmCache()
    await fetchFoxpostApmList()
    expect(spy).toHaveBeenCalledWith(APM_FEED_URL, expect.any(Object))
  })

  it("caches results and does not re-fetch within TTL", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => FIXTURE,
    } as unknown as Response)
    await fetchFoxpostApmList()
    await fetchFoxpostApmList()
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it("throws on HTTP error", async () => {
    mockFetch({}, 503)
    await expect(fetchFoxpostApmList()).rejects.toThrow("HTTP 503")
  })

  it("throws when feed is empty array", async () => {
    mockFetch([])
    await expect(fetchFoxpostApmList()).rejects.toThrow("no points")
  })

  it("skips entries missing operator_id or name", async () => {
    mockFetch([
      { operator_id: "", name: "Should skip" },
      { operator_id: "hu001", name: "" },
      { operator_id: "hu002", name: "Valid" },
    ])
    const points = await fetchFoxpostApmList()
    expect(points).toHaveLength(1)
    expect(points[0].operator_id).toBe("hu002")
  })
})
