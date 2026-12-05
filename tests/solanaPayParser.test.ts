import { describe, expect, it } from 'vitest';
import {
  classifySolanaScanTarget,
  decodeNdefUriBytes,
  encodeSolanaPayUri,
  isValidSolanaAddress,
  parseSolanaInput,
} from '@/src/engine/solanaPayParser';

const VALID_RECIPIENT = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const VALID_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const VALID_REFERENCE = 'So11111111111111111111111111111111111111112';

describe('solanaPayParser', () => {
  it('validates canonical Base58 Solana addresses and rejects invalid strings', () => {
    expect(isValidSolanaAddress(VALID_RECIPIENT)).toBe(true);
    expect(isValidSolanaAddress('too-short')).toBe(false);
    expect(isValidSolanaAddress('0OIl'.repeat(9))).toBe(false); // disallowed Base58 chars
    expect(isValidSolanaAddress('')).toBe(false);
  });

  it('parses a bare Solana public key into address request', () => {
    const parsed = parseSolanaInput(`  ${VALID_RECIPIENT}  `);
    expect(parsed).toEqual({
      kind: 'address',
      recipient: VALID_RECIPIENT,
      raw: VALID_RECIPIENT,
    });
  });

  it('parses a full Solana Pay URI with amount, spl-token, reference, label, message, and memo', () => {
    const uri = `solana:${VALID_RECIPIENT}?amount=1.25&spl-token=${VALID_USDC_MINT}&reference=${VALID_REFERENCE}&label=Seeker+Cafe&message=Espresso&memo=order-42`;
    const parsed = parseSolanaInput(uri);
    expect(parsed).not.toBeNull();
    expect(parsed?.kind).toBe('solana_pay');
    expect(parsed?.recipient).toBe(VALID_RECIPIENT);
    expect(parsed?.amount).toBe(1.25);
    expect(parsed?.splToken).toBe(VALID_USDC_MINT);
    expect(parsed?.reference).toEqual([VALID_REFERENCE]);
    expect(parsed?.label).toBe('Seeker Cafe');
    expect(parsed?.message).toBe('Espresso');
    expect(parsed?.memo).toBe('order-42');
  });

  it('rejects malformed Solana Pay URIs (invalid recipient, negative/NaN amount, invalid spl-token)', () => {
    expect(parseSolanaInput('solana:not-a-valid-pubkey?amount=1')).toBeNull();
    expect(parseSolanaInput(`solana:${VALID_RECIPIENT}?amount=-5`)).toBeNull();
    expect(parseSolanaInput(`solana:${VALID_RECIPIENT}?amount=NaN`)).toBeNull();
    expect(parseSolanaInput(`solana:${VALID_RECIPIENT}?spl-token=bad_mint`)).toBeNull();
    expect(parseSolanaInput(`solana:${VALID_RECIPIENT}?reference=bad_ref`)).toBeNull();
    expect(parseSolanaInput('https://example.com')).toBeNull();
  });

  it('round-trips encodeSolanaPayUri through parseSolanaInput', () => {
    const encoded = encodeSolanaPayUri({
      recipient: VALID_RECIPIENT,
      amount: 0.5,
      splToken: VALID_USDC_MINT,
      reference: [VALID_REFERENCE],
      label: 'PulseMerchant',
      memo: 'ref-1',
    });
    const decoded = parseSolanaInput(encoded);
    expect(decoded?.kind).toBe('solana_pay');
    expect(decoded?.recipient).toBe(VALID_RECIPIENT);
    expect(decoded?.amount).toBe(0.5);
    expect(decoded?.splToken).toBe(VALID_USDC_MINT);
    expect(decoded?.reference).toEqual([VALID_REFERENCE]);
    expect(decoded?.label).toBe('PulseMerchant');
    expect(decoded?.memo).toBe('ref-1');
  });

  it('decodes NDEF URI bytes both with prefix byte and raw UTF-8 solana: payload', () => {
    const rawUri = `solana:${VALID_RECIPIENT}?amount=2`;
    const rawBytes = new TextEncoder().encode(rawUri);
    expect(decodeNdefUriBytes(rawBytes)).toBe(rawUri);

    const ndefWithPrefix = new Uint8Array([0x00, ...rawBytes]);
    expect(decodeNdefUriBytes(ndefWithPrefix)).toBe(rawUri);

    const httpsBytes = new Uint8Array([0x04, ...new TextEncoder().encode('solanapay.com')]);
    expect(decodeNdefUriBytes(httpsBytes)).toBe('https://solanapay.com');

    expect(decodeNdefUriBytes(new Uint8Array([]))).toBeNull();
  });

  it('separates bare token mint inspection from native SOL payments and blocks spl-token execution', () => {
    const jupMintReq = parseSolanaInput('JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN')!;
    expect(classifySolanaScanTarget(jupMintReq).mode).toBe('inspect_mint');

    const splPayReq = parseSolanaInput(
      `solana:${VALID_RECIPIENT}?amount=5&spl-token=${VALID_USDC_MINT}`,
    )!;
    expect(classifySolanaScanTarget(splPayReq).mode).toBe('unsupported_spl_pay');

    const unindexedMintReq = parseSolanaInput(VALID_RECIPIENT)!;
    expect(classifySolanaScanTarget(unindexedMintReq).mode).toBe('inspect_mint');

    const nativeSolPayReq = parseSolanaInput(`solana:${VALID_RECIPIENT}?amount=0.05&memo=ok`)!;
    expect(classifySolanaScanTarget(nativeSolPayReq).mode).toBe('pay_sol');
  });
});
