import { useCallback, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { useMobileWallet } from '@wallet-ui/react-native-web3js';
import {
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { Buffer } from 'buffer';
import { useCluster } from '@/components/cluster/cluster-provider';
import { inspectSeekerHoldingsFromAccounts, type ObservedTokenAccount } from '../engine/seekerBadge';
import type { SeekerStatus } from '../types/market';

export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

export function encodeBase58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (const byte of bytes.subarray(zeros)) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i]! * 256;
      digits[i] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => alphabet.charAt(d)).join('');
}

export function useSeekerWallet() {
  const { account, accounts, connect, disconnect, signMessages, connection, signAndSendTransactions } =
    useMobileWallet();
  const cluster = useCluster();
  const [pending, setPending] = useState(0);
  const [lastError, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(action: () => Promise<T>): Promise<T> => {
    setPending((n) => n + 1);
    setError(null);
    try {
      return await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setPending((n) => n - 1);
    }
  }, []);

  const addressBase58 = account?.publicKey.toBase58() ?? null;

  const connectWallet = useCallback(
    () =>
      run(async () => {
        const res = await connect();
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        return res;
      }),
    [connect, run],
  );

  const disconnectWallet = useCallback(() => run(() => disconnect()), [disconnect, run]);

  const refreshOnchainProfile = useCallback(
    (): Promise<SeekerStatus> =>
      run(async () => {
        const clusterName = cluster.selectedCluster.network;
        if (!account) {
          return {
            connected: false,
            cluster: clusterName,
            address: null,
            solBalance: null,
            hasSeekerGenesisToken: false,
            sgtMintCount: 0,
            skrBalance: null,
            checkedAt: new Date().toISOString(),
            note: 'Wallet disconnected; no accounts inspected.',
          };
        }
        const owner = account.publicKey;
        const [lamports, legacy, token2022] = await Promise.all([
          connection.getBalance(owner, 'confirmed'),
          connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, 'confirmed'),
          connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, 'confirmed'),
        ]);
        const holdings: ObservedTokenAccount[] = [...legacy.value, ...token2022.value].map(
          ({ account: token }) => {
            const info = token.data.parsed?.info;
            const balance = info?.tokenAmount;
            if (
              typeof info?.mint !== 'string' ||
              !Number.isInteger(balance?.decimals) ||
              typeof balance?.amount !== 'string' ||
              !/^\d+$/.test(balance.amount)
            ) {
              throw new Error('RPC returned an unreadable token account; inspection incomplete.');
            }
            return {
              mint: String(info.mint),
              programId: token.owner.toBase58(),
              amountUi: Number(balance.amount) / 10 ** Number(balance.decimals),
              decimals: Number(balance.decimals),
            };
          },
        );
        const inspection = inspectSeekerHoldingsFromAccounts(holdings, clusterName);
        return {
          connected: true,
          cluster: clusterName,
          address: addressBase58,
          solBalance: lamports / LAMPORTS_PER_SOL,
          hasSeekerGenesisToken: inspection.hasSeekerGenesisToken,
          sgtMintCount: inspection.sgtMintCount,
          skrBalance: inspection.skrBalance,
          checkedAt: new Date().toISOString(),
          note: inspection.note,
        };
      }),
    [account, addressBase58, cluster.selectedCluster.network, connection, run],
  );

  const signVerificationMessage = useCallback(
    (msg?: string) =>
      run(async () => {
        if (!account) throw new Error('Connect a wallet before signing.');
        const message =
          msg ??
          `SeekerPulse wallet verification\nAddress: ${addressBase58}\nIssued: ${new Date().toISOString()}`;
        const signatureBytes = await signMessages(new TextEncoder().encode(message));
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        return {
          message,
          signatureBytes,
          signatureHex: Array.from(signatureBytes, (b) => b.toString(16).padStart(2, '0')).join(''),
          signatureBase58: encodeBase58(signatureBytes),
        };
      }),
    [account, addressBase58, run, signMessages],
  );

  const sendSolWithMemo = useCallback(
    ({ recipient, solAmount, memo }: { recipient: string; solAmount: number; memo: string }) =>
      run(async () => {
        if (!account) throw new Error('Connect a wallet before sending SOL.');
        const lamports = Math.round(solAmount * LAMPORTS_PER_SOL);
        if (
          !Number.isSafeInteger(lamports) ||
          lamports <= 0 ||
          Math.abs(lamports / LAMPORTS_PER_SOL - solAmount) > 1e-12
        ) {
          throw new Error('Enter a positive SOL amount representable in whole lamports.');
        }
        const transfer = SystemProgram.transfer({
          fromPubkey: account.publicKey,
          toPubkey: new PublicKey(recipient.trim()),
          lamports,
        });
        const memoInstruction = new TransactionInstruction({
          programId: MEMO_PROGRAM_ID,
          keys: [],
          data: Buffer.from(memo, 'utf8'),
        });
        const { context, value } = await connection.getLatestBlockhashAndContext('confirmed');
        const tx = new VersionedTransaction(
          new TransactionMessage({
            payerKey: account.publicKey,
            recentBlockhash: value.blockhash,
            instructions: [transfer, memoInstruction],
          }).compileToV0Message(),
        );
        const signature = await signAndSendTransactions(tx, context.slot);
        let confirmation;
        try {
          confirmation = await connection.confirmTransaction({ ...value, signature }, 'confirmed');
        } catch {
          throw new Error(
            `Confirmation unknown for ${signature}. Check the explorer before sending again.`,
          );
        }
        if (confirmation.value.err) {
          throw new Error(`Transaction ${signature} failed: ${JSON.stringify(confirmation.value.err)}`);
        }
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        return { signature, explorerUrl: cluster.getExplorerUrl(`tx/${signature}`) };
      }),
    [account, cluster, connection, run, signAndSendTransactions],
  );

  return {
    ...cluster,
    account,
    accounts,
    connected: Boolean(account),
    addressBase58,
    isBusy: pending > 0,
    lastError,
    connectWallet,
    disconnectWallet,
    refreshOnchainProfile,
    signVerificationMessage,
    sendSolWithMemo,
  };
}
