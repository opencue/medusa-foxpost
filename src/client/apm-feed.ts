/**
 * Foxpost APM (parcel locker) public list helper
 *
 * Data source: https://cdn.foxpost.hu/foxplus.json  (public, no credentials)
 *
 * Key fields in the feed:
 *   operator_id  — used as `destination` in CreateParcelRequest (e.g. "hu693")
 *   place_id     — numeric identifier, NOT used in parcel API
 *   name         — display name
 *   city         — city
 *   zip          — postal code
 *   address      — street address
 *
 * Cache: in-memory, TTL 15 minutes.
 */

export const APM_FEED_URL = "https://cdn.foxpost.hu/foxplus.json"

const TTL_MS = 15 * 60 * 1000
const FETCH_TIMEOUT_MS = 15_000

export type FoxpostApmPoint = {
  operator_id: string
  place_id?: string
  name: string
  city: string
  zip: string
  address: string
}

// ─── Cache ─────────────────────────────────────────────────────────────────────

type ApmCache = {
  points: FoxpostApmPoint[]
  fetchedAt: number
}

let _cache: ApmCache | undefined
let _load: Promise<FoxpostApmPoint[]> | undefined

// ─── Parsing ───────────────────────────────────────────────────────────────────

function parseApmFeed(raw: unknown): FoxpostApmPoint[] {
  if (!Array.isArray(raw)) return []
  const results: FoxpostApmPoint[] = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const r = item as Record<string, unknown>
    const operatorId =
      typeof r["operator_id"] === "string" ? r["operator_id"].trim() : ""
    const name =
      typeof r["name"] === "string" ? r["name"].trim() : ""
    if (!operatorId || !name) continue
    results.push({
      operator_id: operatorId,
      place_id: typeof r["place_id"] === "string" ? r["place_id"] : String(r["place_id"] ?? ""),
      name,
      city: typeof r["city"] === "string" ? r["city"].trim() : "",
      zip: typeof r["zip"] === "string" ? r["zip"].trim() : "",
      address: typeof r["address"] === "string" ? r["address"].trim() : "",
    })
  }
  return results
}

// ─── Fetch ─────────────────────────────────────────────────────────────────────

async function doFetch(): Promise<FoxpostApmPoint[]> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const res = await fetch(APM_FEED_URL, { signal: controller.signal })
    if (!res.ok) {
      throw new Error(`Foxpost APM feed returned HTTP ${res.status}`)
    }
    const data = await res.json()
    const points = parseApmFeed(data)
    if (points.length === 0) {
      throw new Error("Foxpost APM feed returned no points")
    }
    _cache = { points, fetchedAt: Date.now() }
    return points
  } finally {
    clearTimeout(timer)
    _load = undefined
  }
}

/**
 * Returns the full FOXPOST APM list from the public foxplus.json feed.
 * Results are cached in-memory for 15 minutes.
 */
export async function fetchFoxpostApmList(): Promise<FoxpostApmPoint[]> {
  const now = Date.now()
  if (_cache && now - _cache.fetchedAt < TTL_MS) {
    return _cache.points
  }
  // Coalesce parallel calls
  _load ??= doFetch()
  return _load
}

/** Clear in-memory cache (useful in tests). */
export function clearApmCache(): void {
  _cache = undefined
  _load = undefined
}
