/**
 * Foxpost WebAPI client
 *
 * Spec: https://webapi.foxpost.hu/v3/api-docs  (requires HTTP Basic + api-key header)
 * APM list (public): https://cdn.foxpost.hu/foxplus.json
 *
 * Auth:
 *   Authorization: Basic base64(username:password)
 *   api-key: <value>  (request header, in addition to Basic)
 *
 * Endpoints used:
 *   POST /api/parcel?isWeb=true        body: CreateParcelRequest[]  → CreateResponse
 *   POST /api/label/{pageSize}         body: string[]  → PDF binary
 *   GET  /api/tracking/{barcode}       → Tracking
 *   DELETE /api/parcel/{barcode}       → 200 | 204 | 400 ApiError
 *
 * CreateParcelRequest field names (from spec):
 *   recipientName    (max150, req)
 *   recipientPhone   (req)
 *   recipientEmail   (req)
 *   size             enum: xs|s|m|l|xl  (lowercase)
 *   recipientCountry (max3, default "HU")
 *   recipientCity    (max25, required for HD)
 *   recipientZip     (required for HD)
 *   recipientAddress (max150, required for HD)
 *   cod              integer 0–1000000
 *   refCode          (max30)
 *   destination      "Id or operator_id of the APM – only for APM parcels"
 *                    e.g. "hu693" from https://cdn.foxpost.hu/foxplus.json operator_id
 *   comment          (max50)
 *   deliveryNote     (max50)
 *   fragile          boolean
 *   uniqueBarcode    (max20)
 *
 * CreateResponse:
 *   { valid: boolean, parcels: Package[] }
 *   Package is untyped in spec; check parcels[0].clFoxId then parcels[0].barcode for the barcode.
 *   If valid===false or parcels[0].errors is non-empty throw with the FieldError list.
 *
 * Label pageSize enum: A5 | A6 | A7 | _85X85
 *
 * APM list field mapping:
 *   operator_id  → destination  (e.g. "hu693")
 *   place_id     → numeric only, NOT used in parcel API
 */

// ─── Config ──────────────────────────────────────────────────────────────────

export type FoxpostConfig = {
  baseUrl: string
  username: string
  password: string
  apiKey: string
  defaultSize: FoxpostParcelSize
  timeoutMs: number
  autoCreate: boolean
  priceApm: number | null
  priceHome: number | null
}

/** Lowercase enum as the spec defines it */
export type FoxpostParcelSize = "xs" | "s" | "m" | "l" | "xl"

const VALID_SIZES: FoxpostParcelSize[] = ["xs", "s", "m", "l", "xl"]

export type FoxpostLabelPageSize = "A5" | "A6" | "A7" | "_85X85"

// ─── String helpers ───────────────────────────────────────────────────────────

const normalizeString = (value?: string | null): string =>
  typeof value === "string" ? value.trim() : ""

const normalizeOptionalString = (value?: string | null): string | undefined => {
  const s = normalizeString(value)
  return s || undefined
}

/** Truncate to max characters (spec field length constraints). */
const truncate = (s: string, max: number): string =>
  s.length > max ? s.slice(0, max) : s

