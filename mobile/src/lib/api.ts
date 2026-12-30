import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { logRuntime } from "./runtime-log";

type ApiErrorBody = {
  statusCode?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
};

export type ApiRequestOptions = RequestInit & {
  skipUnauthorizedHandler?: boolean;
  allowDuringPendingLogout?: boolean;
  hasRetriedRefresh?: boolean;
};

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

let unauthorizedHandler: (() => void | Promise<void>) | undefined;
let refreshHandler: (() => Promise<string | null>) | undefined;
let refreshInFlight: Promise<string | null> | null = null;
let webCsrfToken: string | null = null;
let webProtectedBlocked = false;

export function setUnauthorizedHandler(
  handler: (() => void | Promise<void>) | undefined,
) {
  unauthorizedHandler = handler;
}

export function setRefreshHandler(
  handler: (() => Promise<string | null>) | undefined,
) {
  refreshHandler = handler;
}

export async function attemptTokenRefresh(): Promise<string | null> {
  if (!refreshHandler) return null;
  if (!refreshInFlight) {
    refreshInFlight = refreshHandler()
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function notifyUnauthorized() {
  if (unauthorizedHandler) {
    await unauthorizedHandler();
  }
}

export function setWebCsrfToken(token: string | null) {
  webCsrfToken = token;
}

export function getWebCsrfToken(): string | null {
  return webCsrfToken;
}

export function setWebProtectedBlocked(blocked: boolean) {
  webProtectedBlocked = blocked;
}

export function isWebProtectedBlocked(): boolean {
  return Platform.OS === "web" && webProtectedBlocked;
}

function isStateChanging(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

export function getApiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  if (!value) {
    throw new ApiClientError(
      "The API URL is not configured.",
      0,
      "API_URL_MISSING",
    );
  }
  return value;
}

function apiUrl(): string {
  return getApiBaseUrl();
}

type NativeFormPart = {
  uri?: unknown;
  type?: unknown;
  name?: unknown;
};

type NativeFormDataLike = FormData & {
  getParts?: () => { fieldName?: string; string?: string; uri?: string; type?: string; name?: string }[];
  _parts?: [string, unknown][];
};

function extractSingleMultipartFile(formData: FormData): {
  fieldName: string;
  uri: string;
  mimeType?: string;
  parameters: Record<string, string>;
} | null {
  const parameters: Record<string, string> = {};
  let filePart: { fieldName: string; uri: string; mimeType?: string } | null = null;
  const candidate = formData as NativeFormDataLike;

  if (typeof candidate.getParts === "function") {
    for (const part of candidate.getParts()) {
      const key = part.fieldName;
      if (!key) continue;
      if (typeof part.uri === "string" && part.uri.length > 0 && !filePart) {
        filePart = { fieldName: key, uri: part.uri, mimeType: part.type };
      } else if (typeof part.string === "string") {
        parameters[key] = part.string;
      }
    }
  } else if (Array.isArray(candidate._parts)) {
    for (const [key, value] of candidate._parts) {
      if (typeof value === "string") {
        parameters[key] = value;
      } else if (value && typeof value === "object") {
        const part = value as NativeFormPart;
        if (typeof part.uri === "string" && part.uri.length > 0 && !filePart) {
          filePart = {
            fieldName: key,
            uri: part.uri,
            mimeType: typeof part.type === "string" ? part.type : undefined,
          };
        }
      }
    }
  }

  return filePart ? { ...filePart, parameters } : null;
}

async function fetchFormDataNativeFallback(
  url: string,
  method: string,
  formData: FormData,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<Response | null> {
  const extracted = extractSingleMultipartFile(formData);
  if (!extracted) return null;
  if (signal?.aborted) {
    const abortError = new Error("Aborted");
    abortError.name = "AbortError";
    throw abortError;
  }
  const httpMethod = method === "PATCH" || method === "PUT" ? method : "POST";
  const uploadPromise = FileSystem.uploadAsync(url, extracted.uri, {
    httpMethod,
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: extracted.fieldName,
    ...(extracted.mimeType ? { mimeType: extracted.mimeType } : {}),
    parameters: extracted.parameters,
    headers,
  });
  const result = signal
    ? await new Promise<Awaited<typeof uploadPromise>>((resolve, reject) => {
        const onAbort = () => {
          const abortError = new Error("Aborted");
          abortError.name = "AbortError";
          reject(abortError);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        uploadPromise.then(
          (value) => {
            signal.removeEventListener("abort", onAbort);
            resolve(value);
          },
          (error) => {
            signal.removeEventListener("abort", onAbort);
            reject(error);
          },
        );
      })
    : await uploadPromise;
  return {
    ok: result.status >= 200 && result.status < 300,
    status: result.status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-length" && !result.body ? "0" : null,
    } as unknown as Headers,
    json: async () => (result.body ? JSON.parse(result.body) : undefined),
  } as Response;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
  accessToken?: string | null,
): Promise<T> {
  const {
    skipUnauthorizedHandler = false,
    allowDuringPendingLogout = false,
    hasRetriedRefresh = false,
    ...fetchOptions
  } = options;
  const startedAt = Date.now();
  const method = fetchOptions.method ?? "GET";
  const route = path.split("?")[0].replace(/\/[0-9a-f-]{20,}(?=\/|$)/gi, "/:id");
  const isWeb = Platform.OS === "web";

  if (isWeb && webProtectedBlocked && !allowDuringPendingLogout) {
    throw new ApiClientError(
      "Logout belum selesai — coba lagi",
      0,
      "LOGOUT_PENDING",
    );
  }

  const controller = new AbortController();
  const callerSignal = fetchOptions.signal;
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }
  const timeout = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    fetchOptions.body instanceof FormData ? 30_000 : 20_000,
  );

  const requestHeaders: Record<string, string> = {
    Accept: "application/json",
    ...(fetchOptions.body instanceof FormData
      ? {}
      : { "Content-Type": "application/json" }),
    ...(!isWeb && accessToken
      ? { Authorization: `Bearer ${accessToken}` }
      : {}),
    ...(isWeb && isStateChanging(method) && webCsrfToken
      ? { "X-CSRF-Token": webCsrfToken }
      : {}),
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  try {
    let response: Response;
    try {
      response = await fetch(`${apiUrl()}${path}`, {
        ...fetchOptions,
        ...(isWeb ? { credentials: "include" as const } : {}),
        signal: controller.signal,
        headers: requestHeaders,
      });
    } catch (fetchError: unknown) {
      if (
        !isWeb &&
        fetchOptions.body instanceof FormData &&
        !(fetchError instanceof Error && fetchError.name === "AbortError")
      ) {
        const fallbackHeaders: Record<string, string> = { Accept: "application/json" };
        if (requestHeaders.Authorization) {
          fallbackHeaders.Authorization = requestHeaders.Authorization;
        }
        const fallbackResponse = await fetchFormDataNativeFallback(
          `${apiUrl()}${path}`,
          method,
          fetchOptions.body,
          fallbackHeaders,
          controller.signal,
        );
        if (fallbackResponse) {
          response = fallbackResponse;
        } else {
          throw fetchError;
        }
      } else {
        throw fetchError;
      }
    }

    let body: unknown;
    const contentLength = response.headers?.get?.("content-length");
    const isEmptyBody = response.status === 204 || contentLength === "0";
    if (isEmptyBody) {
      body = undefined;
    } else {
      try {
        body = await response.json();
      } catch {
        if (response.ok) {
          throw new ApiClientError(
            "The server returned invalid JSON. Please try again.",
            response.status,
            "INVALID_JSON",
          );
        }
        body = {};
      }
    }
    if (!response.ok) {
      const error = body as ApiErrorBody;
      if (
        response.status === 401 &&
        !skipUnauthorizedHandler &&
        !hasRetriedRefresh &&
        !isWeb &&
        accessToken &&
        refreshHandler
      ) {
        const nextToken = await attemptTokenRefresh();
        if (nextToken && nextToken !== accessToken) {
          return apiRequest<T>(
            path,
            { ...options, hasRetriedRefresh: true },
            nextToken,
          );
        }
      }
      if (
        response.status === 401 &&
        !skipUnauthorizedHandler &&
        unauthorizedHandler
      ) {
        await unauthorizedHandler();
      }
      const fallbackMessage =
        response.status === 404
          ? "This feature is not available on the server yet. Please update the server."
          : response.status === 502 ||
              response.status === 503 ||
              response.status === 504
            ? "The server is temporarily unreachable. Please try again."
            : "The request could not be completed.";
      throw new ApiClientError(
        error.message ?? fallbackMessage,
        response.status,
        error.code ?? "REQUEST_ERROR",
        error.details,
      );
    }

    logRuntime("info", "api_request", {
      method,
      route,
      status: response.status,
      durationMs: Date.now() - startedAt,
    });
    return body as T;
  } catch (error: unknown) {
    if (error instanceof ApiClientError) {
      logRuntime("warn", "api_request_failed", {
        method,
        route,
        status: error.statusCode,
        code: error.code,
        durationMs: Date.now() - startedAt,
      });
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      if (!timedOut && callerSignal?.aborted) {
        throw error;
      }
      logRuntime("warn", "api_request_failed", {
        method,
        route,
        code: "NETWORK_TIMEOUT",
        durationMs: Date.now() - startedAt,
      });
      throw new ApiClientError(
        "The request timed out. Please try again.",
        0,
        "NETWORK_TIMEOUT",
      );
    }
    logRuntime("warn", "api_request_failed", {
      method,
      route,
      code: "NETWORK_ERROR",
      detail:
        error instanceof Error
          ? `${error.name}: ${error.message}`.slice(0, 140)
          : "unknown",
      durationMs: Date.now() - startedAt,
    });
    throw new ApiClientError(
      "Unable to reach space-sync. Check your connection.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    clearTimeout(timeout);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}
