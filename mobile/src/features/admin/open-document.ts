import * as FileSystem from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import {
  attemptTokenRefresh,
  getApiBaseUrl,
  isWebProtectedBlocked,
  notifyUnauthorized,
} from "@/lib/api";

function downloadFilename(
  disposition: string | null | undefined,
  id: string,
  mime: string,
) {
  const match = disposition?.match(/filename="([^"]+)"/i);
  if (match?.[1]) return match[1];
  const ext =
    mime === "application/pdf"
      ? ".pdf"
      : mime === "image/png"
        ? ".png"
        : ".jpg";
  return `permission-${id}${ext}`;
}

const PERMISSION_DOCS_DIR = "permission-docs/";

export async function clearCachedPermissionDocuments(): Promise<void> {
  if (Platform.OS === "web" || !FileSystem.cacheDirectory) return;
  try {
    await FileSystem.deleteAsync(
      `${FileSystem.cacheDirectory}${PERMISSION_DOCS_DIR}`,
      { idempotent: true },
    );
  } catch {
    // Ignore cleanup errors on restricted filesystems.
  }
}

export async function openPermissionDocument(
  token: string | null | undefined,
  id: string,
  mime: string,
  privatePath?: string,
) {
  const url = `${getApiBaseUrl()}${privatePath ?? `/reservations/${encodeURIComponent(id)}/document`}`;
  if (Platform.OS === "web") {
    if (isWebProtectedBlocked()) {
      throw new Error("Logout belum selesai — coba lagi");
    }
    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 30_000);
    let response: Response;
    try {
      response = await fetch(url, {
        credentials: "include",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(fetchTimeout);
    }
    if (response.status === 401) {
      await notifyUnauthorized();
      throw new Error("Your session has expired. Please sign in again.");
    }
    if (!response.ok) throw new Error("Unable to open the document.");
    const blobUrl = URL.createObjectURL(await response.blob());
    const filename = downloadFilename(
      response.headers?.get?.("content-disposition"),
      id,
      mime,
    );
    if (typeof document !== "undefined" && document.body) {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else {
      window.open(blobUrl, "_blank", "noopener,noreferrer");
    }
    const timer = setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return;
  }
  if (!token || !FileSystem.cacheDirectory) {
    throw new Error("Unable to open the document.");
  }
  const dir = `${FileSystem.cacheDirectory}${PERMISSION_DOCS_DIR}`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const destination = `${dir}permission-${encodeURIComponent(id)}${mime === "application/pdf" ? ".pdf" : mime === "image/png" ? ".png" : ".jpg"}`;
  let result = await FileSystem.downloadAsync(url, destination, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (result.status === 401) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined);
    const nextToken = await attemptTokenRefresh();
    if (nextToken && nextToken !== token) {
      result = await FileSystem.downloadAsync(url, destination, {
        headers: { Authorization: `Bearer ${nextToken}` },
      });
    }
  }
  if (result.status === 401) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined);
    await notifyUnauthorized();
    throw new Error("Your session has expired. Please sign in again.");
  }
  if (result.status !== 200) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined);
    throw new Error("Unable to open the document.");
  }
  if (Platform.OS === "ios") {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      throw new Error("Unable to open the document on this device.");
    }
    await Sharing.shareAsync(result.uri, { mimeType: mime });
    return;
  }
  const contentUri = await FileSystem.getContentUriAsync(result.uri);
  try {
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
      data: contentUri,
      type: mime,
      flags: 1,
    });
  } catch {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) {
      throw new Error("Unable to open the document on this device.");
    }
    await Sharing.shareAsync(result.uri, { mimeType: mime });
  }
}