const parsePositiveInt = (value?: string | null): number | null => {
  if (!value) return null
  const n = parseInt(value, 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

const parseBoolean = (value?: string | null, defaultValue = false): boolean => {
  if (!value) return defaultValue
  return value.trim().toLowerCase() === "true"
}

const normalizeSize = (value?: string | null): FoxpostParcelSize => {
  const s = normalizeString(value).toLowerCase()
  return VALID_SIZES.includes(s as FoxpostParcelSize)
    ? (s as FoxpostParcelSize)
    : "s"
}

// ─── Config resolution ────────────────────────────────────────────────────────

export const resolveFoxpostConfig = (): {
  config?: FoxpostConfig
  missing: string[]
} => {
  const missing: string[] = []

  const username = normalizeString(process.env.FOXPOST_USERNAME)
  const password = normalizeString(process.env.FOXPOST_PASSWORD)
  const apiKey = normalizeString(process.env.FOXPOST_API_KEY)

  if (!username) missing.push("FOXPOST_USERNAME")
  if (!password) missing.push("FOXPOST_PASSWORD")
  if (!apiKey) missing.push("FOXPOST_API_KEY")

  if (missing.length) return { missing }

  const priceApm = parsePositiveInt(process.env.FOXPOST_PRICE_APM)
  const priceHome = parsePositiveInt(process.env.FOXPOST_PRICE_HOME)

  return {
    missing,
    config: {
      baseUrl:
        normalizeString(process.env.FOXPOST_API_BASE_URL) ||
        "https://webapi.foxpost.hu",
      username,
      password,
      apiKey,
      defaultSize: normalizeSize(process.env.FOXPOST_DEFAULT_SIZE),
      timeoutMs: parsePositiveInt(process.env.FOXPOST_API_TIMEOUT_MS) ?? 15000,
      autoCreate: parseBoolean(process.env.FOXPOST_AUTO_CREATE, false),
      priceApm,
      priceHome,
    },
  }
}

// ─── Request helpers ──────────────────────────────────────────────────────────

const buildAuthHeaders = (config: FoxpostConfig): Record<string, string> => {
  const encoded = Buffer.from(
    `${config.username}:${config.password}`
  ).toString("base64")
  return {
    Authorization: `Basic ${encoded}`,
    "api-key": config.apiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  }
}

const fetchWithTimeout = async (
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

const parseJsonResponse = async (res: Response): Promise<unknown> => {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

// ─── Domain types (matching spec field names) ──────────────────────────────────

/**
 * CreateParcelRequest for APM delivery.
 * `destination` = operator_id from foxplus.json (e.g. "hu693").
 * No address fields needed for APM — only destination.
 */
export type FoxpostApmParcelInput = {
  recipientName: string         // max 150
  recipientPhone: string
  recipientEmail: string
  /** operator_id from https://cdn.foxpost.hu/foxplus.json, e.g. "hu693" */
  destination: string
  size: FoxpostParcelSize       // lowercase: xs|s|m|l|xl
  cod: number                   // 0 = no COD
  refCode: string               // max 30
  comment?: string              // max 50
}

/**
 * CreateParcelRequest for home delivery (HD).
 * Address fields are required; no destination field.
 */
export type FoxpostHomeParcelInput = {
  recipientName: string         // max 150
  recipientPhone: string
  recipientEmail: string
  recipientCountry: string      // max 3, default "HU"
  recipientZip: string
  recipientCity: string         // max 25
  recipientAddress: string      // max 150, street + house number
  size: FoxpostParcelSize
  cod: number
  refCode: string               // max 30
  comment?: string              // max 50
}

export type FoxpostParcelInput = FoxpostApmParcelInput | FoxpostHomeParcelInput

/** Spec: Package is untyped; we reflect what the API actually returns */
type FoxpostPackage = {
  clFoxId?: string
  barcode?: string
  errors?: Array<{ field: string; message: string }>
  [key: string]: unknown
}

type FoxpostCreateResponse = {
  valid: boolean
  parcels: FoxpostPackage[]
}

export type FoxpostCreateParcelResult = {
  raw: unknown
  barcode: string | null
}

// ─── Parcel creation ──────────────────────────────────────────────────────────

/**
 * POST /api/parcel?isWeb=true
 *
 * Body: CreateParcelRequest[]  (always an array, even for a single parcel)
 * Response: CreateResponse { valid, parcels }
 *
 * Throws if:
 *  - HTTP status is not 2xx
 *  - valid === false
 *  - parcels[0].errors is non-empty
 */
export const createFoxpostParcel = async (
  input: FoxpostParcelInput,
  config: FoxpostConfig
): Promise<FoxpostCreateParcelResult> => {
  const url = `${config.baseUrl.replace(/\/$/, "")}/api/parcel?isWeb=true`

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: buildAuthHeaders(config),
      // spec: body is an array
      body: JSON.stringify([input]),
    },
    config.timeoutMs
  )

  const raw = await parseJsonResponse(res)

  if (!res.ok) {
    throw new Error(
      `Foxpost API error (${res.status} ${res.statusText}): ${JSON.stringify(raw)}`
    )
  }

  const data = raw as FoxpostCreateResponse
  const pkg: FoxpostPackage | undefined = data?.parcels?.[0]
  const fieldErrors = pkg?.errors

  if (data?.valid === false || (fieldErrors && fieldErrors.length > 0)) {
    const details = Array.isArray(fieldErrors)
      ? fieldErrors
          .map((e) => `${e.field ?? "?"}: ${e.message ?? "?"}`)
          .join(", ")
      : "unknown error"
    throw new Error(`Foxpost: parcel validation failed – ${details}`)
  }

  const barcode =
    normalizeOptionalString(pkg?.clFoxId) ??
    normalizeOptionalString(pkg?.barcode) ??
    null

  return { raw, barcode }
}

// ─── Parcel cancellation ──────────────────────────────────────────────────────

/**
 * DELETE /api/parcel/{barcode}?isWeb=true
 *
 * Spec: returns 200 or 204 on success, 400 ApiError on failure.
 * Throws on error so the caller can decide whether to surface it.
 */
export const cancelFoxpostParcel = async (
  barcode: string,
  config: FoxpostConfig
): Promise<void> => {
  const url = `${config.baseUrl.replace(/\/$/, "")}/api/parcel/${encodeURIComponent(barcode)}?isWeb=true`
  const headers: Record<string, string> = {
    ...buildAuthHeaders(config),
  }
  // DELETE has no body; drop Content-Type
  delete headers["Content-Type"]

  const res = await fetchWithTimeout(
    url,
    { method: "DELETE", headers },
    config.timeoutMs
  )

  if (res.ok || res.status === 204) return

  const data = await parseJsonResponse(res)
  throw new Error(
    `Foxpost cancel error (${res.status} ${res.statusText}): ${JSON.stringify(data)}`
  )
}

// ─── Label retrieval ──────────────────────────────────────────────────────────

/**
 * POST /api/label/{pageSize}
 *
 * pageSize enum: A5 | A6 | A7 | _85X85
 * Body: array of barcode strings.
 * Returns PDF binary (application/pdf).
 */
export const getFoxpostLabel = async (
  barcodes: string[],
  config: FoxpostConfig,
  pageSize: FoxpostLabelPageSize = "A6"
): Promise<Buffer> => {
  const url = `${config.baseUrl.replace(/\/$/, "")}/api/label/${encodeURIComponent(pageSize)}`
  const headers = buildAuthHeaders(config)

  const res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify(barcodes),
    },
    config.timeoutMs
  )

  if (!res.ok) {
    const text = await res.text()
    throw new Error(
      `Foxpost label API error (${res.status} ${res.statusText}): ${text}`
    )
  }

  const ab = await res.arrayBuffer()
  return Buffer.from(ab)
}

