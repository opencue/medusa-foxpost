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

The `@opencue/medusa-foxpost` package is not published to the public npm registry. Build it from this repository and install the generated tarball.
Use Node.js 22 for the build.

```bash
# Outside your Medusa project
git clone https://github.com/opencue/medusa-foxpost.git
cd medusa-foxpost
npm ci
npm run build
npm pack --ignore-scripts

# In your Medusa backend; copy the tarball to vendor/ first
npm install ./vendor/opencue-medusa-foxpost-0.1.0.tgz
```

If the version changes, use the filename printed by `npm pack`. Make the tarball available under `vendor/` before your CI installs dependencies, or publish the package to your own registry instead.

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
| `FOXPOST_API_BASE_URL` | No | `https://webapi.foxpost.hu` | Host only; the client adds `/api` (sandbox: `https://webapi-test.foxpost.hu`) |
| `FOXPOST_DEFAULT_SIZE` | No | `s` | Default parcel size: `xs\|s\|m\|l\|xl` |
| `FOXPOST_API_TIMEOUT_MS` | No | `15000` | HTTP timeout in milliseconds |
| `FOXPOST_AUTO_CREATE` | No | `false` | Set `true` to actually create parcels — see safety gate below |
| `FOXPOST_PRICE_APM` | No | — | Flat shipping price for APM option (HUF integer, e.g. `1145`) |
| `FOXPOST_PRICE_HOME` | No | — | Flat shipping price for home delivery (HUF integer, e.g. `1990`) |

## Sandbox vs live

Use `FOXPOST_API_BASE_URL=https://webapi-test.foxpost.hu` and separate sandbox credentials from [FOXPOST](https://foxpost.hu/uzleti-partnereknek/integracios-segedlet/webapi-integracio). Do not append `/api` to the host.

## autoCreate safety gate

Keep `FOXPOST_AUTO_CREATE=false` for the first local check: the provider does not submit parcels or cancel them. Enable it in staging only after configuring the sandbox host and credentials if you want to test actual parcel requests there.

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

Kövesse a [forrásból telepítés lépéseit](#installation), majd a létrehozott `.tgz` fájlt telepítse a Medusa backendbe.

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
| `FOXPOST_API_BASE_URL` | Nem | Tesztkörnyezet: `https://webapi-test.foxpost.hu` (`/api` nélkül) |
| `FOXPOST_DEFAULT_SIZE` | Nem | Alapértelmezett csomag méret: `xs\|s\|m\|l\|xl` (alapért.: `s`) |
| `FOXPOST_AUTO_CREATE` | Nem | `true` = ténylegesen feladja a csomagot (alapért.: `false`) |
| `FOXPOST_PRICE_APM` | Nem | Csomagautomata szállítási díj (Ft, pl. `1145`) |
| `FOXPOST_PRICE_HOME` | Nem | Házhozszállítás díja (Ft, pl. `1990`) |

### autoCreate biztonsági kapu

Alapértelmezés szerint (`FOXPOST_AUTO_CREATE=false`) a szolgáltató nem ad fel és nem töröl csomagot. Tesztfeladás előtt állítsa be a tesztkörnyezet címét és a hozzá tartozó külön hitelesítő adatokat.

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

## Star History

<a href="https://www.star-history.com/?repos=opencue%2Fmedusa-foxpost&amp;type=date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=opencue/medusa-foxpost&amp;type=Date&amp;theme=dark">
    <img alt="GitHub Star History for opencue/medusa-foxpost" src="https://api.star-history.com/svg?repos=opencue/medusa-foxpost&amp;type=Date">
  </picture>
</a>
