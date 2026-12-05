# Changelog

All notable releases of **SeekerPulse** (`com.seekerpulse.app`) are documented in this file.

## [v3.0.0] — 2026-12-05
### Added
- Upstream HTTP `429` / `5xx` error sanitization (`sanitizeUpstreamError`, `Retry-After` parsing) across both Node (`proxy/server.mjs`) and Cloudflare Worker (`proxy/worker.mjs`) proxies.
- Request coalescing (`inFlightRequests`) and bounded `600s` stale-cache fallback (`cacheStatus: 'stale_fallback'`) preserving original `fetchedAt` timestamps when upstream rate-limits trigger.
- Live `SKR` Spot price telemetry (`SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3`) on Wallet load before MWA session connection.
- `tests/proxy.test.ts` validating error sanitization, unmatched pool omission, coalescing, and stale-fallback integrity (`22/22` Vitest tests passing).
- Refreshed V3 verified UI captures in `docs/screenshots/` (`0` console/page errors).

### Changed
- Removed unverified `pools[0]` fallback in `normalizeTokenDetail` so charts only render for explicitly matched base/quote pools.
- Enforced case-sensitive Base58 mint comparisons and read-only `inspect_mint` classification for bare Solana addresses.
- Degraded secondary pool lookup errors cleanly without hiding verified `/api/pulse` spot quotes on `ScannerScreen` and `TokenDetailScreen`.
- Replaced missing numeric price fallbacks (`?? 0`) with `'Unavailable'` in `TokenDetailScreen`.

## [v2.0.0] — 2026-12-05
### Added
- Canonical `USDC` / `USDT` pool preference (`selectPreferredPool` / `selectPreferredSolanaPool`) and explicit `&currency=usd&token=base|quote` OHLCV binding.
- `classifySolanaScanTarget` separating read-only SPL mint inspection from executable native SOL MWA payment targets.
- `ITERATION_LOG.md` tracking Mobbin visual benchmarking (`Solflare`, `Phantom`, `Trust Wallet`) and GPT-6.2-Astra × Gemini 4 Neon cross-model reviews.

### Changed
- Removed ticker-only joins in `mergePulseItems`.
- Polished `TokenRow` and `MarketPulseScreen` telemetry spacing based on Mobbin dark-mode crypto references.

## [v1.0.0] — 2026-12-05
### Added
- Native Android Expo (`solana-mobile` `expo-web3js-wallet`) application scaffold (`com.seekerpulse.app`).
- Zero-key CoinGecko + GeckoTerminal proxy (`proxy/server.mjs` & `proxy/worker.mjs`), `Data by CoinGecko API` attribution across all views, and `scripts/verify_truth.mjs`.
- 5 core screens (`MarketPulseScreen`, `TokenDetailScreen`, `ScannerScreen`, `AlertsScreen`, `WalletScreen`), MWA Devnet/Mainnet integration, SGT Token-2022 + `SKR` detection, NFC NDEF URI inspector, and custom Kotlin `SeekerPulseWidgetProvider` Android AppWidget Expo plugin.
- GitHub Actions Android APK workflow (`.github/workflows/android-apk.yml`) and Solana dApp Store `publishing/config.yaml`.
