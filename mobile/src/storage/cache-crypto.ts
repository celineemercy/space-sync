import { gcm } from "@noble/ciphers/aes.js";
import {
  bytesToHex,
  bytesToUtf8,
  hexToBytes,
  utf8ToBytes,
} from "@noble/ciphers/utils.js";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

const CACHE_KEY_NAME = "space-sync.cache-key.v1";
const ENCRYPTED_PREFIX = "enc:v1:";
const KEY_LENGTH_BYTES = 32;
const NONCE_LENGTH_BYTES = 12;

let cachedKey: Uint8Array | null = null;
let keyInitPromise: Promise<Uint8Array> | null = null;

function secureStoreOptions(): SecureStore.SecureStoreOptions | undefined {
  const accessibility = SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY;
  return accessibility !== undefined ? { keychainAccessible: accessibility } : undefined;
}

function parseHexKey(value: string | null | undefined): Uint8Array | null {
  if (!value || value.length !== KEY_LENGTH_BYTES * 2 || !/^[0-9a-f]+$/i.test(value)) {
    return null;
  }
  try {
    const bytes = hexToBytes(value);
    return bytes.length === KEY_LENGTH_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

export async function getOrCreateCacheEncryptionKey(): Promise<Uint8Array> {
  if (cachedKey) return cachedKey;
  if (keyInitPromise) return keyInitPromise;
  keyInitPromise = (async () => {
    const stored = await SecureStore.getItemAsync(CACHE_KEY_NAME);
    const existing = parseHexKey(stored);
    if (existing) {
      cachedKey = existing;
      return existing;
    }
    const generated = Crypto.getRandomBytes(KEY_LENGTH_BYTES);
    const options = secureStoreOptions();
    if (options) {
      await SecureStore.setItemAsync(CACHE_KEY_NAME, bytesToHex(generated), options);
    } else {
      await SecureStore.setItemAsync(CACHE_KEY_NAME, bytesToHex(generated));
    }
    cachedKey = generated;
    return generated;
  })();
  try {
    return await keyInitPromise;
  } finally {
    keyInitPromise = null;
  }
}

export async function getExistingCacheEncryptionKey(): Promise<Uint8Array | null> {
  if (cachedKey) return cachedKey;
  const stored = await SecureStore.getItemAsync(CACHE_KEY_NAME);
  const existing = parseHexKey(stored);
  if (existing) {
    cachedKey = existing;
  }
  return existing;
}

export async function deleteCacheEncryptionKey(): Promise<void> {
  cachedKey = null;
  keyInitPromise = null;
  await SecureStore.deleteItemAsync(CACHE_KEY_NAME);
}

export function resetInMemoryCacheKeyForTests(): void {
  cachedKey = null;
}

export async function encryptCachePayload(plaintext: string): Promise<string> {
  const key = await getOrCreateCacheEncryptionKey();
  const nonce = Crypto.getRandomBytes(NONCE_LENGTH_BYTES);
  const ciphertext = gcm(key, nonce).encrypt(utf8ToBytes(plaintext));
  return `${ENCRYPTED_PREFIX}${bytesToHex(nonce)}:${bytesToHex(ciphertext)}`;
}

export async function decryptCachePayload(stored: string): Promise<string | null> {
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return null;
  const key = await getExistingCacheEncryptionKey();
  if (!key) return null;
  const rest = stored.slice(ENCRYPTED_PREFIX.length);
  const separator = rest.indexOf(":");
  if (separator <= 0) return null;
  const nonceHex = rest.slice(0, separator);
  const cipherHex = rest.slice(separator + 1);
  if (nonceHex.length !== NONCE_LENGTH_BYTES * 2 || !cipherHex.length) {
    return null;
  }
  try {
    const nonce = hexToBytes(nonceHex);
    const ciphertext = hexToBytes(cipherHex);
    return bytesToUtf8(gcm(key, nonce).decrypt(ciphertext));
  } catch {
    return null;
  }
}

export function isEncryptedPayload(value: string): boolean {
  return value.startsWith(ENCRYPTED_PREFIX);
}
