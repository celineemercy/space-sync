import * as SecureStore from "expo-secure-store";
import { clearSession, loadSession, saveSession } from "./session";

const secureStore = jest.mocked(SecureStore);

describe("secure session storage", () => {
  beforeEach(() => jest.clearAllMocks());

  it("stores the token and user separately in SecureStore", async () => {
    await saveSession("token", { id: "user-1", email: "student@example.test" });
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(2);
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      "space-sync.access-token",
      "token",
      { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY },
    );
  });

  it("stores the optional refresh token when provided", async () => {
    await saveSession(
      "token",
      { id: "user-1", email: "student@example.test" },
      "refresh-token",
    );
    expect(secureStore.setItemAsync).toHaveBeenCalledTimes(3);
    expect(secureStore.setItemAsync).toHaveBeenCalledWith(
      "space-sync.refresh-token",
      "refresh-token",
      { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY },
    );
  });

  it("restores a valid session", async () => {
    secureStore.getItemAsync
      .mockResolvedValueOnce("token")
      .mockResolvedValueOnce("refresh-token")
      .mockResolvedValueOnce(
        JSON.stringify({ id: "user-1", email: "student@example.test" }),
      );
    await expect(loadSession()).resolves.toEqual({
      accessToken: "token",
      refreshToken: "refresh-token",
      user: { id: "user-1", email: "student@example.test" },
    });
  });

  it("clears all secure session values", async () => {
    await clearSession();
    expect(secureStore.deleteItemAsync).toHaveBeenCalledTimes(3);
  });
});
