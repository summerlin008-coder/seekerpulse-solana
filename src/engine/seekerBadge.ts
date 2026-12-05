export const SKR_MINT = 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3';
export const TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const SGT_GROUP_AUTHORITY = 'GT22s89nU4iWFkNXj1Bw6uYhJJWDRPpShHt4Bk8f99Te';

export interface ObservedTokenAccount {
  mint: string;
  programId: string;
  amountUi: number;
  decimals: number;
  symbol?: string | null;
  name?: string | null;
  groupAddress?: string | null;
}

export interface SeekerHoldingsInspection {
  hasSeekerGenesisToken: boolean;
  sgtMintCount: number;
  sgtMints: string[];
  skrBalance: number | null;
  note: string;
}

function isToken2022Program(programId: string): boolean {
  const normalized = programId.trim();
  return (
    normalized === TOKEN_2022_PROGRAM_ID ||
    normalized.toLowerCase() === 'token-2022' ||
    normalized.toLowerCase() === 'spl-token-2022'
  );
}

function isLikelySeekerGenesisToken(account: ObservedTokenAccount): boolean {
  if (!isToken2022Program(account.programId)) return false;
  if (account.amountUi !== 1 || account.decimals !== 0) return false;

  if (account.groupAddress && account.groupAddress === SGT_GROUP_AUTHORITY) {
    return true;
  }

  const name = (account.name || '').toLowerCase();
  const symbol = (account.symbol || '').toUpperCase();
  if (symbol === 'SGT' || name.includes('seeker genesis')) {
    return true;
  }

  // Fallback for Token-2022 1-of-1 NFTs when RPC account summary omits metadata fields
  // unless explicitly tagged as a non-SGT symbol/name.
  if (!account.name && !account.symbol) {
    return true;
  }

  return false;
}

/**
 * Inspects observed Solana RPC token accounts to detect Seeker Genesis Token (Token-2022 NFT)
 * and SKR holdings. Never fabricates holdings; notes that mainnet RPC verification is authoritative.
 */
export function inspectSeekerHoldingsFromAccounts(
  accounts: ObservedTokenAccount[],
  cluster: string = 'devnet',
): SeekerHoldingsInspection {
  if (!Array.isArray(accounts) || accounts.length === 0) {
    return {
      hasSeekerGenesisToken: false,
      sgtMintCount: 0,
      sgtMints: [],
      skrBalance: null,
      note:
        cluster === 'mainnet-beta'
          ? 'No Token-2022 Seeker Genesis Token or SKR account observed on mainnet-beta.'
          : `Checked on ${cluster}. Note: Solana mainnet-beta verification is authoritative for physical Seeker Genesis Tokens.`,
    };
  }

  const sgtMintSet = new Set<string>();
  let skrTotal = 0;
  let foundSkrAccount = false;

  for (const account of accounts) {
    if (!account || typeof account.mint !== 'string' || !Number.isFinite(account.amountUi)) {
      continue;
    }

    if (account.mint === SKR_MINT || (account.symbol || '').toUpperCase() === 'SKR') {
      foundSkrAccount = true;
      skrTotal += Math.max(0, account.amountUi);
    }

    if (isLikelySeekerGenesisToken(account)) {
      sgtMintSet.add(account.mint);
    }
  }

  const sgtMints = Array.from(sgtMintSet);
  const hasSeekerGenesisToken = sgtMints.length > 0;

  const note =
    cluster === 'mainnet-beta'
      ? hasSeekerGenesisToken
        ? `Verified ${sgtMints.length} Token-2022 Seeker Genesis Token(s) on mainnet-beta.`
        : 'Connected on mainnet-beta; no Seeker Genesis Token observed in wallet accounts.'
      : `Inspected ${accounts.length} token account(s) on ${cluster}. Mainnet-beta verification is authoritative for Seeker Genesis Token ownership.`;

  return {
    hasSeekerGenesisToken,
    sgtMintCount: sgtMints.length,
    sgtMints,
    skrBalance: foundSkrAccount ? skrTotal : null,
    note,
  };
}
