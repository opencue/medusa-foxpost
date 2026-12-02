# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2024-12-02

### Added
- Initial release
- `FoxpostFulfillmentService` implementing `AbstractFulfillmentProviderService`
- APM (parcel locker) fulfillment option (`foxpost-apm`)
- Home delivery fulfillment option (`foxpost-home`)
- Parcel creation gated by `FOXPOST_AUTO_CREATE` env var (default: `false`)
- Label retrieval (`POST /api/label/{pageSize}`)
- Parcel tracking (`GET /api/tracking/{barcode}`)
- Parcel cancellation (`DELETE /api/parcel/{barcode}`)
- Public APM list helper (`fetchFoxpostApmList`) from `https://cdn.foxpost.hu/foxplus.json`
- 15-minute in-memory APM list cache
- Configurable flat-rate pricing via `FOXPOST_PRICE_APM` / `FOXPOST_PRICE_HOME`
