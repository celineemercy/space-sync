import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";
import { AuthProvider, useAuth } from "./auth-provider";
import { apiRequest } from "@/lib/api";
import { clearSession, loadSession } from "@/storage/session";
import { clearReminders } from "@/features/reminders/reminders";
import { clearAllCachedUserData } from "@/storage/database";
import { registerDecisionPush, removeDecisionPush } from "@/features/notifications/decision-push";
import { decisionPushOptedIn, setDecisionPushOptIn } from "@/features/notifications/decision-push-preference";

const mockClear = jest.fn();
let mockTokenListener: (() => void) | null = null;
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ clear: mockClear }) }));
jest.mock("@/storage/session", () => ({
  loadSession: jest.fn().mockResolvedValue({ accessToken: "expired", user: { id: "a", email: "a@example.test" } }),
  saveSession: jest.fn(), clearSession: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("@/features/reminders/reminders", () => ({ clearReminders: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/features/notifications/decision-push", () => ({ registerDecisionPush: jest.fn().mockResolvedValue(null), removeDecisionPush: jest.fn(), watchDecisionPushTokens: (listener: () => void) => { mockTokenListener = listener; return () => { mockTokenListener = null; }; } }));
jest.mock("@/features/notifications/decision-push-preference", () => ({ decisionPushOptedIn: jest.fn().mockResolvedValue(false), setDecisionPushOptIn: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/storage/database", () => ({
  initializeDatabase: jest.fn().mockResolvedValue(undefined),
  clearAllCachedUserData: jest.fn().mockResolvedValue(undefined),
  clearCachedAvailability: jest.fn().mockResolvedValue(undefined), clearCachedReservations: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("@/features/auth/repository", () => ({ authRepository: { signIn: jest.fn().mockResolvedValue({ accessToken: "b-token", user: { id: "b", email: "b@example.test" } }) } }));

function Session() {
  const auth = useAuth();
  return <><Text>{auth.user?.email ?? "signed out"}</Text><Text>{auth.sessionRestoreError ?? "no restore error"}</Text><Text>{auth.decisionPushEnabled ? "alerts on" : "alerts off"}</Text><Pressable accessibilityLabel="logout" onPress={() => void auth.signOut()} /><Pressable accessibilityLabel="retry restore" onPress={() => void auth.retrySessionRestore()} /><Pressable accessibilityLabel="login B" onPress={() => void auth.signIn("b@example.test", "password")} /><Pressable accessibilityLabel="enable alerts" onPress={() => void auth.enableDecisionPush()} /><Pressable accessibilityLabel="disable alerts" onPress={() => void auth.disableDecisionPush()} /></>;
}
const originalFetch = globalThis.fetch;
beforeEach(() => { jest.clearAllMocks(); mockTokenListener = null; jest.mocked(decisionPushOptedIn).mockResolvedValue(false); jest.mocked(registerDecisionPush).mockResolvedValue(null); process.env.EXPO_PUBLIC_API_URL = "http://localhost/api/v1"; });
afterEach(() => { globalThis.fetch = originalFetch; });

it("clears reminders during HTTP 401 auto-logout even if session deletion fails", async () => {
  jest.mocked(clearSession).mockRejectedValueOnce(new Error("storage failed"));
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ code: "UNAUTHORIZED" }) });
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await act(async () => { await expect(apiRequest("/rooms", {}, "expired")).rejects.toMatchObject({ statusCode: 401 }); });
  expect(screen.getByText("signed out")).toBeTruthy();
  expect(clearReminders).toHaveBeenCalledTimes(1);
  expect(clearAllCachedUserData).toHaveBeenCalledTimes(1);
});

it("cleans up manual logout before switching accounts", async () => {
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("logout"));
  await waitFor(() => expect(clearReminders).toHaveBeenCalledTimes(1));
  await fireEvent.press(screen.getByLabelText("login B"));
  await waitFor(() => expect(screen.getByText("b@example.test")).toBeTruthy());
  expect(mockClear).toHaveBeenCalledTimes(2);
});

it("deregisters the current device token on logout", async () => {
  jest.mocked(registerDecisionPush).mockResolvedValue("ExponentPushToken[test]");
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  expect(registerDecisionPush).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("enable alerts"));
  await waitFor(() => expect(screen.getByText("alerts on")).toBeTruthy());
  expect(registerDecisionPush).toHaveBeenCalledWith("expired", expect.any(Function), true);
  expect(setDecisionPushOptIn).toHaveBeenCalledWith("a", true);
  await fireEvent.press(screen.getByLabelText("logout"));
  await waitFor(() => expect(removeDecisionPush).toHaveBeenCalledWith("expired", "ExponentPushToken[test]"));
});

it("removes a registration that finishes after logout", async () => {
  let finish!: (token: string) => void;
  jest.mocked(registerDecisionPush).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("enable alerts"));
  await fireEvent.press(screen.getByLabelText("logout"));
  await act(async () => finish("ExponentPushToken[late]"));
  await waitFor(() => expect(removeDecisionPush).toHaveBeenCalledWith("expired", "ExponentPushToken[late]"));
});

it("removes a registration if logout happens while saving consent", async () => {
  let finishSave!: () => void;
  jest.mocked(registerDecisionPush).mockResolvedValue("ExponentPushToken[late-save]");
  jest.mocked(setDecisionPushOptIn).mockImplementationOnce(() => new Promise((resolve) => { finishSave = resolve; }));
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("enable alerts"));
  await waitFor(() => expect(setDecisionPushOptIn).toHaveBeenCalledWith("a", true));
  await fireEvent.press(screen.getByLabelText("logout"));
  await act(async () => finishSave());
  await waitFor(() => expect(removeDecisionPush).toHaveBeenCalledWith("expired", "ExponentPushToken[late-save]"));
  expect(screen.getByText("alerts off")).toBeTruthy();
});

it("restores an opted-in choice without requesting permission again", async () => {
  jest.mocked(decisionPushOptedIn).mockResolvedValue(true);
  jest.mocked(registerDecisionPush).mockResolvedValue("ExponentPushToken[test]");
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("alerts on")).toBeTruthy());
  await waitFor(() => expect(registerDecisionPush).toHaveBeenCalledWith("expired", expect.any(Function)));
  expect(setDecisionPushOptIn).not.toHaveBeenCalled();
});

