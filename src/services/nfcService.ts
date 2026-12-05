import { Linking, NativeModules, Platform } from 'react-native';
import { encodeSolanaPayUri } from '@/src/engine/solanaPayParser';
import type { SolanaPayRequest } from '@/src/types/market';

export interface NfcCapability {
  supported: boolean;
  enabled: boolean;
  reason: string;
}

export interface NdefPreview {
  uri: string;
  ndefRecordHex: string;
  byteLength: number;
}

interface NativeNfcManagerLike {
  isSupported?: () => Promise<boolean>;
  isEnabled?: () => Promise<boolean>;
}

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const encoded = unescape(encodeURIComponent(input));
  const bytes = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i);
  }
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}

function resolveNdefUriPrefix(uri: string): { prefixCode: number; body: string } {
  if (uri.startsWith('https://www.')) {
    return { prefixCode: 0x02, body: uri.slice('https://www.'.length) };
  }
  if (uri.startsWith('http://www.')) {
    return { prefixCode: 0x01, body: uri.slice('http://www.'.length) };
  }
  if (uri.startsWith('https://')) {
    return { prefixCode: 0x04, body: uri.slice('https://'.length) };
  }
  if (uri.startsWith('http://')) {
    return { prefixCode: 0x03, body: uri.slice('http://'.length) };
  }
  return { prefixCode: 0x00, body: uri };
}

/**
 * Checks Android NFC hardware availability without assuming native NFC modules exist on emulators or Expo Go.
 */
export async function getNfcCapability(): Promise<NfcCapability> {
  if (Platform.OS !== 'android') {
    return {
      supported: false,
      enabled: false,
      reason: 'NFC hardware tap-to-pay is Android-only — use NDEF URI preview or QR scanner',
    };
  }

  const nfcModule = (NativeModules.NfcManager ??
    NativeModules.SeekerNfcModule) as NativeNfcManagerLike | undefined;

  if (!nfcModule || typeof nfcModule.isSupported !== 'function') {
    return {
      supported: false,
      enabled: false,
      reason: 'NFC hardware unavailable on emulator — use NDEF URI preview or physical Seeker device',
    };
  }

  try {
    const supported = Boolean(await nfcModule.isSupported());
    if (!supported) {
      return {
        supported: false,
        enabled: false,
        reason: 'NFC hardware unavailable on emulator — use NDEF URI preview or physical Seeker device',
      };
    }

    const enabled =
      typeof nfcModule.isEnabled === 'function' ? Boolean(await nfcModule.isEnabled()) : true;
    if (!enabled) {
      return {
        supported: true,
        enabled: false,
        reason: 'Android NFC radio is turned off — enable NFC in system settings or use NDEF URI preview',
      };
    }

    return {
      supported: true,
      enabled: true,
      reason: 'Android NFC radio ready for Solana Pay NDEF tap-to-pay',
    };
  } catch {
    return {
      supported: false,
      enabled: false,
      reason: 'NFC hardware unavailable on emulator — use NDEF URI preview or physical Seeker device',
    };
  }
}

/**
 * Checks whether Android/device can handle a `solana:` URI intent via system handler.
 */
export async function canOpenSolanaUriIntent(uri: string): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return await Linking.canOpenURL(uri);
  } catch {
    return false;
  }
}

/**
 * Builds a canonical Solana Pay URI and encodes an NFC Forum NDEF Well-Known Type 'U' record payload.
 */
export function buildSolanaPayNdefPreview(
  req: Omit<SolanaPayRequest, 'kind' | 'raw'>,
): NdefPreview {
  const uri = encodeSolanaPayUri(req);
  const { prefixCode, body } = resolveNdefUriPrefix(uri);
  const bodyBytes = encodeUtf8Bytes(body);
  const payloadLength = 1 + bodyBytes.length;

  let recordBytes: Uint8Array;
  if (payloadLength <= 255) {
    // NDEF Short Record: MB=1, ME=1, CF=0, SR=1, IL=0, TNF=0x01 (Well-Known) => 0xD1
    recordBytes = new Uint8Array(4 + payloadLength);
    recordBytes[0] = 0xd1;
    recordBytes[1] = 0x01; // Type length: 1 byte ('U')
    recordBytes[2] = payloadLength;
    recordBytes[3] = 0x55; // 'U'
    recordBytes[4] = prefixCode;
    recordBytes.set(bodyBytes, 5);
  } else {
    // NDEF Standard Record (SR=0 => 0xC1) with 4-byte big-endian payload length
    recordBytes = new Uint8Array(7 + payloadLength);
    recordBytes[0] = 0xc1;
    recordBytes[1] = 0x01;
    recordBytes[2] = (payloadLength >>> 24) & 0xff;
    recordBytes[3] = (payloadLength >>> 16) & 0xff;
    recordBytes[4] = (payloadLength >>> 8) & 0xff;
    recordBytes[5] = payloadLength & 0xff;
    recordBytes[6] = 0x55;
    recordBytes[7] = prefixCode;
    recordBytes.set(bodyBytes, 8);
  }

  return {
    uri,
    ndefRecordHex: toHex(recordBytes),
    byteLength: recordBytes.length,
  };
}
