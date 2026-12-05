# SeekerPulse Iteration Log (`V1 -> V2 -> V3`)

Multi-round product, data-integrity, and visual evolution benchmarked against public Mobbin crypto mobile references and scored across two models (**GPT-6.2-Astra** and **Gemini 4 Neon**) for the **Superteam Earn — Long Tail: Seeker Mobile Apps (CoinGecko API Hackathon)** track.

---

## Visual Benchmark (Mobbin)
Inspected public mobile crypto UI patterns on `https://mobbin.com` prior to V2:
1. **Solflare Wallet Home (`mobbin_1.png`)**: High-contrast dark obsidian surfaces, tabular price & delta alignment, uncluttered card rows without secondary pill spam.
2. **Phantom iOS Charts (`mobbin_2.png`)**: Clean timeframe chart hierarchy, unambiguous token spot vs pair attribution, crisp 24h delta pills.
3. **Trust Wallet Dark Mode (`mobbin_3.png`)**: Compact row geometry separating primary price/delta on the right from clean token symbol/volume sublabels on the left.

---

## Round V1 — Initial Baseline & Cross-Model Critique

### Cross-Model Scores (V1)
| Criterion (20 pts each) | GPT-6.2-Astra (V1) | Gemini 4 Neon (V1) |
| --- | :---: | :---: |
| Usefulness & Trader Workflow | 14 / 20 | 15 / 20 |
| CoinGecko / GeckoTerminal Data Usage | 13 / 20 | 14 / 20 |
| Execution & MWA Integration | 10 / 20 | 11 / 20 |
| Solana & Seeker Ecosystem Fit | 14 / 20 | 15 / 20 |
| Design & Demo Polish | 11 / 20 | 11 / 20 |
| **Total Score** | **62 / 100** | **66 / 100** |

### Key V1 Deficiencies Identified
1. **SOL / WSOL 48h Pool Chart Mismatch**: GeckoTerminal top-pool sorting returned an outlier pair (`MONERO / SOL`, `base=$274.49`) instead of canonical `SOL / USDC`, creating a `~$273-$344` chart curve alongside a `~$55` spot price. Ticker-only joins in `mergePulseItems` also risked mis-joining symbols.
2. **Ambiguous Mint vs Payment Flow**: Scanning an SPL mint address or clicking Quick Pay risked mixing read-only mint safety inspection with native SOL transfer signing (`sendSolWithMemo`).
3. **TokenRow & Risk Noise**: Repetitive `"Unrated"` badges on major coins cluttered the Market Pulse feed, and `"SAFE"` risk messaging needed scoping when FDV was null.
4. **Seeker `SKR` Ecosystem Utility**: Wallet view needed live `SKR` USD valuation paired with Seeker Genesis Token inspection and Android widget telemetry.

---

## Round V2 — Upgrades Implemented (`v2.0.0`)

### Architectural & UX Changes
- **Canonical USD-Pair Pool Selection (`proxy/server.mjs`, `proxy/worker.mjs`, `src/services/proxyClient.ts`, `src/screens/TokenDetailScreen.tsx`)**:
  - Added `selectPreferredPool` preferring canonical `USDC` (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`) and `USDT` (`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB`) counter-quotes by tier and USD reserve.
  - Bound `/api/chart/:poolAddress?token=base|quote` to upstream `&currency=usd&token=${side}` and exposed `poolPairLabel` (e.g., `SOL / USDC · orca`) + `chartTokenSide`.
  - Removed ticker-only joins in `mergePulseItems` (strict mint-address joins only).
- **Read-Only Mint Safety Split (`src/engine/solanaPayParser.ts`, `src/screens/ScannerScreen.tsx`, `src/screens/TokenDetailScreen.tsx`, `src/navigation/RootNavigator.tsx`)**:
  - Added `classifySolanaScanTarget` (`inspect_mint` | `unsupported_spl_pay` | `pay_sol`), blocking `spl-token` URIs and bare token mints from triggering native SOL transfers while rendering explicit read-only guardrails.
  - Added bare mint QR + `Inspect Mint & NDEF` action in `TokenDetailScreen`.
- **Mobbin-Inspired Polish (`src/components/TokenRow.tsx`, `src/screens/MarketPulseScreen.tsx`, `src/screens/WalletScreen.tsx`)**:
  - Replaced repetitive `"Unrated"` labels with concise observed `Vol $...` telemetry in `TokenRow`.
  - Added live pair count and pinned Android Widget symbol telemetry strip on `MarketPulseScreen`.
  - Added live `SKR` USD valuation during Wallet profile refresh.
  - Expanded Vitest suite to 19 passing tests (`typecheck`, `verify:truth`, `lint:check` all green).

### Defects Caught by V2 Visual Inspection
1. **`screenshots/v2/02-token-detail.png`**: Rapid upstream requests triggered HTTP 429 on GeckoTerminal, surfacing raw truncated JSON (`Quote refresh unavailable (Upstream HTTP 429: {"status":{"error_code":429,...`). Requires upstream error sanitization, longer cache TTL, and honest stale-cache fallback on 429.
2. **`screenshots/v2/03-scanner-nfc.png`**: UI capture snapped while `"Fetching live spot quote & DEX liquidity..."` spinner was still active, and `ScannerScreen` treated a fallback token-detail 429 as a noisy quote error even when native SOL price was already loaded from `/api/pulse`.
