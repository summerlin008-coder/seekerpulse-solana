import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import { AttributionFooter } from '@/src/components/AttributionFooter';
import { ProvenanceBadge } from '@/src/components/ProvenanceBadge';
import {
  assessLiquidityRisk,
  formatUsd,
  tokenAmountToUsd,
  usdToTokenAmount,
} from '@/src/engine/quoteEngine';
import {
  KNOWN_SOLANA_TOKEN_MINTS,
  classifySolanaScanTarget,
  decodeNdefUriBytes,
  parseSolanaInput,
} from '@/src/engine/solanaPayParser';
import {
  buildSolanaPayNdefPreview,
  getNfcCapability,
  type NdefPreview,
  type NfcCapability,
} from '@/src/services/nfcService';
import { fetchPulse, fetchTokenByMint } from '@/src/services/proxyClient';
import { useSeekerWallet } from '@/src/services/solanaWallet';
import { COLORS, tabularNums } from '@/src/theme/tokens';
import type {
  DataProvenanceStatus,
  SolanaPayRequest,
  TokenPulseItem,
  TokenQuoteDetail,
} from '@/src/types/market';

const colors = COLORS;

export interface ScannerScreenProps {
  prefillInput?: string | null;
  prefillToken?: TokenPulseItem | null;
  onClearPrefill?: () => void;
  onNavigateWallet?: () => void;
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';
// Well-known Solana Devnet demo recipient (Solana Foundation Devnet faucet / treasury reference)
const DEMO_MERCHANT_RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';

const EMULATOR_TEST_SAMPLES: { label: string; badge: string; value: string }[] = [
  {
    label: 'SOL Pay (0.05 SOL)',
    badge: 'PAY',
    value: `solana:${DEMO_MERCHANT_RECIPIENT}?amount=0.05&label=SeekerPulse%20Merchant&memo=seeker-sol-pay`,
  },
  {
    label: 'Inspect JUP Mint',
    badge: 'MINT',
    value: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  },
  {
    label: 'Inspect SKR Mint',
    badge: 'SKR',
    value: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
  },
];

const tabularStyle: TextStyle = Array.isArray(tabularNums)
  ? { fontVariant: tabularNums as TextStyle['fontVariant'] }
  : ((tabularNums as TextStyle | undefined) ?? { fontVariant: ['tabular-nums'] });

function riskBadgeColor(riskLevel: TokenQuoteDetail['riskLevel']): string {
  switch (riskLevel) {
    case 'SAFE':
      return colors.accent;
    case 'THIN_LIQUIDITY':
    case 'HIGH_FDV_RISK':
      return colors.negative;
    default:
      return colors.warning;
  }
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function ScannerScreen({
  prefillInput,
  prefillToken,
  onClearPrefill,
  onNavigateWallet,
}: ScannerScreenProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const wallet = useSeekerWallet();
  const isWalletConnected = wallet.connected;

  const [scannerPaused, setScannerPaused] = useState(false);
  const [showEmulatorInput, setShowEmulatorInput] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedRequest, setParsedRequest] = useState<SolanaPayRequest | null>(null);

  const [nfcCapability, setNfcCapability] = useState<NfcCapability | null>(null);
  const [ndefPreview, setNdefPreview] = useState<NdefPreview | null>(null);
  const [ndefRoundTripUri, setNdefRoundTripUri] = useState<string | null>(null);

  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoteStatus, setQuoteStatus] = useState<DataProvenanceStatus>('live');
  const [quoteFetchedAt, setQuoteFetchedAt] = useState<string | undefined>(undefined);
  const [quoteProvenance, setQuoteProvenance] = useState<string | undefined>(undefined);
  const [matchedPulseItem, setMatchedPulseItem] = useState<TokenPulseItem | null>(null);
  const [tokenDetail, setTokenDetail] = useState<TokenQuoteDetail | null>(null);

