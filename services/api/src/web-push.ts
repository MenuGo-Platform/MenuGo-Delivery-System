export type BrowserPushSubscription = { endpoint: string; p256dh: string; auth: string };

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

const encoder = new TextEncoder();

function assertTrustedPushEndpoint(endpoint: string): void {
  const url = new URL(endpoint);
  const host = url.hostname.toLowerCase();
  const trusted = host === 'fcm.googleapis.com'
    || host === 'updates.push.services.mozilla.com'
    || host === 'push.services.mozilla.com'
    || host === 'web.push.apple.com'
    || (host.endsWith('.notify.windows.com') && /^[a-z0-9-]+\.notify\.windows\.com$/.test(host));
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !trusted) {
    throw new Error('web_push_endpoint_host_not_allowed');
  }
}

function decodeBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeBase64Url(value: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < value.length; index += 1) binary += String.fromCharCode(value[index]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

async function hkdfExpand(prk: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const blocks: Uint8Array[] = [];
  let previous: Uint8Array = new Uint8Array(0);
  let produced = 0;
  let counter = 1;
  while (produced < length) {
    previous = await hmacSha256(prk, concatBytes(previous, info, new Uint8Array([counter])));
    blocks.push(previous);
    produced += previous.length;
    counter += 1;
  }
  return concatBytes(...blocks).slice(0, length);
}

async function hkdfExtract(salt: Uint8Array, inputKeyMaterial: Uint8Array): Promise<Uint8Array> {
  return hmacSha256(salt, inputKeyMaterial);
}

function vapidJwk(config: VapidConfig): JsonWebKey {
  const publicRaw = decodeBase64Url(config.publicKey);
  if (publicRaw.length !== 65 || publicRaw[0] !== 4) throw new Error('web_push_vapid_public_key_invalid');
  const privateRaw = decodeBase64Url(config.privateKey);
  if (privateRaw.length !== 32) throw new Error('web_push_vapid_private_key_invalid');
  return {
    kty: 'EC', crv: 'P-256',
    x: encodeBase64Url(publicRaw.slice(1, 33)),
    y: encodeBase64Url(publicRaw.slice(33, 65)),
    d: encodeBase64Url(privateRaw),
    ext: true,
  };
}

async function createVapidAuthorization(endpoint: string, config: VapidConfig): Promise<string> {
  const audience = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = encodeBase64Url(encoder.encode(JSON.stringify({ aud: audience, exp: now + 12 * 60 * 60, sub: config.subject })));
  const unsigned = `${header}.${payload}`;
  // Cloudflare's Workers type definitions omit the Web Crypto JWK overload; the runtime API accepts a JsonWebKey here.
  const importJwk = crypto.subtle.importKey.bind(crypto.subtle) as unknown as (
    format: 'jwk',
    keyData: JsonWebKey,
    algorithm: { name: string; namedCurve?: string },
    extractable: boolean,
    keyUsages: string[],
  ) => Promise<CryptoKey>;
  const key = await importJwk('jwk', vapidJwk(config), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned)));
  return `vapid t=${unsigned}.${encodeBase64Url(signature)}, k=${config.publicKey}`;
}

async function encryptWebPushPayload(subscription: BrowserPushSubscription, payload: Uint8Array): Promise<Uint8Array> {
  const receiverPublic = decodeBase64Url(subscription.p256dh);
  const authSecret = decodeBase64Url(subscription.auth);
  if (receiverPublic.length !== 65 || receiverPublic[0] !== 4 || authSecret.length !== 16) {
    throw new Error('web_push_subscription_keys_invalid');
  }
  const receiverKey = await crypto.subtle.importKey('raw', receiverPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const senderKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  // ECDH generateKey returns a key pair at runtime; narrow the union in the Workers type definitions.
  const senderKeyPair = senderKeys as CryptoKeyPair;
  const senderPublicBuffer = await crypto.subtle.exportKey('raw', senderKeyPair.publicKey) as ArrayBuffer;
  const senderPublic = new Uint8Array(senderPublicBuffer);
  // Web Crypto's ECDH deriveBits parameter is named `public`; adapt the older Workers type signature.
  const deriveEcdhBits = crypto.subtle.deriveBits.bind(crypto.subtle) as unknown as (
    algorithm: { name: 'ECDH'; public: CryptoKey },
    baseKey: CryptoKey,
    length: number,
  ) => Promise<ArrayBuffer>;
  const sharedSecret = new Uint8Array(await deriveEcdhBits({ name: 'ECDH', public: receiverKey }, senderKeyPair.privateKey, 256));

  // RFC 8291: derive IKM from the auth secret and ECDH shared secret.
  const authPrk = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(encoder.encode('WebPush: info\0'), receiverPublic, senderPublic);
  const inputKeyMaterial = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, inputKeyMaterial);
  const cek = await hkdfExpand(prk, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, encoder.encode('Content-Encoding: nonce\0'), 12);

  // A single aes128gcm record ends with the 0x02 final-record delimiter.
  const plaintext = concatBytes(payload, new Uint8Array([2]));
  if (plaintext.length > 3993) throw new Error('web_push_payload_too_large');
  const contentKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, contentKey, plaintext));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  const keyLength = new Uint8Array([senderPublic.length]);
  return concatBytes(salt, recordSize, keyLength, senderPublic, ciphertext);
}

export async function sendBrowserWebPush(
  subscription: BrowserPushSubscription,
  payload: Record<string, unknown>,
  config: VapidConfig,
): Promise<{ ok: boolean; status: number; messageId?: string; expired?: boolean }> {
  assertTrustedPushEndpoint(subscription.endpoint);
  const body = encoder.encode(JSON.stringify(payload));
  const encrypted = await encryptWebPushPayload(subscription, body);
  const authorization = await createVapidAuthorization(subscription.endpoint, config);
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      authorization,
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '86400',
      urgency: 'normal',
    },
    body: encrypted,
    signal: AbortSignal.timeout(12000),
  });
  try { await response.body?.cancel(); } catch { /* Best effort. */ }
  return {
    ok: response.status === 201 || response.status === 202,
    status: response.status,
    messageId: response.headers.get('location') ?? undefined,
    expired: response.status === 404 || response.status === 410,
  };
}
