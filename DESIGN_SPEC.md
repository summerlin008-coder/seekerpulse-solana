# SeekerPulse · Mobile Design Specification

**Android package:** `com.seekerpulse.app`

SeekerPulse should make three things easy to distinguish on a phone: what the market feed reports, what the liquidity check flags, and what the wallet is being asked to sign. Use an obsidian dark canvas, compact financial rows, and a persistent label for the source of market data.

## Color and Type

| Role | Token | Usage |
| --- | --- | --- |
| Canvas | `#090C11` | Screen background |
| Surface | `#121721` | Cards, sheets, navigation |
| Input well | `#1C2331` | Editable fields and emulator input |
| Hairline | `#242D3D` | Row separators and surface borders |
| Solana Mint | `#14F195` | Primary action, selection, positive movement |
| Negative / Danger | `#FF5A6E` | Negative movement, risk flags, destructive actions |
| Primary text | `#F4F6FA` | Titles, token names, values |
| Secondary text | `#BCC5D3` | Field labels and explanatory copy |
| Supporting text | `#9AA7BA` | Timestamps, attribution, metadata |

Use sentence case and a restrained weight hierarchy: semibold for the decision or value, regular for its explanation. Right-align comparable numeric columns. Apply `fontVariant: ['tabular-nums']` to **all prices, percentages, liquidity, FDV, balances, and timestamps**. Pair color with a sign or a text label; mint is not a certification of safety.

## Four-Tab Information Architecture

| Tab | Primary task | Presentation rule |
| --- | --- | --- |
| **Pulse** | Inspect live token and pool data | Lead with the token and USD quote. Keep changes and liquidity aligned for comparison. Show a chart only when pool data is available. |
| **Scan & Tap** | Inspect a Solana Pay URI or SPL mint from camera input, or inspect/write an NFC NDEF URI | Identify the input source. Keep the decoded value distinct from the action. For a payment, place the Token Quote & Liquidity Check sheet before the MWA signing step. |
| **Alerts** | Review local price alerts evaluated against the live feed | Distinguish the alert condition from the observed quote. An unavailable feed is not a zero price or a triggered condition. |
| **Seeker** | Connect a wallet, verify a message, inspect Seeker Genesis Token and SKR on-chain | Show the selected cluster alongside wallet actions. Distinguish signing a verification message from sending a SOL transaction with a memo. Include an About/Seeker card. |

## Quote and Risk Presentation

Show token identity, USD quote, liquidity, and fully diluted valuation (FDV) together on the check sheet. Label thin liquidity and high FDV relative to liquidity in words. If liquidity is missing or zero, do not display a numeric FDV-to-liquidity ratio. An unavailable check must never read as a passed check.

## Attribution

Use the exact visible text **Data by CoinGecko API**:

- **Pulse:** in the header alongside the market context and again in the footer after the data.
- **Token Quote & Liquidity Check sheet:** directly under the market figures, before the signing action.
- **Android home-screen widget:** in the footer beneath the pinned snapshot; reserve space so the credit is not clipped.
- **About/Seeker card:** in the body of the card, not hidden behind an icon.

## Production Guardrails (Anti-AI-Slop)

- Prefer flat surfaces, hairlines, and crisp spacing over generic neon gradients or decorative blur bloat.
- Never fabricate a price, chart trace, balance, or successful hardware read. Do not substitute a generated banner for an app capture.
- Distinguish empty results, load errors, and rate limits. Explain what is unavailable and offer a retry action; for rate limits, prompt the user to wait before retrying.
- Label manual scanner fallback **EMULATOR TEST INPUT**. Identify NFC emulator fallback as such; do not imply a physical tag was read or written.
- The home-screen widget is a snapshot, not a live trading surface. Keep its pinned token and quote legible and deep-link into the app for inspection.
