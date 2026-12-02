/**
 * Unit tests for Foxpost HTTP client.
 * fetch is mocked globally; no real HTTP calls are made.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  createFoxpostParcel,
  cancelFoxpostParcel,
  getFoxpostLabel,
  trackFoxpostParcel,
  resolveFoxpostConfig,
  buildFoxpostApmInput,
  buildFoxpostHomeInput,
  buildTrackingUrl,
  resolveOrderReference,
  type FoxpostConfig,
  type OrderLike,
} from "../src/client/foxpost.js"

// ─── Fetch mock helpers ──────────────────────────────────────────────────────

type MockResponse = {
  ok: boolean
  status: number
  statusText: string
  text: () => Promise<string>
  arrayBuffer: () => Promise<ArrayBuffer>
}

const jsonRes = (status: number, body: unknown): MockResponse => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status < 400 ? "OK" : "Error",
  text: async () => JSON.stringify(body),
  arrayBuffer: async () => new ArrayBuffer(0),
})

const binaryRes = (data: Uint8Array): MockResponse => ({
  ok: true,
  status: 200,
  statusText: "OK",
  text: async () => "",
  arrayBuffer: async () => data.buffer as ArrayBuffer,
})

// ─── Config fixture ───────────────────────────────────────────────────────────

const cfg: FoxpostConfig = {
  baseUrl: "https://webapi.foxpost.hu",
  username: "test-user",
  password: "test-pass",
  apiKey: "test-key",
  defaultSize: "s",
  timeoutMs: 5000,
  autoCreate: true,
  priceApm: 1145,
  priceHome: 1990,
}

// ─── resolveFoxpostConfig ─────────────────────────────────────────────────────

describe("resolveFoxpostConfig", () => {
  beforeEach(() => {
    delete process.env.FOXPOST_USERNAME
    delete process.env.FOXPOST_PASSWORD
    delete process.env.FOXPOST_API_KEY
  })

  it("returns missing list when env vars absent", () => {
    const { config, missing } = resolveFoxpostConfig()
    expect(config).toBeUndefined()
    expect(missing).toContain("FOXPOST_USERNAME")
    expect(missing).toContain("FOXPOST_PASSWORD")
    expect(missing).toContain("FOXPOST_API_KEY")
  })

  it("returns config when all required env vars present", () => {
    process.env.FOXPOST_USERNAME = "user"
    process.env.FOXPOST_PASSWORD = "pass"
    process.env.FOXPOST_API_KEY = "key"
    const { config, missing } = resolveFoxpostConfig()
    expect(missing).toHaveLength(0)
    expect(config?.username).toBe("user")
    expect(config?.autoCreate).toBe(false)
  })

  it("parses FOXPOST_AUTO_CREATE=true", () => {
    process.env.FOXPOST_USERNAME = "u"
    process.env.FOXPOST_PASSWORD = "p"
    process.env.FOXPOST_API_KEY = "k"
    process.env.FOXPOST_AUTO_CREATE = "true"
    const { config } = resolveFoxpostConfig()
    expect(config?.autoCreate).toBe(true)
    delete process.env.FOXPOST_AUTO_CREATE
  })
})

// ─── createFoxpostParcel ──────────────────────────────────────────────────────

describe("createFoxpostParcel", () => {
  afterEach(() => vi.restoreAllMocks())

  it("sends POST with array body and extracts clFoxId", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, { valid: true, parcels: [{ clFoxId: "FP123456", barcode: "FP123456" }] }) as unknown as Response
    )

    const result = await createFoxpostParcel(
      {
        recipientName: "Test User",
        recipientPhone: "+36201234567",
        recipientEmail: "test@example.com",
        destination: "hu693",
        size: "s",
        cod: 0,
        refCode: "#000001",
      },
      cfg
    )

    expect(spy).toHaveBeenCalledOnce()
    const [url, init] = spy.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/api/parcel?isWeb=true")
    expect(init.method).toBe("POST")
    const body = JSON.parse(init.body as string)
    expect(Array.isArray(body)).toBe(true)
    expect(body[0].destination).toBe("hu693")

    expect(result.barcode).toBe("FP123456")
  })

  it("throws when valid===false", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, {
        valid: false,
        parcels: [{ errors: [{ field: "size", message: "invalid" }] }],
      }) as unknown as Response
    )
    await expect(
      createFoxpostParcel(
        { recipientName: "X", recipientPhone: "1", recipientEmail: "x@x.com", destination: "hu1", size: "s", cod: 0, refCode: "R1" },
        cfg
      )
    ).rejects.toThrow("parcel validation failed")
  })

  it("throws on non-2xx HTTP status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(401, { error: "Unauthorized" }) as unknown as Response
    )
    await expect(
      createFoxpostParcel(
        { recipientName: "X", recipientPhone: "1", recipientEmail: "x@x.com", destination: "hu1", size: "s", cod: 0, refCode: "R1" },
        cfg
      )
    ).rejects.toThrow("Foxpost API error (401")
  })
})

// ─── cancelFoxpostParcel ──────────────────────────────────────────────────────

describe("cancelFoxpostParcel", () => {
  afterEach(() => vi.restoreAllMocks())

  it("sends DELETE to /api/parcel/{barcode}", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, {}) as unknown as Response
    )
    await cancelFoxpostParcel("FP999", cfg)
    const [url, init] = spy.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/api/parcel/FP999")
    expect(init.method).toBe("DELETE")
  })

  it("accepts 204 as success", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 204,
      statusText: "No Content",
      text: async () => "",
    } as unknown as Response)
    await expect(cancelFoxpostParcel("FP1", cfg)).resolves.toBeUndefined()
  })

  it("throws on 400 error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(400, { error: "NOT_FOUND" }) as unknown as Response
    )
    await expect(cancelFoxpostParcel("FP_UNKNOWN", cfg)).rejects.toThrow("Foxpost cancel error (400")
  })
})

// ─── getFoxpostLabel ──────────────────────────────────────────────────────────

describe("getFoxpostLabel", () => {
  afterEach(() => vi.restoreAllMocks())

  it("sends POST with barcode array and returns Buffer", async () => {
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]) // %PDF
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      binaryRes(pdfBytes) as unknown as Response
    )
    const buf = await getFoxpostLabel(["FP123"], cfg, "A6")
    expect(Buffer.isBuffer(buf)).toBe(true)
    expect(buf.slice(0, 4).toString()).toBe("%PDF")
  })
})

// ─── trackFoxpostParcel ───────────────────────────────────────────────────────

describe("trackFoxpostParcel", () => {
  afterEach(() => vi.restoreAllMocks())

  it("calls GET /api/tracking/{barcode}", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, { clFox: "FP123", traces: [] }) as unknown as Response
    )
    const result = await trackFoxpostParcel("FP123", cfg)
    const [url] = spy.mock.calls[0] as [string]
    expect(url).toContain("/api/tracking/FP123")
    expect((result as Record<string, unknown>).clFox).toBe("FP123")
  })

  it("throws on non-2xx", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(400, { errorCode: "NOT_FOUND_PARCEL" }) as unknown as Response
    )
    await expect(trackFoxpostParcel("UNKNOWN", cfg)).rejects.toThrow("Foxpost tracking error (400")
  })
})

// ─── Order mapping helpers ────────────────────────────────────────────────────

describe("buildFoxpostApmInput", () => {
  const order: OrderLike = {
    id: "ord_01",
    display_id: 42,
    email: "buyer@example.com",
    shipping_address: {
      first_name: "Anna",
      last_name: "Kovács",
      phone: "+36301234567",
    },
  }

  it("sets destination to operator_id", () => {
    const input = buildFoxpostApmInput(order, "hu693", "m")
    expect(input.destination).toBe("hu693")
    expect(input.size).toBe("m")
    expect(input.recipientName).toBe("Anna Kovács")
    expect(input.refCode).toContain("42")
  })
})

describe("buildFoxpostHomeInput", () => {
  it("returns null when shipping address is missing", () => {
    const order: OrderLike = { id: "ord_01" }
    expect(buildFoxpostHomeInput(order, "s")).toBeNull()
  })

  it("builds full home delivery input", () => {
    const order: OrderLike = {
      id: "ord_02",
      display_id: 10,
      email: "test@example.com",
      shipping_address: {
        first_name: "Béla",
        last_name: "Tóth",
        postal_code: "1051",
        city: "Budapest",
        address_1: "Vörösmarty tér 7-8.",
        country_code: "hu",
        phone: "+36201111111",
      },
    }
    const input = buildFoxpostHomeInput(order, "l")
    expect(input).not.toBeNull()
    expect(input?.recipientCity).toBe("Budapest")
    expect(input?.recipientZip).toBe("1051")
    expect(input?.recipientCountry).toBe("HU")
    expect(input?.size).toBe("l")
  })
})

describe("buildTrackingUrl", () => {
  it("constructs foxpost tracking URL", () => {
    expect(buildTrackingUrl("FP123456")).toBe(
      "https://foxpost.hu/csomagkovetes/?code=FP123456"
    )
  })
})

describe("resolveOrderReference", () => {
  it("formats numeric display_id", () => {
    expect(resolveOrderReference({ id: "ord_01", display_id: 1 })).toBe("#000001")
  })

  it("falls back to id when no display_id", () => {
    expect(resolveOrderReference({ id: "ord_abc123" })).toBe("ord_abc123")
  })
})
