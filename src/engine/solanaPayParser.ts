import type { SolanaPayRequest } from '@/src/types/market';

const BASE58_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const NDEF_URI_PREFIXES: Record<number, string> = {
  0x00: '',
  0x01: 'http://www.',
  0x02: 'https://www.',
  0x03: 'http://',
  0x04: 'https://',
  0x05: 'tel:',
  0x06: 'mailto:',
};

/**
 * Validates whether a string is a syntactically valid Base58 Solana public key (32-44 chars).
 */
export function isValidSolanaAddress(value: string): boolean {
  return typeof value === 'string' && BASE58_ADDRESS_RE.test(value.trim());
}

/**
 * Parses either a bare Solana public key or a `solana:` Solana Pay URI into a normalized request.
 * Returns `null` when the input is empty, invalid Base58, or carries malformed numeric/token fields.
 */
export function parseSolanaInput(input: string): SolanaPayRequest | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (isValidSolanaAddress(trimmed)) {
    return {
      kind: 'address',
      recipient: trimmed,
      raw: trimmed,
    };
  }

  if (!trimmed.toLowerCase().startsWith('solana:')) {
    return null;
  }

  const afterScheme = trimmed.slice('solana:'.length);
  const qIndex = afterScheme.indexOf('?');
  const recipientPart = (qIndex === -1 ? afterScheme : afterScheme.slice(0, qIndex)).trim();
  const queryPart = qIndex === -1 ? '' : afterScheme.slice(qIndex + 1);

  if (!isValidSolanaAddress(recipientPart)) {
    return null;
  }

  const params = new URLSearchParams(queryPart);
  const result: SolanaPayRequest = {
    kind: 'solana_pay',
    recipient: recipientPart,
    raw: trimmed,
  };

  const amountStr = params.get('amount');
  if (amountStr !== null && amountStr !== '') {
    const parsedAmount = Number(amountStr);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return null;
    }
    result.amount = parsedAmount;
  }

  const splToken = params.get('spl-token');
  if (splToken !== null && splToken !== '') {
    if (!isValidSolanaAddress(splToken)) {
      return null;
    }
    result.splToken = splToken.trim();
  }

  const refs = params.getAll('reference').filter((r) => r !== '');
  if (refs.length > 0) {
    for (const ref of refs) {
      if (!isValidSolanaAddress(ref)) {
        return null;
      }
    }
    result.reference = refs;
  }

  const label = params.get('label');
  if (label) result.label = label;

  const message = params.get('message');
  if (message) result.message = message;

  const memo = params.get('memo');
  if (memo) result.memo = memo;

  return result;
}

/**
 * Encodes a Solana Pay transfer request into a spec-compliant `solana:<recipient>?...` URI.
 */
export function encodeSolanaPayUri(
  req: Omit<SolanaPayRequest, 'kind' | 'raw'>,
): string {
  const recipient = req.recipient.trim();
  if (!isValidSolanaAddress(recipient)) {
    throw new Error('Invalid Solana recipient address.');
  }

  const params = new URLSearchParams();
  if (req.amount !== undefined) {
    if (!Number.isFinite(req.amount) || req.amount <= 0) {
      throw new Error('Solana Pay amount must be a positive finite number.');
    }
    params.set('amount', String(req.amount));
  }
  if (req.splToken) {
    if (!isValidSolanaAddress(req.splToken)) {
      throw new Error('Invalid SPL token mint address.');
    }
    params.set('spl-token', req.splToken.trim());
  }
  if (req.reference && req.reference.length > 0) {
    for (const ref of req.reference) {
      if (!isValidSolanaAddress(ref)) {
        throw new Error('Invalid Solana Pay reference public key.');
      }
      params.append('reference', ref.trim());
    }
  }
  if (req.label) params.set('label', req.label);
  if (req.message) params.set('message', req.message);
  if (req.memo) params.set('memo', req.memo);

  const query = params.toString();
  return query ? `solana:${recipient}?${query}` : `solana:${recipient}`;
}

/**
 * Decodes NFC Forum NDEF URI record payload bytes (or raw UTF-8 `solana:` URI bytes) into a string.
 * Returns `null` if bytes are empty or cannot be decoded into a non-empty URI.
 */
export function decodeNdefUriBytes(bytes: Uint8Array): string | null {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return null;
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const rawUtf8 = decoder.decode(bytes).replace(/\0+$/g, '').trim();
  if (rawUtf8.toLowerCase().startsWith('solana:') || isValidSolanaAddress(rawUtf8)) {
    return rawUtf8;
  }

  const prefixCode = bytes[0];
  if (prefixCode in NDEF_URI_PREFIXES) {
    const body = decoder.decode(bytes.subarray(1)).replace(/\0+$/g, '').trim();
    if (!body) return null;
    return `${NDEF_URI_PREFIXES[prefixCode]}${body}`;
  }

  return rawUtf8 || null;
}

export const KNOWN_SOLANA_TOKEN_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // WSOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', // JUP
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', // BONK
  'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', // WIF
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', // PYTH
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', // JTO
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', // RAY
  'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE', // ORCA
  'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', // SKR
]);

export type ScanTargetClassification = {
  mode: 'pay_sol' | 'unsupported_spl_pay' | 'inspect_mint';
  reason: string;
};

/**
 * Separates read-only SPL mint inspection from executable MWA native SOL payment targets
 * so token mint addresses are never mistaken for SOL transfer recipients.
 */
export function classifySolanaScanTarget(
  req: SolanaPayRequest,
  knownTokenMints: ReadonlySet<string> = KNOWN_SOLANA_TOKEN_MINTS,
): ScanTargetClassification {
  if (req.splToken) {
    return {
      mode: 'unsupported_spl_pay',
      reason:
        'SPL token transfer requests are quoted read-only; MWA execution supports native SOL + Memo transfers only.',
    };
  }

  if (req.kind === 'address') {
    const isKnownMint = knownTokenMints.has(req.recipient);
    return {
      mode: 'inspect_mint',
      reason: isKnownMint
        ? 'Recognized SPL token mint address — showing read-only CoinGecko telemetry and liquidity safety (not a payment recipient).'
        : 'Bare Solana public key scanned — locked to read-only mint/account inspection. Use a `solana:` URI with `?amount=` to initiate an MWA SOL transfer.',
    };
  }

  if (req.kind === 'solana_pay' && knownTokenMints.has(req.recipient)) {
    return {
      mode: 'inspect_mint',
      reason:
        'URI points to a token mint address rather than a merchant wallet — locked to read-only inspection to prevent misdirected transfers.',
    };
  }

  return {
    mode: 'pay_sol',
    reason: 'Verified native SOL payment target with live CoinGecko USD conversion.',
  };
}
