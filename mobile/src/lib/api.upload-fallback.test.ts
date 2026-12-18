import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { apiRequest } from "./api";

jest.mock("expo-file-system/legacy", () => ({
  FileSystemUploadType: { MULTIPART: 1 },
  uploadAsync: jest.fn(),
}));

const originalFetch = globalThis.fetch;
const originalOs = Platform.OS;

afterEach(() => {
  globalThis.fetch = originalFetch;
  Platform.OS = originalOs;
  jest.resetAllMocks();
});

it("falls back to FileSystem.uploadAsync when native FormData fetch fails", async () => {
  Platform.OS = "android";
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  globalThis.fetch = jest.fn().mockRejectedValueOnce(new TypeError("Network request failed"));
  jest.mocked(FileSystem.uploadAsync).mockResolvedValueOnce({
    status: 201,
    headers: {},
    body: JSON.stringify({ id: "res-1", status: "PENDING" }),
    mimeType: "application/json",
  });

  const body = new FormData();
  body.append("roomId", "room-1");
  body.append("purpose", "Workshop");
  Object.defineProperty(body, "getParts", {
    value: () => [
      { fieldName: "roomId", string: "room-1" },
      { fieldName: "purpose", string: "Workshop" },
      {
        fieldName: "document",
        uri: "file:///cache/doc.pdf",
        name: "doc.pdf",
        type: "application/pdf",
      },
    ],
  });

  const result = await apiRequest<{ id: string; status: string }>(
    "/reservations",
    { method: "POST", body },
    "token-123",
  );

  expect(result).toEqual({ id: "res-1", status: "PENDING" });
  expect(FileSystem.uploadAsync).toHaveBeenCalledWith(
    "https://api.example.test/api/v1/reservations",
    "file:///cache/doc.pdf",
    {
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: "document",
      mimeType: "application/pdf",
      parameters: { roomId: "room-1", purpose: "Workshop" },
      headers: { Accept: "application/json", Authorization: "Bearer token-123" },
    },
  );
});
