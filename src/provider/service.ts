/**
 * FoxpostFulfillmentService — Medusa v2 fulfillment provider for Foxpost.
 *
 * Register in medusa-config.ts:
 *   {
 *     resolve: "@opencue/medusa-foxpost",
 *     id: "foxpost",
 *   }
 *
 * Env vars:
 *   FOXPOST_USERNAME        — Foxpost WebAPI username
 *   FOXPOST_PASSWORD        — Foxpost WebAPI password
 *   FOXPOST_API_KEY         — Foxpost API key header value
 *   FOXPOST_API_BASE_URL    — Override base URL (default: https://webapi.foxpost.hu)
 *   FOXPOST_DEFAULT_SIZE    — Default parcel size: xs|s|m|l|xl (default: s)
 *   FOXPOST_API_TIMEOUT_MS  — HTTP timeout in ms (default: 15000)
 *   FOXPOST_AUTO_CREATE     — Set "true" to actually create parcels (default: false)
 *   FOXPOST_PRICE_APM       — Flat shipping price for APM (HUF integer)
 *   FOXPOST_PRICE_HOME      — Flat shipping price for home delivery (HUF integer)
 */

import { AbstractFulfillmentProviderService } from "@medusajs/framework/utils"
import type {
  CalculatedShippingOptionPrice,
  CalculateShippingOptionPriceContext,
  CreateFulfillmentResult,
  FulfillmentDTO,
  FulfillmentOption,
  Logger,
  ValidateFulfillmentDataContext,
} from "@medusajs/types"

import {
  buildFoxpostApmInput,
  buildFoxpostHomeInput,
  buildTrackingUrl,
  cancelFoxpostParcel,
  createFoxpostParcel,
  resolveFoxpostConfig,
  type FoxpostParcelSize,
  type OrderLike,
} from "../client/foxpost.js"

type InjectedDependencies = {
  logger?: Logger
}

type FoxpostProviderOptions = Record<string, unknown>
type FoxpostFulfillmentData = Record<string, unknown>

/** Fulfillment option ids exposed to the storefront */
const OPTION_APM = "foxpost-apm"
const OPTION_HOME = "foxpost-home"

class FoxpostFulfillmentService extends AbstractFulfillmentProviderService {
  static identifier = "foxpost"

  protected logger_?: Logger
  protected options_: FoxpostProviderOptions

  constructor(
    { logger }: InjectedDependencies = {},
    options: FoxpostProviderOptions = {}
  ) {
    super()
    this.logger_ = logger
    this.options_ = options
  }

  // ─── Option catalogue ────────────────────────────────────────────────────────

  async getFulfillmentOptions(): Promise<FulfillmentOption[]> {
    return [
      { id: OPTION_APM, name: "FOXPOST csomagautomata" },
      { id: OPTION_HOME, name: "Foxpost házhozszállítás" },
    ]
  }

  // ─── Option validation ───────────────────────────────────────────────────────

  async validateOption(_data: FoxpostFulfillmentData): Promise<boolean> {
    return true
  }

  /**
   * validateFulfillmentData
   *
   * Storefront contract:
   *   foxpost-apm:  `data.apm_id` (string) – operator_id from foxplus.json (e.g. "hu693")
   *                 Also accepts `apm_name` / `apm_address` for display.
   *   foxpost-home: no extra fields required beyond the order shipping address.
   */
  async validateFulfillmentData(
    optionData: FoxpostFulfillmentData,
    data: FoxpostFulfillmentData,
    _context: ValidateFulfillmentDataContext
  ): Promise<FoxpostFulfillmentData> {
    const optionId =
      typeof optionData.id === "string" ? optionData.id : undefined

    if (optionId === OPTION_APM) {
      const apmId =
        typeof data.apm_id === "string" ? data.apm_id.trim() : ""
      if (!apmId) {
        throw new Error(
          "Foxpost APM: missing apm_id (operator_id from foxplus.json, e.g. 'hu693')"
        )
      }

      return {
        apm_id: apmId,
        ...(typeof data.apm_name === "string" && data.apm_name.trim()
          ? { apm_name: data.apm_name.trim() }
          : {}),
        ...(typeof data.apm_address === "string" && data.apm_address.trim()
          ? { apm_address: data.apm_address.trim() }
          : {}),
      }
    }

    // foxpost-home – pass through
    return data
  }

  // ─── Pricing ─────────────────────────────────────────────────────────────────

  async canCalculate(
    option: { data?: Record<string, unknown> | null }
  ): Promise<boolean> {
    const rawId = option?.data?.id
    const optionId = typeof rawId === "string" ? rawId : undefined
    const { config } = resolveFoxpostConfig()
    if (!config) return false
    if (optionId === OPTION_APM) return config.priceApm !== null
    if (optionId === OPTION_HOME) return config.priceHome !== null
    return false
  }

