# medusa-foxpost

Medusa v2 fulfillment provider for **FOXPOST** (Hungary) — APM (parcel locker) and home delivery.

## Features

- Two fulfillment options: `foxpost-apm` (csomagautomata) and `foxpost-home` (házhozszállítás)
- Parcel creation gated by `FOXPOST_AUTO_CREATE` env var (default: `false` — safe for staging)
- Label retrieval (`POST /api/label/{pageSize}`, returns PDF)
- Parcel tracking (`GET /api/tracking/{barcode}`)
- Parcel cancellation (`DELETE /api/parcel/{barcode}`)
- Public APM list helper (`fetchFoxpostApmList`) from `https://cdn.foxpost.hu/foxplus.json` with 15-min cache
- Configurable flat-rate pricing via env vars

## Installation

```bash
npm install @opencue/medusa-foxpost
# or
yarn add @opencue/medusa-foxpost
# or
pnpm add @opencue/medusa-foxpost
```

## Configuration

Add to your `medusa-config.ts`:

```typescript
import { defineConfig } from "@medusajs/framework/utils"

export default defineConfig({
  // ...
  modules: [
    {
      resolve: "@medusajs/medusa/fulfillment",
      options: {
        providers: [
          {
            resolve: "@opencue/medusa-foxpost",
            id: "foxpost",
          },
        ],
      },
    },
  ],
})
```

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `FOXPOST_USERNAME` | Yes | — | Foxpost WebAPI username |
| `FOXPOST_PASSWORD` | Yes | — | Foxpost WebAPI password |
| `FOXPOST_API_KEY` | Yes | — | Foxpost API key header value |
| `FOXPOST_API_BASE_URL` | No | `https://webapi.foxpost.hu` | Override API base URL (sandbox: `https://sandbox.foxpost.hu`) |
| `FOXPOST_DEFAULT_SIZE` | No | `s` | Default parcel size: `xs\|s\|m\|l\|xl` |
| `FOXPOST_API_TIMEOUT_MS` | No | `15000` | HTTP timeout in milliseconds |
| `FOXPOST_AUTO_CREATE` | No | `false` | Set `true` to actually create parcels — see safety gate below |
| `FOXPOST_PRICE_APM` | No | — | Flat shipping price for APM option (HUF integer, e.g. `1145`) |
| `FOXPOST_PRICE_HOME` | No | — | Flat shipping price for home delivery (HUF integer, e.g. `1990`) |

## Sandbox vs live

Foxpost provides a sandbox environment. Use `FOXPOST_API_BASE_URL=https://sandbox.foxpost.hu` during development.

## autoCreate safety gate

By default (`FOXPOST_AUTO_CREATE=false`) the provider builds and logs the parcel payload but does **not** call the Foxpost API. No parcels are created, no costs are incurred.

Set `FOXPOST_AUTO_CREATE=true` only in production after verifying your credentials and address data with the sandbox.

The same gate controls cancellation: if a parcel was never submitted, the cancel call is also skipped.

## APM list endpoint

To expose the APM picker in your storefront, create a custom API route in your Medusa backend:

```typescript
// src/api/store/shipping-pickup/foxpost-apm/route.ts
import { fetchFoxpostApmList } from "@opencue/medusa-foxpost"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

export async function GET(_req: MedusaRequest, res: MedusaResponse) {
  const points = await fetchFoxpostApmList()
  res.json({ points })
}
```

---

## Magyar / Hungarian

### Telepítés

```bash
npm install @opencue/medusa-foxpost
```

### Beállítás (`medusa-config.ts`)

```typescript
modules: [
  {
    resolve: "@medusajs/medusa/fulfillment",
    options: {
      providers: [
        { resolve: "@opencue/medusa-foxpost", id: "foxpost" },
      ],
    },
  },
],
```

### Környezeti változók

| Változó | Kötelező | Leírás |
|---|---|---|
| `FOXPOST_USERNAME` | Igen | Foxpost WebAPI felhasználónév |
| `FOXPOST_PASSWORD` | Igen | Foxpost WebAPI jelszó |
| `FOXPOST_API_KEY` | Igen | Foxpost API kulcs fejléc értéke |
| `FOXPOST_API_BASE_URL` | Nem | Alap URL felülírása (sandbox: `https://sandbox.foxpost.hu`) |
| `FOXPOST_DEFAULT_SIZE` | Nem | Alapértelmezett csomag méret: `xs\|s\|m\|l\|xl` (alapért.: `s`) |
| `FOXPOST_AUTO_CREATE` | Nem | `true` = ténylegesen feladja a csomagot (alapért.: `false`) |
| `FOXPOST_PRICE_APM` | Nem | Csomagautomata szállítási díj (Ft, pl. `1145`) |
| `FOXPOST_PRICE_HOME` | Nem | Házhozszállítás díja (Ft, pl. `1990`) |

### autoCreate biztonsági kapu

Alapértelmezés szerint (`FOXPOST_AUTO_CREATE=false`) a provider összeállítja és naplózza a csomag adatait, de **nem hívja meg a Foxpost API-t**. Élesítés előtt teszteld a sandbox URL-lel, majd állítsd `true`-ra éles környezetben.

### APM lista

A storefront pickup-szelektor részére hozz létre egy API végpontot:

```typescript
// src/api/store/shipping-pickup/foxpost-apm/route.ts
import { fetchFoxpostApmList } from "@opencue/medusa-foxpost"

export async function GET(_req, res) {
  const points = await fetchFoxpostApmList()
  res.json({ points })
}
```

A lista forrása: `https://cdn.foxpost.hu/foxplus.json` (nyilvános, bejelentkezés nélkül). A plugin 15 percig gyorsítótárazza.