// ─── Tracking ─────────────────────────────────────────────────────────────────

/**
 * GET /api/tracking/{barcode}
 *
 * Returns 400 NOT_FOUND_PARCEL for an unknown barcode (not 404).
 * Response schema: Tracking { clFox, parcelType, sendType, traces, ... }
 */
export const trackFoxpostParcel = async (
  barcode: string,
  config: FoxpostConfig
): Promise<unknown> => {
  const url = `${config.baseUrl.replace(/\/$/, "")}/api/tracking/${encodeURIComponent(barcode)}`
  const headers: Record<string, string> = {
    ...buildAuthHeaders(config),
  }
  delete headers["Content-Type"]

  const res = await fetchWithTimeout(url, { method: "GET", headers }, config.timeoutMs)
  const data = await parseJsonResponse(res)

  if (!res.ok) {
    throw new Error(
      `Foxpost tracking error (${res.status} ${res.statusText}): ${JSON.stringify(data)}`
    )
  }

  return data
}

// ─── Order mapping helpers ────────────────────────────────────────────────────

export type OrderLike = {
  id: string
  display_id?: number | string | null
  email?: string | null
  shipping_address?: {
    first_name?: string | null
    last_name?: string | null
    company?: string | null
    phone?: string | null
    postal_code?: string | null
    city?: string | null
    address_1?: string | null
    address_2?: string | null
    country_code?: string | null
  } | null
}

export const resolveOrderReference = (order: OrderLike): string => {
  const displayId = order.display_id
  if (displayId !== undefined && displayId !== null && Number.isFinite(Number(displayId))) {
    return truncate(`#${String(displayId).padStart(6, "0")}`, 30)
  }
  return truncate(order.id, 30)
}

const resolveRecipientName = (order: OrderLike): string => {
  const addr = order.shipping_address
  const company = normalizeOptionalString(addr?.company)
  const person = [
    normalizeOptionalString(addr?.first_name),
    normalizeOptionalString(addr?.last_name),
  ]
    .filter(Boolean)
    .join(" ")
    .trim()
  return truncate(
    company || person || normalizeOptionalString(order.email) || "Customer",
    150
  )
}

export const buildFoxpostApmInput = (
  order: OrderLike,
  apmOperatorId: string,
  size: FoxpostParcelSize
): FoxpostApmParcelInput => {
  const addr = order.shipping_address
  return {
    recipientName: resolveRecipientName(order),
    recipientPhone: normalizeOptionalString(addr?.phone) ?? "",
    recipientEmail: normalizeOptionalString(order.email) ?? "",
    destination: apmOperatorId,
    size,
    cod: 0,
    refCode: resolveOrderReference(order),
  }
}

export const buildFoxpostHomeInput = (
  order: OrderLike,
  size: FoxpostParcelSize
): FoxpostHomeParcelInput | null => {
  const addr = order.shipping_address
  if (!addr) return null

  const zip = normalizeOptionalString(addr.postal_code)
  const city = normalizeOptionalString(addr.city)
  const street = [
    normalizeOptionalString(addr.address_1),
    normalizeOptionalString(addr.address_2),
  ]
    .filter(Boolean)
    .join(" ")
    .trim()

  if (!zip || !city || !street) return null

  return {
    recipientName: resolveRecipientName(order),
    recipientPhone: normalizeOptionalString(addr.phone) ?? "",
    recipientEmail: normalizeOptionalString(order.email) ?? "",
    recipientCountry: truncate(
      normalizeOptionalString(addr.country_code?.toUpperCase()) ?? "HU",
      3
    ),
    recipientZip: zip,
    recipientCity: truncate(city, 25),
    recipientAddress: truncate(street, 150),
    size,
    cod: 0,
    refCode: resolveOrderReference(order),
  }
}

export const buildTrackingUrl = (barcode: string): string =>
  `https://foxpost.hu/csomagkovetes/?code=${encodeURIComponent(barcode)}`
