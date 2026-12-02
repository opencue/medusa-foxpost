/**
 * Unit tests for FoxpostFulfillmentService.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import FoxpostFulfillmentService from "../src/provider/service.js"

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

function setEnv(vars: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}

function withConfig(overrides: Record<string, string> = {}) {
  setEnv({
    FOXPOST_USERNAME: "user",
    FOXPOST_PASSWORD: "pass",
    FOXPOST_API_KEY: "key",
    FOXPOST_PRICE_APM: "1145",
    FOXPOST_PRICE_HOME: "1990",
    ...overrides,
  })
}

function clearConfig() {
  setEnv({
    FOXPOST_USERNAME: undefined,
    FOXPOST_PASSWORD: undefined,
    FOXPOST_API_KEY: undefined,
    FOXPOST_PRICE_APM: undefined,
    FOXPOST_PRICE_HOME: undefined,
    FOXPOST_AUTO_CREATE: undefined,
  })
}

describe("FoxpostFulfillmentService.getFulfillmentOptions", () => {
  it("returns APM and home delivery options", async () => {
    const svc = new FoxpostFulfillmentService()
    const opts = await svc.getFulfillmentOptions()
    expect(opts.map((o) => o.id)).toEqual(["foxpost-apm", "foxpost-home"])
  })
})

describe("FoxpostFulfillmentService.validateFulfillmentData", () => {
  it("throws for APM without apm_id", async () => {
    const svc = new FoxpostFulfillmentService()
    await expect(
      svc.validateFulfillmentData({ id: "foxpost-apm" }, {}, {} as never)
    ).rejects.toThrow("missing apm_id")
  })

  it("accepts APM with apm_id", async () => {
    const svc = new FoxpostFulfillmentService()
    const result = await svc.validateFulfillmentData(
      { id: "foxpost-apm" },
      { apm_id: "hu693", apm_name: "Budapest APM", apm_address: "Vörösmarty tér 1." },
      {} as never
    )
    expect(result.apm_id).toBe("hu693")
    expect(result.apm_name).toBe("Budapest APM")
  })

  it("passes through for home delivery", async () => {
    const svc = new FoxpostFulfillmentService()
    const data = { some: "field" }
    const result = await svc.validateFulfillmentData({ id: "foxpost-home" }, data, {} as never)
    expect(result).toEqual(data)
  })
})

describe("FoxpostFulfillmentService.canCalculate", () => {
  beforeEach(() => withConfig())
  afterEach(() => clearConfig())

  it("returns true for APM when priceApm is set", async () => {
    const svc = new FoxpostFulfillmentService()
    expect(await svc.canCalculate({ data: { id: "foxpost-apm" } })).toBe(true)
  })

  it("returns true for home when priceHome is set", async () => {
    const svc = new FoxpostFulfillmentService()
    expect(await svc.canCalculate({ data: { id: "foxpost-home" } })).toBe(true)
  })

  it("returns false when no config", async () => {
    clearConfig()
    const svc = new FoxpostFulfillmentService()
    expect(await svc.canCalculate({ data: { id: "foxpost-apm" } })).toBe(false)
  })
})

describe("FoxpostFulfillmentService.calculatePrice", () => {
  beforeEach(() => withConfig())
  afterEach(() => clearConfig())

  it("returns priceApm for foxpost-apm", async () => {
    const svc = new FoxpostFulfillmentService()
    const result = await svc.calculatePrice({ id: "foxpost-apm" }, {}, {} as never)
    expect(result.calculated_amount).toBe(1145)
  })

  it("returns priceHome for foxpost-home", async () => {
    const svc = new FoxpostFulfillmentService()
    const result = await svc.calculatePrice({ id: "foxpost-home" }, {}, {} as never)
    expect(result.calculated_amount).toBe(1990)
  })

  it("returns 0 when no price configured", async () => {
    setEnv({ FOXPOST_PRICE_APM: undefined, FOXPOST_PRICE_HOME: undefined })
    const svc = new FoxpostFulfillmentService()
    const result = await svc.calculatePrice({ id: "foxpost-apm" }, {}, {} as never)
    expect(result.calculated_amount).toBe(0)
  })
})

describe("FoxpostFulfillmentService.createFulfillment – dry-run (autoCreate=false)", () => {
  beforeEach(() => withConfig({ FOXPOST_AUTO_CREATE: "false" }))
  afterEach(() => { clearConfig(); vi.restoreAllMocks() })

  it("returns dry-run data without calling fetch for APM", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
    const svc = new FoxpostFulfillmentService()
    const result = await svc.createFulfillment(
      { apm_id: "hu693" },
      [],
      {
        id: "ord_01",
        display_id: 1,
        email: "test@example.com",
        shipping_address: { first_name: "Test", last_name: "User", phone: "+361" },
      },
      { id: "ful_01" } as never
    )
    expect(spy).not.toHaveBeenCalled()
    expect(result.data?.foxpost_dry_run).toBe(true)
    expect(result.data?.option).toBe("foxpost-apm")
    expect(result.labels).toHaveLength(0)
  })

  it("returns dry-run data for home delivery", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
    const svc = new FoxpostFulfillmentService()
    const result = await svc.createFulfillment(
      {},
      [],
      {
        id: "ord_02",
        display_id: 2,
        email: "home@example.com",
        shipping_address: {
          first_name: "Home",
          last_name: "User",
          postal_code: "1051",
          city: "Budapest",
          address_1: "Fő utca 1.",
          country_code: "hu",
          phone: "+361",
        },
      },
      { id: "ful_02" } as never
    )
    expect(spy).not.toHaveBeenCalled()
    expect(result.data?.foxpost_dry_run).toBe(true)
    expect(result.data?.option).toBe("foxpost-home")
  })
})

describe("FoxpostFulfillmentService.createFulfillment – live (autoCreate=true)", () => {
  beforeEach(() => withConfig({ FOXPOST_AUTO_CREATE: "true" }))
  afterEach(() => { clearConfig(); vi.restoreAllMocks() })

  it("calls Foxpost API and returns barcode + tracking label", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, { valid: true, parcels: [{ clFoxId: "FP999999" }] }) as unknown as Response
    )
    const svc = new FoxpostFulfillmentService()
    const result = await svc.createFulfillment(
      { apm_id: "hu693" },
      [],
      {
        id: "ord_01",
        display_id: 1,
        email: "test@example.com",
        shipping_address: { first_name: "Test", last_name: "User", phone: "+361" },
      },
      { id: "ful_01" } as never
    )
    expect(result.data?.clFoxId).toBe("FP999999")
    expect(result.labels).toHaveLength(1)
    expect(result.labels?.[0]?.tracking_number).toBe("FP999999")
    expect(result.labels?.[0]?.tracking_url).toContain("FP999999")
  })
})

describe("FoxpostFulfillmentService.cancelFulfillment", () => {
  afterEach(() => { clearConfig(); vi.restoreAllMocks() })

  it("no-ops when FOXPOST_AUTO_CREATE=false", async () => {
    withConfig({ FOXPOST_AUTO_CREATE: "false" })
    const spy = vi.spyOn(globalThis, "fetch")
    const svc = new FoxpostFulfillmentService()
    const result = await svc.cancelFulfillment({ barcode: "FP123" })
    expect(spy).not.toHaveBeenCalled()
    expect(result).toEqual({})
  })

  it("no-ops when no barcode in data", async () => {
    withConfig({ FOXPOST_AUTO_CREATE: "true" })
    const spy = vi.spyOn(globalThis, "fetch")
    const svc = new FoxpostFulfillmentService()
    await svc.cancelFulfillment({})
    expect(spy).not.toHaveBeenCalled()
  })

  it("calls DELETE when autoCreate=true and barcode present", async () => {
    withConfig({ FOXPOST_AUTO_CREATE: "true" })
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonRes(200, {}) as unknown as Response
    )
    const svc = new FoxpostFulfillmentService()
    await svc.cancelFulfillment({ clFoxId: "FP999" })
    expect(spy).toHaveBeenCalledOnce()
    const [url] = spy.mock.calls[0] as [string]
    expect(url).toContain("/api/parcel/FP999")
  })
})

describe("FoxpostFulfillmentService.createReturnFulfillment", () => {
  it("returns empty data and labels", async () => {
    const svc = new FoxpostFulfillmentService()
    const result = await svc.createReturnFulfillment()
    expect(result).toEqual({ data: {}, labels: [] })
  })
})
