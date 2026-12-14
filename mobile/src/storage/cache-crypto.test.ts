import * as SecureStore from "expo-secure-store";
import {
  deleteCacheEncryptionKey,
  getOrCreateCacheEncryptionKey,
} from "@/storage/cache-crypto";

jest.mock("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock("expo-crypto", () => {
  let counter = 1;
  return {
    getRandomBytes: jest.fn((length: number) => {
      const value = counter++;
      return new Uint8Array(length).fill(value);
    }),
  };
});

describe("cache-crypto key initialization", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await deleteCacheEncryptionKey();
  });

  it("deduplicates concurrent getOrCreateCacheEncryptionKey calls so all callers share one key", async () => {
    const getItemAsync = SecureStore.getItemAsync as jest.Mock;
    const setItemAsync = SecureStore.setItemAsync as jest.Mock;

    let resolveRead!: (value: string | null) => void;
    getItemAsync.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveRead = resolve;
        }),
    );
    setItemAsync.mockResolvedValue(undefined);

    const pending = Promise.all([
      getOrCreateCacheEncryptionKey(),
      getOrCreateCacheEncryptionKey(),
      getOrCreateCacheEncryptionKey(),
    ]);
    resolveRead(null);
    const [k1, k2, k3] = await pending;

    expect(getItemAsync).toHaveBeenCalledTimes(1);
    expect(setItemAsync).toHaveBeenCalledTimes(1);
    expect(k1).toEqual(k2);
    expect(k2).toEqual(k3);
  });
});
