// Small crypto helpers on top of WebCrypto (available in Workers and Node 20+).

/** Random URL-safe token (hex), `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return toHex(buf);
}

export function toHex(buf: ArrayBuffer | Uint8Array): string {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let out = "";
  for (const b of arr) out += b.toString(16).padStart(2, "0");
  return out;
}

/** Compare two strings without leaking where they differ (timing-safe for equal lengths). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** HMAC-SHA256; a string key is used as its UTF-8 bytes. */
export async function hmacSha256(key: string | ArrayBuffer, data: string): Promise<ArrayBuffer> {
  const keyBytes = typeof key === "string" ? new TextEncoder().encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(data));
}

/**
 * ECDSA signature: ASN.1 DER (what plata by mono sends) → raw r‖s, 32 + 32 bytes (what WebCrypto's P-256 verify wants).
 * DER is `30 len 02 lenR R 02 lenS S`; R and S are signed integers, so they may have a leading zero byte or be shorter
 * than 32 bytes. Anything else → null: the signature is simply not valid.
 */
export function derToRawEcdsa(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) return null;
  const out = new Uint8Array(64);
  let pos = 2;
  for (const end of [32, 64]) {
    const len = der[pos + 1];
    if (der[pos] !== 0x02 || !len || pos + 2 + len > der.length) return null;
    let int = der.subarray(pos + 2, pos + 2 + len);
    while (int.length > 1 && int[0] === 0) int = int.subarray(1);
    if (int.length > 32) return null;
    out.set(int, end - int.length);
    pos += 2 + len;
  }
  return pos === der.length ? out : null;
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