  async calculatePrice(
    optionData: FoxpostFulfillmentData,
    data: FoxpostFulfillmentData,
    _context: CalculateShippingOptionPriceContext
  ): Promise<CalculatedShippingOptionPrice> {
    const safeOptionData = (optionData ?? {}) as Record<string, unknown>
    const safeData = (data ?? {}) as Record<string, unknown>

    const optionId =
      (typeof safeOptionData.id === "string" ? safeOptionData.id : undefined) ??
      (typeof safeData.option_id === "string" ? safeData.option_id : undefined)

    const { config } = resolveFoxpostConfig()

    let amount: number | null = null
    if (optionId === OPTION_APM) {
      amount = config?.priceApm ?? null
    } else if (optionId === OPTION_HOME) {
      amount = config?.priceHome ?? null
    }

    return {
      calculated_amount: amount ?? 0,
      is_calculated_price_tax_inclusive: false,
    }
  }

  // ─── Fulfillment lifecycle ───────────────────────────────────────────────────

  /**
   * createFulfillment
   *
   * When FOXPOST_AUTO_CREATE=true (default: false) calls POST /api/parcel?isWeb=true
   * and returns the barcode + tracking URL. Otherwise returns the structured data
   * payload without calling the API so nothing ships accidentally.
   *
   * Return shape:
   *   { data: { clFoxId?, barcode?, ... }, labels: [{ tracking_number, tracking_url, label_url }] }
   */
  async createFulfillment(
    data: FoxpostFulfillmentData,
    _items: Record<string, unknown>[],
    order: Record<string, unknown> | undefined,
    fulfillment: FulfillmentDTO
  ): Promise<CreateFulfillmentResult> {
    const { config, missing } = resolveFoxpostConfig()

    if (!config) {
      this.logger_?.warn(
        `Foxpost: missing env vars (${missing.join(", ")}) – skipping parcel creation`
      )
      return { data: { error: "missing_config", missing }, labels: [] }
    }

    const isApm = typeof data.apm_id === "string" && data.apm_id.trim().length > 0
    const size: FoxpostParcelSize = config.defaultSize

    if (!config.autoCreate) {
      const payload = this.buildParcelPayload(data, order as OrderLike | undefined, size, isApm)
      this.logger_?.info(
        `Foxpost: FOXPOST_AUTO_CREATE=false – parcel payload built but not submitted`
      )
      return {
        data: {
          foxpost_dry_run: true,
          option: isApm ? OPTION_APM : OPTION_HOME,
          payload,
        },
        labels: [],
      }
    }

    // Live call
    try {
      const parcelInput = this.buildParcelPayload(data, order as OrderLike | undefined, size, isApm)
      if (!parcelInput) {
        throw new Error(
          "Foxpost: could not build parcel payload (missing shipping address?)"
        )
      }

      const result = await createFoxpostParcel(parcelInput, config)
      const barcode = result.barcode

      const labels = barcode
        ? [
            {
              tracking_number: barcode,
              tracking_url: buildTrackingUrl(barcode),
              label_url: "",
            },
          ]
        : []

      this.logger_?.info(
        `Foxpost: parcel created – clFoxId=${barcode ?? "?"}, fulfillment=${fulfillment.id}`
      )

      return {
        data: {
          ...(typeof result.raw === "object" && result.raw !== null
            ? (result.raw as Record<string, unknown>)
            : {}),
          clFoxId: barcode,
          barcode,
          option: isApm ? OPTION_APM : OPTION_HOME,
        },
        labels,
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger_?.error(`Foxpost: parcel creation failed – ${message}`)
      throw err
    }
  }

  /**
   * cancelFulfillment
   *
   * DELETE /api/parcel/{barcode}?isWeb=true
   * Gated behind FOXPOST_AUTO_CREATE: if false, logs and no-ops.
   */
  async cancelFulfillment(
    fData: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const barcode =
      typeof fData?.clFoxId === "string"
        ? fData.clFoxId
        : typeof fData?.barcode === "string"
        ? fData.barcode
        : null

    if (!barcode) {
      this.logger_?.warn(
        "Foxpost: cancel requested but no barcode in fulfillment data – nothing to cancel."
      )
      return {}
    }

    const { config } = resolveFoxpostConfig()

    if (!config || !config.autoCreate) {
      this.logger_?.warn(
        `Foxpost: cancel requested for barcode ${barcode} but FOXPOST_AUTO_CREATE=false – skipping.`
      )
      return {}
    }

    try {
      await cancelFoxpostParcel(barcode, config)
      this.logger_?.info(`Foxpost: parcel cancelled – barcode=${barcode}`)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.logger_?.error(
        `Foxpost: cancel failed – barcode=${barcode}, error=${message}. ` +
          "Contact Foxpost support or cancel manually via the merchant portal."
      )
    }

    return {}
  }

  async createReturnFulfillment(): Promise<CreateFulfillmentResult> {
    return { data: {}, labels: [] }
  }

  // ─── Private helpers ─────────────────────────────────────────────────────────

  private buildParcelPayload(
    data: FoxpostFulfillmentData,
    order: OrderLike | undefined,
    size: FoxpostParcelSize,
    isApm: boolean
  ) {
    if (!order) return null

    if (isApm) {
      const apmId = (data.apm_id as string).trim()
      return buildFoxpostApmInput(order, apmId, size)
    }

    return buildFoxpostHomeInput(order, size)
  }
}

export default FoxpostFulfillmentService
