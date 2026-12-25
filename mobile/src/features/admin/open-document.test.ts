import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { setRefreshHandler, setUnauthorizedHandler } from "@/lib/api";
import { openPermissionDocument } from "./open-document";

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
  downloadAsync: jest.fn(),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
  getContentUriAsync: jest.fn().mockResolvedValue("content://cache/permission-1.pdf"),
}));

jest.mock("expo-intent-launcher", () => ({
  startActivityAsync: jest.fn(),
}));

jest.mock("expo-sharing", () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

const originalPlatform = Platform.OS;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  Object.defineProperty(Platform, "OS", { value: "android", configurable: true });
  setRefreshHandler(undefined);
  setUnauthorizedHandler(undefined);
});

afterAll(() => {
  Object.defineProperty(Platform, "OS", { value: originalPlatform, configurable: true });
  setRefreshHandler(undefined);
  setUnauthorizedHandler(undefined);
});

it("refreshes the access token on 401 and retries downloading the document", async () => {
  const onUnauthorized = jest.fn();
  setUnauthorizedHandler(onUnauthorized);
  setRefreshHandler(async () => "fresh-token");
  jest.mocked(FileSystem.downloadAsync)
    .mockResolvedValueOnce({ status: 401, uri: "file:///cache/permission-docs/permission-res-1.pdf", headers: {}, mimeType: null })
    .mockResolvedValueOnce({ status: 200, uri: "file:///cache/permission-docs/permission-res-1.pdf", headers: {}, mimeType: "application/pdf" });
  jest.mocked(IntentLauncher.startActivityAsync).mockResolvedValueOnce({ resultCode: 0 });

  await openPermissionDocument("expired-token", "res-1", "application/pdf");

  expect(FileSystem.downloadAsync).toHaveBeenCalledTimes(2);
  expect(FileSystem.downloadAsync).toHaveBeenLastCalledWith(
    "https://api.example.test/api/v1/reservations/res-1/document",
    "file:///cache/permission-docs/permission-res-1.pdf",
    { headers: { Authorization: "Bearer fresh-token" } },
  );
  expect(onUnauthorized).not.toHaveBeenCalled();
  expect(IntentLauncher.startActivityAsync).toHaveBeenCalledTimes(1);
});

it("falls back to Sharing.shareAsync on Android when no viewer handles the intent", async () => {
  jest.mocked(FileSystem.downloadAsync).mockResolvedValueOnce({
    status: 200,
    uri: "file:///cache/permission-docs/permission-res-2.pdf",
    headers: {},
    mimeType: "application/pdf",
  });
  jest.mocked(IntentLauncher.startActivityAsync).mockRejectedValueOnce(new Error("No Activity found"));

  await openPermissionDocument("valid-token", "res-2", "application/pdf");

  expect(Sharing.shareAsync).toHaveBeenCalledWith(
    "file:///cache/permission-docs/permission-res-2.pdf",
    { mimeType: "application/pdf" },
  );
});
