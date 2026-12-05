import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import * as Linking from 'expo-linking';
import Clipboard from '@react-native-clipboard/clipboard';
import { Ionicons } from '@expo/vector-icons';

import { COLORS, RADII, SPACING, TYPOGRAPHY, tabularNums } from '../theme/tokens';
import { useSeekerWallet } from '../services/solanaWallet';
import {
  DEFAULT_PROXY_BASE_URL,
  fetchPulse,
  fetchTokenByMint,
  getProxyBaseUrl,
  setProxyBaseUrl,
} from '../services/proxyClient';
import { formatUsd } from '../engine/quoteEngine';
import { AttributionFooter } from '../components/AttributionFooter';
import type { SeekerStatus } from '../types/market';

export type WalletScreenProps = {
  initialRecipient?: string;
  initialSolAmount?: number;
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function ActionButton({
  label,
  onPress,
  disabled = false,
  selected = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        selected && styles.selected,
        (disabled || pressed) && styles.dim,
      ]}
    >
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );
}

function Card({ title, children }: React.PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

function CopyValue({ label, value, short }: { label: string; value: string; short?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Copy ${label}`}
      onPress={() => Clipboard.setString(value)}
      style={styles.well}
    >
      <View style={styles.copyHeader}>
        <Text style={styles.caption}>{label}</Text>
        <Ionicons name="copy-outline" size={14} color={COLORS.textSecondary} />
      </View>
      <Text style={styles.number}>
        {short && value.length > 18 ? `${value.slice(0, 9)}…${value.slice(-7)}` : value}
      </Text>
    </Pressable>
  );
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.profileRow}>
      <Text style={styles.caption}>{label}</Text>
      <Text selectable style={styles.profileValue}>
        {value}
      </Text>
    </View>
  );
}

function InputField({
  label,
  value,
  onChangeText,
  decimal,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  decimal?: boolean;
}) {
  return (
    <View>
      <Text style={styles.caption}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={decimal ? 'decimal-pad' : 'default'}
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={COLORS.textMuted}
      />
    </View>
  );
}

export function WalletScreen({ initialRecipient, initialSolAmount }: WalletScreenProps) {
  const {
    selectedCluster,
    clusters,
    setSelectedCluster,
    connected,
    addressBase58,
    isBusy,
    lastError,
    connectWallet,
    disconnectWallet,
    refreshOnchainProfile,
    signVerificationMessage,
    sendSolWithMemo,
  } = useSeekerWallet();

  const [recipient, setRecipient] = useState<string | undefined>(initialRecipient);
  const [amount, setAmount] = useState(String(initialSolAmount ?? 0.0001));
  const [memo, setMemo] = useState('SeekerPulse MWA Check');
  const [profileState, setProfileState] = useState<{
    scope: string;
    value: SeekerStatus;
    skrPriceUsd: number | null;
  } | null>(null);
  const [proofState, setProofState] = useState<{
    scope: string;
    value: { base58: string; hex: string };
  } | null>(null);
  const [txState, setTxState] = useState<{
    scope: string;
    value: { signature: string; explorerUrl: string };
  } | null>(null);
  const [url, setUrl] = useState(DEFAULT_PROXY_BASE_URL);
  const [proxyStatus, setProxyStatus] = useState('');
  const [skrSpotUsd, setSkrSpotUsd] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const edited = useRef(false);

  const scopeKey = `${addressBase58 ?? ''}:${selectedCluster.id}`;
  const profile = profileState?.scope === scopeKey ? profileState.value : null;
  const proof = proofState?.scope === scopeKey ? proofState.value : null;
  const tx = txState?.scope === scopeKey ? txState.value : null;

  const busy = pending || isBusy;
  const destination = recipient ?? addressBase58 ?? '';
  const isDevnet =
    selectedCluster.network === 'devnet' || selectedCluster.id.toLowerCase().includes('devnet');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await getProxyBaseUrl();
        if (active && !edited.current) {
          setUrl(saved || DEFAULT_PROXY_BASE_URL);
        }
      } catch (e) {
        if (active) setProxyStatus(`Could not load proxy URL: ${message(e)}`);
      }
      try {
        const pulse = await fetchPulse();
        if (!active) return;
        const skrItem = pulse.items.find(
          (it) => it.mint === 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3',
        );
        if (skrItem && Number.isFinite(skrItem.priceUsd) && skrItem.priceUsd > 0) {
          setSkrSpotUsd(skrItem.priceUsd);
        } else {
          const skrDetail = await fetchTokenByMint('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3');
          if (active && skrDetail.detail?.priceUsd && Number.isFinite(skrDetail.detail.priceUsd)) {
            setSkrSpotUsd(skrDetail.detail.priceUsd);
          }
        }
      } catch {
        // Leave SKR spot null if proxy unreachable
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function run(task: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.heading}>Wallet &amp; Settings</Text>
        {Boolean(error || lastError) ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error || message(lastError)}
          </Text>
        ) : null}

        <Card title="Mobile Wallet Adapter Connection">
          <Text style={connected ? styles.live : styles.caption}>
            {connected ? 'Connected via MWA' : 'Disconnected'}
          </Text>
          {addressBase58 ? <CopyValue label="Wallet address" value={addressBase58} short /> : null}
          <ActionButton
            label={connected ? 'Disconnect' : 'Connect Wallet'}
            disabled={busy}
            onPress={() =>
              void run(async () => (connected ? disconnectWallet() : connectWallet()))
            }
          />
        </Card>

        <Card title="Cluster Switcher">
          <View style={styles.row}>
            {clusters.map((c) => (
              <ActionButton
                key={c.id}
                label={c.name}
                selected={c.id === selectedCluster.id}
                disabled={busy}
                onPress={() => void run(async () => setSelectedCluster(c))}
              />
            ))}
          </View>
        </Card>

        <Card title="Seeker Genesis Token & SKR Daily Watch">
          <ProfileRow
            label="SKR Live Spot (CoinGecko Proxy)"
            value={skrSpotUsd !== null ? formatUsd(skrSpotUsd) : 'Unavailable'}
          />
          <ActionButton
            label="Refresh On-Chain Profile"
            disabled={busy || !connected}
            onPress={() =>
              void run(async () => {
                const [result, skrRes] = await Promise.all([
                  refreshOnchainProfile(),
                  fetchTokenByMint('SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3').catch(() => null),
                ]);
                setProfileState({
                  scope: scopeKey,
                  value: result,
                  skrPriceUsd: skrRes?.detail?.priceUsd ?? null,
                });
              })
            }
          />
          {profile ? (
            <View style={styles.profileBox}>
              <ProfileRow
                label="SOL Balance"
                value={
                  profile.solBalance !== null ? `${profile.solBalance.toFixed(6)} SOL` : 'Unavailable'
                }
              />
              <ProfileRow
                label="Seeker Genesis Token"
                value={
                  profile.hasSeekerGenesisToken
                    ? `Detected (${profile.sgtMintCount})`
                    : 'Not detected'
                }
              />
              <ProfileRow
                label="SKR Balance"
                value={
                  profile.skrBalance !== null
                    ? profileState?.skrPriceUsd !== null && profileState?.skrPriceUsd !== undefined
                      ? `${profile.skrBalance} SKR (${formatUsd(profile.skrBalance * profileState.skrPriceUsd)})`
                      : `${profile.skrBalance} SKR`
                    : 'None observed'
                }
              />
              <ProfileRow label="Cluster" value={profile.cluster} />
              {profile.checkedAt ? (
                <ProfileRow label="Inspected At" value={profile.checkedAt} />
              ) : null}
              {profile.note ? <Text style={styles.caption}>{profile.note}</Text> : null}
            </View>
          ) : (
            <Text style={styles.caption}>
              Connect via MWA (or Fake Wallet on Android Emulator) to inspect SGT (Token-2022) and SKR holdings with live CoinGecko USD valuation.
            </Text>
          )}
        </Card>

        <Card title="Cryptographic Proof & Devnet Self-Ping + Memo">
          <ActionButton
            label="Sign Verification Message"
            disabled={busy || !connected}
            onPress={() =>
              void run(async () => {
                setProofState(null);
                const result = await signVerificationMessage();
                setProofState({
                  scope: scopeKey,
                  value: { base58: result.signatureBase58, hex: result.signatureHex },
                });
              })
            }
          />
          {proof ? (
            <>
              <CopyValue label="Base58 signature" value={proof.base58} />
              <CopyValue label="Hex signature" value={proof.hex} />
            </>
          ) : null}

          <Text style={styles.tag}>EMULATOR TEST INPUT</Text>
          <InputField label="Recipient" value={destination} onChangeText={setRecipient} />
          <InputField label="Amount (SOL)" value={amount} onChangeText={setAmount} decimal />
          <InputField label="Memo" value={memo} onChangeText={setMemo} />
          <ActionButton
            label={`Send Devnet Self-Ping + Memo (${amount} SOL)`}
            disabled={busy || !connected || !isDevnet}
            onPress={() =>
              void run(async () => {
                setTxState(null);
                const solAmount = Number(amount);
                if (!destination.trim() || !Number.isFinite(solAmount) || solAmount <= 0) {
                  throw new Error('Enter a recipient and a positive SOL amount.');
                }
                const result = await sendSolWithMemo({
                  recipient: destination.trim(),
                  solAmount,
                  memo,
                });
                setTxState({ scope: scopeKey, value: result });
              })
            }
          />
          {!isDevnet ? (
            <Text style={styles.caption}>Select Devnet above to send a test self-ping.</Text>
          ) : null}
          {tx ? (
            <>
              <CopyValue label="Confirmed transaction signature" value={tx.signature} />
              <ActionButton
                label="View on Solana Explorer"
                onPress={() => void run(() => Linking.openURL(tx.explorerUrl))}
              />
            </>
          ) : null}
        </Card>

        <Card title="Proxy Server Base URL Configuration">
          <InputField
            label="Proxy base URL"
            value={url}
            onChangeText={(v) => {
              edited.current = true;
              setUrl(v);
              setProxyStatus('');
            }}
          />
          <View style={styles.row}>
            <ActionButton
              label="Save Proxy URL"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  setProxyStatus('');
                  await setProxyBaseUrl(url);
                  setProxyStatus('Proxy URL saved.');
                })
              }
            />
            <ActionButton
              label="Test Connection"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  setProxyStatus('Testing proxy connection…');
                  await setProxyBaseUrl(url);
                  const pulse = await fetchPulse();
                  if (pulse.status === 'error' || pulse.status === 'rate_limited') {
                    setProxyStatus(`Connection test (${pulse.status}): ${pulse.error ?? 'Failed'}`);
                    return;
                  }
                  setProxyStatus(
                    `Connected (${pulse.provenance}): ${pulse.items.length} tokens returned.`,
                  );
                })
              }
            />
          </View>
          {proxyStatus ? (
            <Text accessibilityLiveRegion="polite" style={styles.caption}>
              {proxyStatus}
            </Text>
          ) : null}
        </Card>
      </ScrollView>
      <AttributionFooter />
    </View>
  );
}

const numeric: TextStyle = { ...tabularNums };
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.canvas },
  screen: { flex: 1 },
  content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: SPACING.xxl },
  heading: { fontSize: 28, color: COLORS.textPrimary, fontWeight: '700', letterSpacing: -0.6 },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  title: { color: COLORS.textPrimary, fontSize: 17, fontWeight: '700' },
  caption: { color: COLORS.textSecondary, fontSize: TYPOGRAPHY.caption },
  live: { color: COLORS.positive, fontSize: TYPOGRAPHY.label, fontWeight: '600' },
  number: { ...numeric, color: COLORS.textPrimary, fontSize: TYPOGRAPHY.label },
  error: { color: COLORS.negative, fontSize: TYPOGRAPHY.label },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  button: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    alignItems: 'center',
  },
  action: {
    ...numeric,
    color: COLORS.accent,
    fontSize: TYPOGRAPHY.label,
    fontWeight: '600',
    textAlign: 'center',
  },
  selected: { borderColor: COLORS.accent, backgroundColor: COLORS.accentDim },
  dim: { opacity: 0.45 },
  well: { padding: SPACING.sm, backgroundColor: COLORS.inputWell, borderRadius: RADII.md, gap: 4 },
  copyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  profileBox: {
    backgroundColor: COLORS.inputWell,
    borderRadius: RADII.md,
    padding: SPACING.sm,
    gap: 6,
  },
  profileRow: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm },
  profileValue: {
    ...numeric,
    color: COLORS.textPrimary,
    fontSize: TYPOGRAPHY.caption,
    flexShrink: 1,
    textAlign: 'right',
  },
  input: {
    ...numeric,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.inputWell,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm,
    borderRadius: RADII.sm,
    fontSize: TYPOGRAPHY.body,
    marginTop: SPACING.xs,
  },
  tag: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.warningDim,
    color: COLORS.warning,
    borderRadius: RADII.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    fontSize: TYPOGRAPHY.caption,
    fontWeight: '700',
  },
});

export default WalletScreen;
