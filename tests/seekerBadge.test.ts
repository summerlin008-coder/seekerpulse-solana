import { describe, expect, it } from 'vitest';
import {
  inspectSeekerHoldingsFromAccounts,
  SGT_GROUP_AUTHORITY,
  SKR_MINT,
  TOKEN_2022_PROGRAM_ID,
} from '@/src/engine/seekerBadge';

describe('seekerBadge', () => {
  it('returns honest empty status with mainnet verification note when no accounts exist', () => {
    const res = inspectSeekerHoldingsFromAccounts([], 'devnet');
    expect(res.hasSeekerGenesisToken).toBe(false);
    expect(res.sgtMintCount).toBe(0);
    expect(res.skrBalance).toBeNull();
    expect(res.note.toLowerCase()).toContain('mainnet');
  });

  it('detects Token-2022 Seeker Genesis Token NFTs and SKR balance accurately', () => {
    const res = inspectSeekerHoldingsFromAccounts(
      [
        {
          mint: 'SgtMint1111111111111111111111111111111111111',
          programId: TOKEN_2022_PROGRAM_ID,
          amountUi: 1,
          decimals: 0,
          groupAddress: SGT_GROUP_AUTHORITY,
          name: 'Seeker Genesis Token #1042',
          symbol: 'SGT',
        },
        {
          mint: SKR_MINT,
          programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          amountUi: 1250.5,
          decimals: 6,
          symbol: 'SKR',
        },
      ],
      'mainnet-beta',
    );

    expect(res.hasSeekerGenesisToken).toBe(true);
    expect(res.sgtMintCount).toBe(1);
    expect(res.sgtMints).toEqual(['SgtMint1111111111111111111111111111111111111']);
    expect(res.skrBalance).toBe(1250.5);
    expect(res.note).toContain('mainnet-beta');
  });

  it('ignores zero-balance closed/transferred SGT accounts and non-Token-2022 NFTs', () => {
    const res = inspectSeekerHoldingsFromAccounts(
      [
        {
          mint: 'EmptySgtMint11111111111111111111111111111111',
          programId: TOKEN_2022_PROGRAM_ID,
          amountUi: 0,
          decimals: 0,
          groupAddress: SGT_GROUP_AUTHORITY,
        },
        {
          mint: 'RegularSplNft1111111111111111111111111111111',
          programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          amountUi: 1,
          decimals: 0,
        },
        {
          mint: 'OtherToken2022Fungible1111111111111111111111',
          programId: TOKEN_2022_PROGRAM_ID,
          amountUi: 100,
          decimals: 6,
          symbol: 'PYUSD',
        },
      ],
      'mainnet-beta',
    );

    expect(res.hasSeekerGenesisToken).toBe(false);
    expect(res.sgtMintCount).toBe(0);
    expect(res.skrBalance).toBeNull();
  });
});
