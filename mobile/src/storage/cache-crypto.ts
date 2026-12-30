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
const SAVED_ROOMS_KEY_NAME = "space-sync.saved-rooms-key.v1";
const ENCRYPTED_PREFIX = "enc:v1:";
const KEY_LENGTH_BYTES = 32;
const NONCE_LENGTH_BYTES = 12;

let cachedKey: Uint8Array | null = null;
let keyInitPromise: Promise<Uint8Array> | null = null;
let keyGeneration = 0;
let cachedSavedRoomsKey: Uint8Array | null = null;
let savedRoomsKeyInitPromise: Promise<Uint8Array> | null = null;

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
  const generation = keyGeneration;
  const promise = (async () => {
    const stored = await SecureStore.getItemAsync(CACHE_KEY_NAME);
    if (generation !== keyGeneration) {
      throw new Error("Cache encryption key initialization cancelled.");
    }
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
    if (generation !== keyGeneration) {
      await SecureStore.deleteItemAsync(CACHE_KEY_NAME).catch(() => undefined);
      throw new Error("Cache encryption key initialization cancelled.");
    }
    cachedKey = generated;
    return generated;
  })();
  keyInitPromise = promise;
  try {
    return await promise;
  } finally {
    if (keyInitPromise === promise) {
      keyInitPromise = null;
    }
  }
}

export async function getExistingCacheEncryptionKey(): Promise<Uint8Array | null> {
  if (cachedKey) return cachedKey;
  if (keyInitPromise) {
    try {
      return await keyInitPromise;
    } catch {
      return null;
    }
  }
  const generation = keyGeneration;
  const stored = await SecureStore.getItemAsync(CACHE_KEY_NAME);
  if (generation !== keyGeneration) return null;
  const existing = parseHexKey(stored);
  if (existing) {
    cachedKey = existing;
  }
  return existing;
}

export async function deleteCacheEncryptionKey(): Promise<void> {
  keyGeneration += 1;
  cachedKey = null;
  keyInitPromise = null;
  await SecureStore.deleteItemAsync(CACHE_KEY_NAME);
}

export function resetInMemoryCacheKeyForTests(): void {
  keyGeneration += 1;
  cachedKey = null;
  keyInitPromise = null;
  cachedSavedRoomsKey = null;
  savedRoomsKeyInitPromise = null;
}

async function getOrCreateSavedRoomsKey(): Promise<Uint8Array> {
  if (cachedSavedRoomsKey) return cachedSavedRoomsKey;
  if (savedRoomsKeyInitPromise) return savedRoomsKeyInitPromise;
  const promise = (async () => {
    const stored = await SecureStore.getItemAsync(SAVED_ROOMS_KEY_NAME);
    const existing = parseHexKey(stored);
    if (existing) {
      cachedSavedRoomsKey = existing;
      return existing;
    }
    const generated = Crypto.getRandomBytes(KEY_LENGTH_BYTES);
    const options = secureStoreOptions();
    if (options) {
      await SecureStore.setItemAsync(SAVED_ROOMS_KEY_NAME, bytesToHex(generated), options);
    } else {
      await SecureStore.setItemAsync(SAVED_ROOMS_KEY_NAME, bytesToHex(generated));
    }
    cachedSavedRoomsKey = generated;
    return generated;
  })();
  savedRoomsKeyInitPromise = promise;
  try {
    return await promise;
  } finally {
    if (savedRoomsKeyInitPromise === promise) {
      savedRoomsKeyInitPromise = null;
    }
  }
}

async function getExistingSavedRoomsKey(): Promise<Uint8Array | null> {
  if (cachedSavedRoomsKey) return cachedSavedRoomsKey;
  if (savedRoomsKeyInitPromise) {
    try {
      return await savedRoomsKeyInitPromise;
    } catch {
      return null;
    }
  }
  const stored = await SecureStore.getItemAsync(SAVED_ROOMS_KEY_NAME);
  const existing = parseHexKey(stored);
  if (existing) {
    cachedSavedRoomsKey = existing;
  }
  return existing;
}

export async function encryptSavedNote(plaintext: string): Promise<string> {
  if (!plaintext) return "";
  const key = await getOrCreateSavedRoomsKey();
  const nonce = Crypto.getRandomBytes(NONCE_LENGTH_BYTES);
  const ciphertext = gcm(key, nonce).encrypt(utf8ToBytes(plaintext));
  return `${ENCRYPTED_PREFIX}${bytesToHex(nonce)}:${bytesToHex(ciphertext)}`;
}

export async function decryptSavedNote(stored: string): Promise<string> {
  if (!stored) return "";
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return stored;
  const key = await getExistingSavedRoomsKey();
  if (!key) return "";
  const rest = stored.slice(ENCRYPTED_PREFIX.length);
  const separator = rest.indexOf(":");
  if (separator <= 0) return "";
  const nonceHex = rest.slice(0, separator);
  const cipherHex = rest.slice(separator + 1);
  if (nonceHex.length !== NONCE_LENGTH_BYTES * 2 || !cipherHex.length) {
    return "";
  }
  try {
    const nonce = hexToBytes(nonceHex);
    const ciphertext = hexToBytes(cipherHex);
    return bytesToUtf8(gcm(key, nonce).decrypt(ciphertext));
  } catch {
    return "";
  }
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
