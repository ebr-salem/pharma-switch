import type { PinVerifier, SyncOperation } from '../entities/types.js';

/**
 * Pure TypeScript SHA-256 / HMAC-SHA256 / PBKDF2-SHA256 implementation.
 * Zero external dependencies and works identically in Node, Vitest, HTTPS,
 * and plain HTTP LAN environments where Web Crypto (`crypto.subtle`) is unavailable.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0) {
    throw new Error('Invalid hex string length');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8ToBytes(input) : input;
  return bytesToHex(sha256Bytes(bytes));
}

export function hmacSha256Bytes(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256Bytes(key) : key;
  const kPad = new Uint8Array(blockSize);
  kPad.set(k);

  const inner = new Uint8Array(blockSize + message.length);
  const outer = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = kPad[i] ^ 0x36;
    outer[i] = kPad[i] ^ 0x5c;
  }
  inner.set(message, blockSize);
  const innerHash = sha256Bytes(inner);
  outer.set(innerHash, blockSize);
  return sha256Bytes(outer);
}

export function hmacSha256Hex(key: string | Uint8Array, message: string | Uint8Array): string {
  const keyBytes = typeof key === 'string' ? utf8ToBytes(key) : key;
  const msgBytes = typeof message === 'string' ? utf8ToBytes(message) : message;
  return bytesToHex(hmacSha256Bytes(keyBytes, msgBytes));
}

export const DEFAULT_PIN_PBKDF2_ITERATIONS = 4000;

export function pbkdf2Sha256Hex(
  secret: string,
  saltHex: string,
  iterations = DEFAULT_PIN_PBKDF2_ITERATIONS,
  keyLenBytes = 32
): string {
  const passwordBytes = utf8ToBytes(secret);
  const saltBytes = hexToBytes(saltHex);
  const hashLen = 32;
  const blockCount = Math.ceil(keyLenBytes / hashLen);
  const derived = new Uint8Array(blockCount * hashLen);

  const saltWithIndex = new Uint8Array(saltBytes.length + 4);
  saltWithIndex.set(saltBytes);
  const idxView = new DataView(saltWithIndex.buffer);

  for (let block = 1; block <= blockCount; block += 1) {
    idxView.setUint32(saltBytes.length, block, false);
    let u = hmacSha256Bytes(passwordBytes, saltWithIndex);
    const t = new Uint8Array(u);
    for (let iter = 1; iter < iterations; iter += 1) {
      u = hmacSha256Bytes(passwordBytes, u);
      for (let j = 0; j < hashLen; j += 1) {
        t[j] ^= u[j];
      }
    }
    derived.set(t, (block - 1) * hashLen);
  }

  return bytesToHex(derived.slice(0, keyLenBytes));
}

const WEAK_PINS: ReadonlySet<string> = new Set([
  '0000',
  '1111',
  '2222',
  '3333',
  '4444',
  '5555',
  '6666',
  '7777',
  '8888',
  '9999',
  '000000',
  '111111',
  '1234',
  '12345',
  '123456',
  '4321',
  '654321',
]);

export function validatePinFormat(pin: string): {
  valid: boolean;
  reasonAr?: string;
  reasonEn?: string;
} {
  const clean = pin.trim();
  if (!/^\d{4,6}$/.test(clean)) {
    return {
      valid: false,
      reasonAr: 'يجب أن يتكون رمز الـ PIN من 4 إلى 6 أرقام فقط.',
      reasonEn: 'PIN must consist of 4 to 6 digits only.',
    };
  }
  if (WEAK_PINS.has(clean)) {
    return {
      valid: false,
      reasonAr: 'رمز الـ PIN سهل التخمين. يرجى اختيار رمز أقوى.',
      reasonEn: 'This PIN is too easy to guess. Please choose a stronger PIN.',
    };
  }
  return { valid: true };
}

function generateRandomSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLen; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/**
 * Produces an offline-safe PBKDF2-SHA256 PIN verifier and a separate server-side `proofKey`.
 * Note: `pinVerifier.hash` stores `sha256(proofKey)`, never `proofKey` itself, so someone reading
 * local IndexedDB cannot forge offline `actorProof` signatures.
 */
export function createPinVerifier(
  pin: string,
  saltHex?: string,
  iterations = DEFAULT_PIN_PBKDF2_ITERATIONS
): { pinVerifier: PinVerifier; proofKey: string } {
  const cleanSalt = saltHex ?? generateRandomSaltHex(16);
  const proofKey = pbkdf2Sha256Hex(pin.trim(), cleanSalt, iterations, 32);
  const pinVerifier: PinVerifier = {
    algo: 'PBKDF2-SHA256',
    iterations,
    salt: cleanSalt,
    hash: sha256Hex(proofKey),
  };
  return { pinVerifier, proofKey };
}

export function verifyPinAgainstVerifier(
  pin: string,
  verifier: PinVerifier | undefined | null
): { valid: boolean; proofKey?: string } {
  if (!verifier || verifier.algo !== 'PBKDF2-SHA256' || !verifier.salt || !verifier.hash) {
    return { valid: false };
  }
  const candidateProofKey = pbkdf2Sha256Hex(pin.trim(), verifier.salt, verifier.iterations, 32);
  const candidateHash = sha256Hex(candidateProofKey);
  if (constantTimeEqualStrings(candidateHash, verifier.hash)) {
    return { valid: true, proofKey: candidateProofKey };
  }
  return { valid: false };
}

function buildSyncOpProofMessage(
  op: Pick<SyncOperation, 'id' | 'pharmacyId' | 'type' | 'userId' | 'clientTimestamp'>
): string {
  return `${op.id}:${op.pharmacyId}:${op.type}:${op.userId}:${op.clientTimestamp}`;
}

export function signSyncOperationActorProof(
  proofKey: string,
  op: Pick<SyncOperation, 'id' | 'pharmacyId' | 'type' | 'userId' | 'clientTimestamp'>
): string {
  return hmacSha256Hex(proofKey, buildSyncOpProofMessage(op));
}

export function verifySyncOperationActorProof(
  proofKey: string,
  op: Pick<SyncOperation, 'id' | 'pharmacyId' | 'type' | 'userId' | 'clientTimestamp' | 'actorProof'>
): boolean {
  if (!op.actorProof || typeof op.actorProof !== 'string') return false;
  const expected = signSyncOperationActorProof(proofKey, op);
  return constantTimeEqualStrings(op.actorProof.trim().toLowerCase(), expected.toLowerCase());
}
