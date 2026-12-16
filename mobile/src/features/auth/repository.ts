import { apiRequest } from "@/lib/api";
import type { LoginResponse, WebSessionResponse } from "@/types/domain";
import type { LoginInput, RegisterInput } from "./validation";

export const authRepository = {
  signIn(credentials: LoginInput): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
      skipUnauthorizedHandler: true,
    });
  },
  signUp({
    email,
    password,
  }: Pick<RegisterInput, "email" | "password">): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      skipUnauthorizedHandler: true,
    });
  },
  signInWeb(credentials: LoginInput): Promise<WebSessionResponse> {
    return apiRequest<WebSessionResponse>("/auth/web/login", {
      method: "POST",
      body: JSON.stringify(credentials),
      skipUnauthorizedHandler: true,
    });
  },
  signUpWeb({
    email,
    password,
  }: Pick<RegisterInput, "email" | "password">): Promise<WebSessionResponse> {
    return apiRequest<WebSessionResponse>("/auth/web/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
      skipUnauthorizedHandler: true,
    });
  },
  getWebSession(allowDuringPendingLogout = false): Promise<WebSessionResponse> {
    return apiRequest<WebSessionResponse>("/auth/web/session", {
      method: "GET",
      skipUnauthorizedHandler: true,
      allowDuringPendingLogout,
    });
  },
  signOut(token: string): Promise<{ loggedOut: boolean }> {
    return apiRequest<{ loggedOut: boolean }>(
      "/auth/logout",
      {
        method: "POST",
        skipUnauthorizedHandler: true,
      },
      token,
    );
  },
  signOutWeb(): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>("/auth/web/logout", {
      method: "POST",
      skipUnauthorizedHandler: true,
      allowDuringPendingLogout: true,
    });
  },
  changePassword(
    input: { currentPassword: string; newPassword: string },
    token?: string | null,
  ): Promise<{ updated: boolean; accessToken?: string }> {
    return apiRequest<{ updated: boolean; accessToken?: string }>(
      "/auth/password",
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
      token,
    );
  },
};