  const [payAmountInput, setPayAmountInput] = useState('0.05');
  const [sendingTx, setSendingTx] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);
  const [txError, setTxError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getNfcCapability().then((cap) => {
      if (active) setNfcCapability(cap);
    });
    return () => {
      active = false;
    };
  }, []);

  const loadLiveQuoteForRequest = useCallback(
    async (req: SolanaPayRequest, hintToken?: TokenPulseItem | null) => {
      setQuoteLoading(true);
      setQuoteError(null);

      try {
        const targetMint =
          req.splToken ??
          (req.kind === 'address' ? req.recipient : hintToken?.mint ?? SOL_MINT);

        const [pulseRes, detailRes] = await Promise.allSettled([
          fetchPulse(),
          fetchTokenByMint(targetMint),
        ]);

        let resolvedPulse: TokenPulseItem | null = hintToken ?? null;
        let pulseErrorMsg: string | null = null;
        if (pulseRes.status === 'fulfilled') {
          setQuoteStatus(pulseRes.value.status);
          setQuoteFetchedAt(pulseRes.value.fetchedAt);
          setQuoteProvenance(pulseRes.value.provenance);

          const found = pulseRes.value.items.find(
            (item: TokenPulseItem) =>
              item.mint === targetMint || (targetMint === SOL_MINT && item.id === 'solana'),
          );
          if (found) {
            resolvedPulse = found;
          }

          if (pulseRes.value.status !== 'live' && pulseRes.value.error) {
            pulseErrorMsg = pulseRes.value.error;
          }
        }

        setMatchedPulseItem(resolvedPulse);
        const hasPulseSpot =
          resolvedPulse !== null &&
          typeof resolvedPulse.priceUsd === 'number' &&
          Number.isFinite(resolvedPulse.priceUsd) &&
          resolvedPulse.priceUsd > 0;

        if (detailRes.status === 'fulfilled' && detailRes.value.detail) {
          setTokenDetail(detailRes.value.detail);
          setQuoteFetchedAt(detailRes.value.detail.fetchedAt ?? detailRes.value.fetchedAt);
          setQuoteError(null);
        } else {
          setTokenDetail(null);
          if (hasPulseSpot) {
            // Degrade only pool liquidity while preserving live verified spot pricing from /api/pulse
            setQuoteError(null);
          } else if (detailRes.status === 'fulfilled' && detailRes.value.error) {
            setQuoteError(detailRes.value.error);
          } else if (pulseErrorMsg) {
            setQuoteError(pulseErrorMsg);
          } else if (pulseRes.status === 'rejected') {
            throw pulseRes.reason;
          }
        }
      } catch (err) {
        setQuoteStatus('error');
        setQuoteError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch live CoinGecko quote from proxy.',
        );
      } finally {
        setQuoteLoading(false);
      }
    },
    [],
  );

  const applyRawInput = useCallback(
    (raw: string, hintToken?: TokenPulseItem | null) => {
      const trimmed = raw.trim();
      setTxSignature(null);
      setTxError(null);

      const parsed = parseSolanaInput(trimmed);
      if (!parsed) {
        setParsedRequest(null);
        setNdefPreview(null);
        setNdefRoundTripUri(null);
        setParseError(
          'Unrecognized QR / input. Expected a valid `solana:` Pay URI or 32-44 char Base58 Solana address.',
        );
        return;
      }

      setParseError(null);
      setParsedRequest(parsed);

      if (parsed.amount !== undefined && parsed.amount > 0) {
        setPayAmountInput(String(parsed.amount));
      }

      try {
        const preview = buildSolanaPayNdefPreview({
          recipient: parsed.recipient,
          amount: parsed.amount,
          splToken: parsed.splToken,
          reference: parsed.reference,
          label: parsed.label,
          message: parsed.message,
          memo: parsed.memo,
        });
        setNdefPreview(preview);

        // Decode NDEF record payload (skip 5-byte short-record header when 0xD1)
        const bytes = hexToBytes(preview.ndefRecordHex);
        const payloadBytes = bytes[0] === 0xd1 ? bytes.subarray(4) : bytes.subarray(7);
        setNdefRoundTripUri(decodeNdefUriBytes(payloadBytes));
      } catch {
        setNdefPreview(null);
        setNdefRoundTripUri(null);
      }

      void loadLiveQuoteForRequest(parsed, hintToken);
    },
    [loadLiveQuoteForRequest],
  );

  useEffect(() => {
    if (!prefillInput?.trim() && !prefillToken) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (prefillInput && prefillInput.trim().length > 0) {
        setManualInput(prefillInput);
        applyRawInput(prefillInput, prefillToken);
        onClearPrefill?.();
      } else if (prefillToken?.mint) {
        setManualInput(prefillToken.mint);
        applyRawInput(prefillToken.mint, prefillToken);
        onClearPrefill?.();
      }
    });
    return () => {
      active = false;
    };
  }, [applyRawInput, onClearPrefill, prefillInput, prefillToken]);

  const handleBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (scannerPaused || !result?.data) return;
      setScannerPaused(true);
      setManualInput(result.data);
      applyRawInput(result.data);
    },
    [applyRawInput, scannerPaused],
  );

  const scanTargetInfo = useMemo(() => {
    if (!parsedRequest) return null;
    const dynamicKnownMints = new Set(KNOWN_SOLANA_TOKEN_MINTS);
    if (matchedPulseItem?.mint) dynamicKnownMints.add(matchedPulseItem.mint);
    if (tokenDetail?.mint) dynamicKnownMints.add(tokenDetail.mint);
    return classifySolanaScanTarget(parsedRequest, dynamicKnownMints);
  }, [matchedPulseItem, parsedRequest, tokenDetail]);

  const activePriceUsd = tokenDetail?.priceUsd ?? matchedPulseItem?.priceUsd ?? null;
  const activeSymbol =
    scanTargetInfo?.mode === 'pay_sol'
      ? 'SOL'
      : tokenDetail?.symbol ?? matchedPulseItem?.symbol ?? 'SOL';
  const activeLiquidityUsd =
    tokenDetail?.liquidityUsd ?? matchedPulseItem?.liquidityUsd ?? null;
  const activeFdvUsd = tokenDetail?.fdvUsd ?? matchedPulseItem?.fdvUsd ?? null;

  const liquidityAssessment = useMemo(() => {
    if (tokenDetail) {
      return {
        riskLevel: tokenDetail.riskLevel,
        riskReasons: tokenDetail.riskReasons,
      };
    }
    return assessLiquidityRisk(activeLiquidityUsd, activeFdvUsd);
  }, [activeFdvUsd, activeLiquidityUsd, tokenDetail]);

  const numericPayAmount = useMemo(() => {
    const val = Number(payAmountInput);
    return Number.isFinite(val) && val > 0 ? val : null;
  }, [payAmountInput]);

  const estimatedUsdValue = useMemo(() => {
    if (numericPayAmount === null) return null;
    return tokenAmountToUsd(numericPayAmount, activePriceUsd);
  }, [activePriceUsd, numericPayAmount]);

  const tenUsdEquivalent = useMemo(
    () => usdToTokenAmount(10, activePriceUsd),
    [activePriceUsd],
  );

  const handleSignAndPay = useCallback(async () => {
    if (!parsedRequest) return;
    if (scanTargetInfo?.mode !== 'pay_sol') {
      setTxError(
        scanTargetInfo?.reason ??
          'Read-only mint inspection cannot trigger a SOL transfer.',
      );
      return;
    }
    setTxError(null);
    setTxSignature(null);

    if (!isWalletConnected) {
      try {
        await wallet.connectWallet();
      } catch (err) {
        setTxError(err instanceof Error ? err.message : 'Failed to connect wallet via MWA.');
      }
      return;
    }

    if (numericPayAmount === null) {
      setTxError('Enter a positive SOL transfer amount before signing.');
      return;
    }

    setSendingTx(true);
    try {
      const memoText = parsedRequest.memo ?? `SeekerPulse Pay (${activeSymbol})`;
      const result = await wallet.sendSolWithMemo({
        recipient: parsedRequest.recipient,
        solAmount: numericPayAmount,
        memo: memoText,
      });
      setTxSignature(result.signature);
    } catch (err) {
      setTxError(
        err instanceof Error ? err.message : 'Mobile Wallet Adapter signature declined or failed.',
      );
    } finally {
      setSendingTx(false);
    }
  }, [
    activeSymbol,
    isWalletConnected,
    numericPayAmount,
    parsedRequest,
    scanTargetInfo,
    wallet,
  ]);

  const renderCameraSection = () => {
    if (!permission) {
      return (
        <View style={styles.cameraPlaceholder}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.mutedText}>Checking Android camera permission…</Text>
        </View>
      );
    }

    if (!permission.granted) {
      return (
        <View style={styles.cameraPlaceholder}>
          <MaterialIcons name="photo-camera" size={32} color={colors.accent} />
          <Text style={styles.sectionTitle}>Camera Permission Required</Text>
          <Text style={styles.mutedCenter}>
            Allow camera access to scan live Solana Pay QR codes and token mints.
          </Text>
          <View style={styles.rowGap}>
            <Pressable
              style={styles.primaryButton}
              onPress={() => void requestPermission()}
              accessibilityRole="button"
              accessibilityLabel="Grant camera permission"
            >
              <Text style={styles.primaryButtonText}>Enable Camera</Text>
            </Pressable>
            {!permission.canAskAgain && (
              <Pressable
                style={styles.secondaryButton}
                onPress={() => void Linking.openSettings()}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryButtonText}>Open Settings</Text>
              </Pressable>
            )}
          </View>
        </View>
      );
    }

    return (
      <View style={styles.cameraContainer}>
        <CameraView
          style={styles.cameraView}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={scannerPaused ? undefined : handleBarcodeScanned}
        />
        <View pointerEvents="none" style={styles.reticleOverlay}>
          <View style={styles.reticleBox} />
          <Text style={styles.reticleHint}>
            {scannerPaused
              ? 'QR captured — tap Resume Scan to scan another'
              : 'Align Solana Pay QR or mint QR inside frame'}
          </Text>
        </View>
        <View style={styles.cameraFooterBar}>
          <Pressable
            style={styles.secondaryButtonSmall}
            onPress={() => setScannerPaused((prev) => !prev)}
            accessibilityRole="button"
          >
            <MaterialIcons
              name={scannerPaused ? 'play-arrow' : 'pause'}
              size={16}
              color={colors.textPrimary}
            />
            <Text style={styles.secondaryButtonText}>
              {scannerPaused ? 'Resume Scan' : 'Pause Camera'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTextCol}>
          <Text style={styles.screenTitle}>Scan & Tap</Text>
          <Text style={styles.screenSubtitle}>
            Solana Pay QR, SPL Mint Safety & Seeker NDEF Inspector
          </Text>
        </View>
        <Pressable
          style={[
            styles.emulatorToggleChip,
            showEmulatorInput && styles.emulatorToggleChipActive,
          ]}
          onPress={() => setShowEmulatorInput((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel="Toggle emulator test input panel"
        >
          <MaterialIcons name="terminal" size={14} color={colors.warning} />
          <Text style={styles.emulatorToggleText}>
            {showEmulatorInput ? 'Hide Test Input' : 'Emulator Test'}
          </Text>
        </Pressable>
      </View>

      {renderCameraSection()}

      {showEmulatorInput && (
        <View style={styles.emulatorCard}>
          <View style={styles.emulatorBadgeRow}>
            <View style={styles.emulatorBadge}>
              <Text style={styles.emulatorBadgeText}>EMULATOR TEST INPUT</Text>
            </View>
            <Text style={styles.mutedSmall}>
              Manual URI / mint injector for headless & emulator testing
            </Text>
          </View>

          <View style={styles.sampleRow}>
            {EMULATOR_TEST_SAMPLES.map((sample) => (
              <Pressable
                key={sample.badge}
                style={styles.samplePill}
                onPress={() => {
                  setManualInput(sample.value);
                  applyRawInput(sample.value);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Load ${sample.label} test input`}
              >
                <Text style={styles.samplePillSymbol}>{sample.badge}</Text>
                <Text style={styles.samplePillLabel}>{sample.label}</Text>
              </Pressable>
            ))}
          </View>

          <TextInput
            style={styles.textInput}
            value={manualInput}
            onChangeText={setManualInput}
            placeholder="Paste solana:... URI or Base58 mint/wallet"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Pressable
            style={styles.primaryButton}
            onPress={() => applyRawInput(manualInput)}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>Parse & Fetch Live Quote</Text>
          </Pressable>
        </View>
      )}

      {parseError && (
        <View style={styles.errorBanner}>
          <MaterialIcons name="error-outline" size={18} color={colors.negative} />
          <Text style={styles.errorBannerText}>{parseError}</Text>
        </View>
      )}

      {parsedRequest && (
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.headerTextCol}>
              <Text style={styles.eyebrow}>
                {scanTargetInfo?.mode === 'inspect_mint'
                  ? 'SPL MINT INSPECTION (READ-ONLY)'
                  : scanTargetInfo?.mode === 'unsupported_spl_pay'
                    ? 'SPL TOKEN PAY (QUOTED ONLY)'
                    : 'SOLANA PAY REQUEST (NATIVE SOL)'}
              </Text>
              <Text style={styles.cardTitle}>
                {parsedRequest.label ?? activeSymbol}
              </Text>
            </View>
            <ProvenanceBadge
              status={quoteStatus}
              fetchedAt={quoteFetchedAt}
              provenance={quoteProvenance}
            />
          </View>

          <Text style={styles.monoAddress} numberOfLines={2}>
            {parsedRequest.recipient}
          </Text>

          {parsedRequest.memo ? (
            <Text style={styles.metaText}>Memo: {parsedRequest.memo}</Text>
          ) : null}

          {quoteLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.mutedText}>
                Fetching live spot quote & DEX liquidity…
              </Text>
            </View>
          ) : quoteError ? (
            <View style={styles.errorBanner}>
              <View style={styles.errorCopyCol}>
                <Text style={styles.errorBannerText}>{quoteError}</Text>
              </View>
              <Pressable
                style={styles.retryButton}
                onPress={() => void loadLiveQuoteForRequest(parsedRequest, matchedPulseItem)}
                accessibilityRole="button"
              >
                <Text style={styles.retryButtonText}>Retry</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.quoteMetricsBox}>
              <View style={styles.metricCol}>
                <Text style={styles.metricLabel}>Live Spot ({activeSymbol})</Text>
                <Text style={[styles.metricValue, tabularStyle]}>
                  {formatUsd(activePriceUsd)}
                </Text>
              </View>
              <View style={styles.metricCol}>
                <Text style={styles.metricLabel}>Pool Liquidity</Text>
                <Text style={[styles.metricValue, tabularStyle]}>
                  {formatUsd(activeLiquidityUsd)}
                </Text>
              </View>
              <View style={styles.metricCol}>
                <Text style={styles.metricLabel}>Safety Check</Text>
                <View
                  style={[
                    styles.riskBadge,
                    { borderColor: riskBadgeColor(liquidityAssessment.riskLevel) },
                  ]}
                >
                  <Text
                    style={[
                      styles.riskBadgeText,
                      { color: riskBadgeColor(liquidityAssessment.riskLevel) },
                    ]}
                  >
                    {liquidityAssessment.riskLevel}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {liquidityAssessment.riskReasons.length > 0 && (
            <Text style={styles.metaText}>{liquidityAssessment.riskReasons[0]}</Text>
          )}

          <View style={styles.divider} />

          {scanTargetInfo?.mode === 'pay_sol' ? (
            <>
              <Text style={styles.inputLabel}>Transfer Amount (Native SOL via MWA)</Text>
              <View style={styles.amountRow}>
                <TextInput
                  style={[styles.amountInput, tabularStyle]}
                  value={payAmountInput}
                  onChangeText={setPayAmountInput}
                  keyboardType="decimal-pad"
                  placeholder="0.05"
                  placeholderTextColor={colors.textMuted}
                />
                <View style={styles.usdEquivBox}>
                  <Text style={styles.mutedSmall}>USD Equivalent</Text>
                  <Text style={[styles.usdEquivValue, tabularStyle]}>
                    {formatUsd(estimatedUsdValue)}
                  </Text>
                  {tenUsdEquivalent !== null && (
                    <Text style={[styles.mutedSmall, tabularStyle]}>
                      $10 ≈ {tenUsdEquivalent.toFixed(4)} {activeSymbol}
                    </Text>
                  )}
                </View>
              </View>

              <Pressable
                style={[
                  styles.payButton,
                  sendingTx && styles.buttonDisabled,
                ]}
                disabled={sendingTx}
                onPress={() => void handleSignAndPay()}
                accessibilityRole="button"
              >
                {sendingTx ? (
                  <ActivityIndicator size="small" color={colors.canvas} />
                ) : (
                  <MaterialIcons
                    name={isWalletConnected ? 'verified-user' : 'account-balance-wallet'}
                    size={18}
                    color={colors.canvas}
                  />
                )}
                <Text style={styles.payButtonText}>
                  {isWalletConnected ? 'Sign & Pay SOL via MWA' : 'Connect Wallet to Pay'}
                </Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.readOnlyNotice}>
              <MaterialIcons name="shield" size={16} color={colors.accent} />
              <Text style={styles.readOnlyText}>
                {scanTargetInfo?.reason}
              </Text>
            </View>
          )}

          {txSignature && (
            <View style={styles.successBanner}>
              <MaterialIcons name="check-circle" size={16} color={colors.accent} />
              <Text style={styles.successText} numberOfLines={2}>
                Confirmed tx: {txSignature}
              </Text>
            </View>
          )}

          {txError && (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{txError}</Text>
            </View>
          )}
        </View>
      )}

      {/* NFC Tap-to-Pay & NDEF Inspector */}
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={styles.nfcTitleRow}>
            <MaterialIcons name="nfc" size={20} color={colors.accent} />
            <Text style={styles.cardTitle}>NFC Tap-to-Pay NDEF Inspector</Text>
          </View>
          <View
            style={[
              styles.statusPill,
              {
                borderColor: nfcCapability?.enabled ? colors.accent : colors.warning,
              },
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                {
                  color: nfcCapability?.enabled ? colors.accent : colors.warning,
                },
              ]}
            >
              {nfcCapability?.enabled ? 'NFC READY' : 'PREVIEW MODE'}
            </Text>
          </View>
        </View>

        <Text style={styles.mutedText}>
          {nfcCapability?.reason ?? 'Inspecting Android NFC hardware capability…'}
        </Text>

        {ndefPreview ? (
          <View style={styles.ndefBox}>
            <Text style={styles.inputLabel}>
              NDEF Well-Known URI Record ({ndefPreview.byteLength} bytes)
            </Text>
            <Text style={styles.monoSmall} numberOfLines={3}>
              {ndefPreview.uri}
            </Text>
            <Text style={styles.monoHex} numberOfLines={3}>
              HEX: {ndefPreview.ndefRecordHex}
            </Text>
            {ndefRoundTripUri ? (
              <Text style={styles.metaText} numberOfLines={1}>
                Decoded NDEF URI: {ndefRoundTripUri}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text style={styles.mutedSmall}>
            Scan a QR code or use Emulator Test Input to generate live NDEF Solana Pay bytes.
          </Text>
        )}
      </View>

      <AttributionFooter />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  contentContainer: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerTextCol: {
    flex: 1,
    minWidth: 0,
  },
  screenTitle: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  screenSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  emulatorToggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  emulatorToggleChipActive: {
    borderColor: colors.warning,
    backgroundColor: colors.inputWell,
  },
  emulatorToggleText: {
    color: colors.warning,
    fontSize: 12,
    fontWeight: '600',
  },
  cameraContainer: {
    height: 240,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cameraView: {
    flex: 1,
  },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 28,
  },
  reticleBox: {
    width: 152,
    height: 152,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: 'rgba(9, 12, 17, 0.14)',
  },
  reticleHint: {
    marginTop: 10,
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '600',
    backgroundColor: 'rgba(9, 12, 17, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  cameraFooterBar: {
    position: 'absolute',
    bottom: 10,
    right: 10,
  },
  cameraPlaceholder: {
    minHeight: 190,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emulatorCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.warning,
    backgroundColor: colors.surface,
    padding: 14,
    gap: 10,
  },
  emulatorBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  emulatorBadge: {
    backgroundColor: 'rgba(245, 184, 65, 0.15)',
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  emulatorBadgeText: {
    color: colors.warning,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  sampleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  samplePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.inputWell,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  samplePillSymbol: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  samplePillLabel: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '500',
  },
  textInput: {
    backgroundColor: colors.inputWell,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 13,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  eyebrow: {
    color: colors.accent,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  cardTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  sectionTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  monoAddress: {
    color: colors.textSecondary,
    fontSize: 12,
    fontFamily: 'SpaceMono',
  },
  quoteMetricsBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.inputWell,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  metricCol: {
    flex: 1,
    gap: 4,
  },
  metricLabel: {
    color: colors.textMuted,
    fontSize: 11,
  },
  metricValue: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  riskBadge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  riskBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  amountInput: {
    flex: 1,
    backgroundColor: colors.inputWell,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  usdEquivBox: {
    flex: 1,
    alignItems: 'flex-end',
  },
  usdEquivValue: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    color: colors.canvas,
    fontSize: 13,
    fontWeight: '700',
  },
  secondaryButton: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputWell,
    borderRadius: 10,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  secondaryButtonSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(18, 23, 33, 0.88)',
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  secondaryButtonText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  payButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 4,
  },
  payButtonText: {
    color: colors.canvas,
    fontSize: 14,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: 'rgba(255, 90, 110, 0.12)',
    borderColor: colors.negative,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  errorCopyCol: {
    flex: 1,
  },
  errorBannerText: {
    color: colors.negative,
    fontSize: 12,
    flexShrink: 1,
  },
  retryButton: {
    backgroundColor: colors.inputWell,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  retryButtonText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(20, 241, 149, 0.12)',
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  successText: {
    color: colors.accent,
    fontSize: 12,
    flex: 1,
  },
  nfcTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  ndefBox: {
    backgroundColor: colors.inputWell,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 6,
  },
  monoSmall: {
    color: colors.textPrimary,
    fontSize: 11,
    fontFamily: 'SpaceMono',
  },
  monoHex: {
    color: colors.accent,
    fontSize: 10,
    fontFamily: 'SpaceMono',
  },
  mutedText: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  mutedCenter: {
    color: colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  mutedSmall: {
    color: colors.textMuted,
    fontSize: 11,
  },
  metaText: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  readOnlyNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(20, 241, 149, 0.08)',
    borderColor: 'rgba(20, 241, 149, 0.25)',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  readOnlyText: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  rowGap: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