it("turns off alerts and deregisters the token", async () => {
  jest.mocked(registerDecisionPush).mockResolvedValue("ExponentPushToken[test]");
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("enable alerts"));
  await waitFor(() => expect(screen.getByText("alerts on")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("disable alerts"));
  await waitFor(() => expect(screen.getByText("alerts off")).toBeTruthy());
  expect(setDecisionPushOptIn).toHaveBeenCalledWith("a", false);
  expect(removeDecisionPush).toHaveBeenCalledWith("expired", "ExponentPushToken[test]");
});

it("refreshes registration when the native push token rotates", async () => {
  jest.mocked(registerDecisionPush).mockResolvedValueOnce("ExponentPushToken[first]").mockResolvedValueOnce("ExponentPushToken[second]");
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  await fireEvent.press(screen.getByLabelText("enable alerts"));
  await waitFor(() => expect(screen.getByText("alerts on")).toBeTruthy());
  await act(async () => { mockTokenListener?.(); });
  await waitFor(() => expect(registerDecisionPush).toHaveBeenCalledTimes(2));
  await fireEvent.press(screen.getByLabelText("logout"));
  await waitFor(() => expect(removeDecisionPush).toHaveBeenCalledWith("expired", "ExponentPushToken[second]"));
});

it("retries native loadSession when retrySessionRestore is called after a restore failure", async () => {
  jest.mocked(loadSession)
    .mockRejectedValueOnce(new Error("keystore busy"))
    .mockResolvedValueOnce({ accessToken: "recovered", user: { id: "a", email: "a@example.test", role: "STUDENT" } });
  const screen = await render(<AuthProvider><Session /></AuthProvider>);
  await waitFor(() =>
    expect(screen.getByText("Unable to restore your saved session. Please try again.")).toBeTruthy(),
  );
  await fireEvent.press(screen.getByLabelText("retry restore"));
  await waitFor(() => expect(screen.getByText("a@example.test")).toBeTruthy());
  expect(screen.getByText("no restore error")).toBeTruthy();
  expect(loadSession).toHaveBeenCalledTimes(2);
});

