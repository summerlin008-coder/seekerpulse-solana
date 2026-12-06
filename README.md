# SeekerPulse

**Data by CoinGecko API**

SeekerPulse (`com.seekerpulse.app`) is a native Android Solana Mobile app that puts a live USD quote and liquidity safety check between scanning a Solana Pay QR or NFC tag and signing with Mobile Wallet Adapter. Pinned home-screen widget snapshots and local push price alerts follow the same live market feed outside the payment flow.

**Hackathon Track:** [Long Tail: A CoinGecko API Hackathon on Solana — Seeker Mobile Apps](https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data)

**Template Base:** Official Solana Mobile CLI template (`expo-web3js-wallet`, Expo SDK 58, React Native 0.88, `@wallet-ui/react-native-web3js`, `@solana/web3.js`)

## APK Download

- **Release APK (`v3.0.1`):** [seekerpulse-v3.0.1-debug.apk](https://github.com/summerlin008-coder/seekerpulse-solana/releases/download/v3.0.1/seekerpulse-v3.0.1-debug.apk) (`339.7 MB` debug APK built by [Android APK CI](https://github.com/summerlin008-coder/seekerpulse-solana/actions/runs/47601109966))
- **GitHub Releases:** Once tagged, open [GitHub Releases](../../releases) and download `app-debug.apk` or `app-release.apk` from **Assets**.
- **GitHub Actions CI:** Every push to `main` and manual dispatch runs `.github/workflows/android-apk.yml` and uploads `app-debug.apk` as a downloadable build artifact under [GitHub Actions](../../actions).

## Demo Video

- **Walkthrough (`<= 3 min`):** Narrated V3 demo ([youtu.be/5wII9Tfjd5I](https://youtu.be/5wII9Tfjd5I))
- **Iteration History & Evolution:** See [ITERATION_LOG.md](ITERATION_LOG.md) and [CHANGELOG.md](CHANGELOG.md) (`V1 62/100 -> V2 78/100 -> V3 92/100` cross-model review; `22/22` Vitest tests passing)

## Screenshots

![SeekerPulse dApp Store Banner](assets/generated/dapp-store-banner.png)

> Note: The banner above (`assets/generated/dapp-store-banner.png`), app icon (`assets/generated/app-icon-1024.png`), and widget background (`assets/generated/widget-preview-bg.png`) are generated brand assets. Captured device screenshots belong in the slots below:

| Capture | View | Preview |
| --- | --- | --- |
| `docs/screenshots/01-market-pulse.png` | Pulse market intelligence feed with `Data by CoinGecko API` attribution | ![Market Pulse](docs/screenshots/01-market-pulse.png) |
| `docs/screenshots/02-token-detail.png` | 48h OHLCV pool chart, liquidity/FDV risk meter & USD converter | ![Token Detail](docs/screenshots/02-token-detail.png) |
| `docs/screenshots/03-scanner-nfc.png` | Camera QR / NFC Scan & Tap with live Token Quote & Liquidity Check before MWA signing | ![Scan & Tap](docs/screenshots/03-scanner-nfc.png) |
| `docs/screenshots/04-alerts-widget.png` | Native local price alerts & Android Home-Screen Widget preview | ![Alerts & Widget](docs/screenshots/04-alerts-widget.png) |
| `docs/screenshots/05-seeker-wallet.png` | Mobile Wallet Adapter, Seeker Genesis / `SKR` inspector & cluster/proxy settings | ![Wallet & Seeker](docs/screenshots/05-seeker-wallet.png) |

## How CoinGecko API is used

SeekerPulse enforces a **zero-key mobile security boundary**: **no CoinGecko API key is ever bundled in the Android APK** or placed in `EXPO_PUBLIC_*` environment variables. All CoinGecko and GeckoTerminal requests route through `proxy/server.mjs` (or the Cloudflare Worker alternative `proxy/worker.mjs`):

| Proxy Endpoint | Purpose in SeekerPulse |
| --- | --- |
| `/api/pulse` | Fetches live Solana ecosystem token & pool snapshots for the **Pulse** screen and widget pins |
| `/api/token/:mint` | Resolves mint-level USD quote, 24h change, liquidity, and FDV for pre-sign safety checks |
| `/api/chart/:poolAddress` | Fetches pool OHLCV / chart series for selected token pools |

Before MWA signing on a scanned `solana:` Pay URI or SPL mint, SeekerPulse computes **liquidity and FDV-to-liquidity risk flags** (flagging thin liquidity and high FDV-to-liquidity distortion in plain language). Missing or rate-limited responses surface honest error states with retry controls—never mocked prices. All market views, proxy responses, and widgets carry the mandatory **`Data by CoinGecko API`** attribution.

## How Solana Mobile is used

- **Mobile Wallet Adapter (`@wallet-ui/react-native-web3js`):** Connect wallet, sign off-chain verification messages, and sign & send real Devnet/Mainnet SOL + SPL Memo transactions.
- **Camera QR Scanner (`expo-camera` `CameraView`):** Scans `solana:` Pay URIs and SPL token mints, running a live CoinGecko USD quote & liquidity safety check prior to MWA signing (includes a clearly labeled `EMULATOR TEST INPUT` fallback for emulator testing).
- **Android NFC NDEF Inspector & Writer:** Reads/writes NDEF Solana Pay URIs with an honest emulator fallback when physical NFC hardware is unavailable.
- **Native Local Push Price Alerts (`expo-notifications`):** Evaluates alert thresholds against live CoinGecko proxy market feeds.
- **Native Android Home-Screen Widget (`plugins/withSeekerWidget.js` -> `SeekerPulseWidgetProvider.kt`):** Custom Expo Config Plugin rendering pinned CoinGecko token snapshots natively on Android and deep-linking directly back into SeekerPulse.
- **Seeker Genesis Token & `SKR` On-Chain Check (`src/engine/seekerBadge.ts` + `src/services/solanaWallet.ts`):** Inspects connected wallets for Token-2022 Seeker Genesis Token and `SKR` balances on-chain.
- **Solana dApp Store Ready:** Publishing manifest configured in `publishing/config.yaml`.

## Setup Steps

### 1. Start the Backend Proxy (`proxy/`)

```sh
cd proxy
cp .env.example .env
```

Edit `proxy/.env` (`PORT=8787`, optional `COINGECKO_API_KEY`, and `COINGECKO_API_TIER=demo`—when `COINGECKO_API_KEY` is omitted, the proxy falls back to public CoinGecko & GeckoTerminal endpoints), then start the proxy:

```sh
node --env-file=.env server.mjs
```

### 2. Configure the Mobile App

In a second terminal at the repository root:

```sh
npm install
cp .env.example .env
```

`.env` contains ONLY public client variables (never `COINGECKO_API_KEY`):

```dotenv
EXPO_PUBLIC_PROXY_BASE_URL=http://10.0.2.2:8787
EXPO_PUBLIC_SOLANA_CLUSTER=devnet
EXPO_PUBLIC_SOLANA_RPC_URL=https://api.devnet.solana.com
```

> `10.0.2.2` maps the Android Emulator to `localhost` on your host machine. For a physical Seeker device, point `EXPO_PUBLIC_PROXY_BASE_URL` to your deployed proxy or local LAN IP.

### 3. Verify, Build APK, or Run on Emulator with Fake Wallet

Run static checks, tests, and truth verification from the repository root:

```sh
npm run typecheck
npm test
npm run verify:truth
```

Prebuild Android native projects (including the custom `SeekerPulseWidgetProvider.kt` widget plugin) and build a debug APK:

```sh
npx expo prebuild --platform android --non-interactive
cd android && ./gradlew assembleDebug
```

Or launch directly on an Android Emulator (with the Solana Mobile Fake Wallet installed):

```sh
npm run android
```

---

**Data by CoinGecko API**
