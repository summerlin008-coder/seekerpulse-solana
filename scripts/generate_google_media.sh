#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.local/bin:$HOME/bin:$PATH"

if ! command -v gemini-api >/dev/null 2>&1; then
  echo "Error: 'gemini-api' CLI was not found on PATH ($PATH)." >&2
  echo "Install it via:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/google-gemini/gemini-api-cli/main/scripts/install.sh | bash" >&2
  exit 1
fi

if ! gemini-api whoami >/dev/null 2>&1; then
  echo "Error: 'gemini-api' is not authenticated." >&2
  echo "Authenticate using either:" >&2
  echo "  gemini-api configure --api-key \"<YOUR_GEMINI_API_KEY>\"" >&2
  echo "or:" >&2
  echo "  export GEMINI_API_KEY=\"<YOUR_GEMINI_API_KEY>\"" >&2
  exit 1
fi

mkdir -p media

echo "[1/4] Generating background music (lyria-3.5) -> media/seekerpulse_bgm.wav"
gemini-api music \
  "Deep obsidian dark fintech ambient synth pulse, subtle sub-bass, clean minimal percussive ticks, futuristic Solana mobile hardware aesthetic, loopable, no vocals" \
  -m lyria-3.5 \
  --out media/seekerpulse_bgm.wav

echo "[2/4] Generating voiceover narration (gemini-3.8-flash-tts, Kore) -> media/seekerpulse_narration.wav"
gemini-api tts \
  "Meet SeekerPulse, built natively for Solana Mobile Seeker. Check live CoinGecko liquidity and FDV risk before signing any Solana Pay QR or NFC tap, pin real-time price alerts to your home screen, and inspect your Seeker Genesis Token, with zero API keys bundled inside the APK. Data by CoinGecko API." \
  -m gemini-3.8-flash-tts \
  -v Kore \
  --out media/seekerpulse_narration.wav

echo "[3/4] Generating 16:9 cinematic intro clip (gemini-omni-1.2-flash, 1080p) -> media/seekerpulse_intro.mp4"
gemini-api video \
  "Sleek obsidian black smartphone hardware rotating gently in moody studio rim lighting, subtle emerald mint #14F195 pulse line reflected on matte titanium frame, minimal fintech motion graphics, photorealistic hardware reveal, no text" \
  -m gemini-omni-1.2-flash \
  --aspect-ratio 16:9 \
  --resolution 1080p \
  --out media/seekerpulse_intro.mp4

echo "[4/4] Generating 16:9 promotional thumbnail (gemini-nano-banana-2.1, 2K) -> media/seekerpulse_thumb.png"
gemini-api image \
  "Obsidian dark fintech mobile hero visual on #090C11 background, glowing #14F195 mint pulse waveform and subtle geometric Solana-inspired prism, clean institutional precision, high contrast, no text" \
  -m gemini-nano-banana-2.1 \
  --aspect-ratio 16:9 \
  --image-size 2K \
  --out media/seekerpulse_thumb.png

echo "All Google Media assets generated in media/."
