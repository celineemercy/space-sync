import { apiRequest } from "@/lib/api";
import type {
  AdminSetupStatus,
  LoginResponse,
  User,
  WebSessionResponse,
} from "@/types/domain";
import type { LoginInput, RegisterInput } from "./validation";

export type LoginRole = "STUDENT" | "ADMIN";
export type LoginCredentials = LoginInput & { expectedRole?: LoginRole };
type Registration = Pick<RegisterInput, "email" | "password" | "code">;
export type AdminSetupPayload = {
  email: string;
  password: string;
  setupToken?: string;
};

export const authRepository = {
  signIn(credentials: LoginCredentials): Promise<LoginResponse> {
    const body = credentials.expectedRole
      ? {
          email: credentials.email,
          password: credentials.password,
          expectedRole: credentials.expectedRole,
        }
      : { email: credentials.email, password: credentials.password };
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
      skipUnauthorizedHandler: true,
    });
  },
  requestRegistrationCode(email: string): Promise<{ accepted: true; resendAfterSeconds: number }> {
    return apiRequest("/auth/register/request-code", {
      method: "POST",
      body: JSON.stringify({ email }),
      skipUnauthorizedHandler: true,
    });
  },
  signUp(input: Registration): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
      skipUnauthorizedHandler: true,
    });
  },
  getAdminSetupStatus(): Promise<AdminSetupStatus> {
    return apiRequest<AdminSetupStatus>("/auth/admin-setup/status", {
      method: "GET",
      skipUnauthorizedHandler: true,
    });
  },
  setupAdmin(payload: AdminSetupPayload): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/admin-setup", {
      method: "POST",
      body: JSON.stringify({
        email: payload.email,
        password: payload.password,
        ...(payload.setupToken?.trim()
          ? { setupToken: payload.setupToken.trim() }
          : {}),
      }),
      skipUnauthorizedHandler: true,
    });
  },
  setupAdminWeb(payload: AdminSetupPayload): Promise<WebSessionResponse> {
    return apiRequest<WebSessionResponse>("/auth/web/admin-setup", {
      method: "POST",
      body: JSON.stringify({
        email: payload.email,
        password: payload.password,
        ...(payload.setupToken?.trim()
          ? { setupToken: payload.setupToken.trim() }
          : {}),
      }),
      skipUnauthorizedHandler: true,
    });
  },
  signInWeb(credentials: LoginCredentials): Promise<WebSessionResponse> {
    const body = credentials.expectedRole
      ? {
          email: credentials.email,
          password: credentials.password,
          expectedRole: credentials.expectedRole,
        }
      : { email: credentials.email, password: credentials.password };
    return apiRequest<WebSessionResponse>("/auth/web/login", {
      method: "POST",
      body: JSON.stringify(body),
      skipUnauthorizedHandler: true,
    });
  },
  signUpWeb(input: Registration): Promise<WebSessionResponse> {
    return apiRequest<WebSessionResponse>("/auth/web/register", {
      method: "POST",
      body: JSON.stringify(input),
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
  refresh(refreshToken: string): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/refresh", {
      method: "POST",
      body: JSON.stringify({ refreshToken }),
      skipUnauthorizedHandler: true,
    });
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
  ): Promise<{ updated: boolean; accessToken?: string; refreshToken?: string }> {
    return apiRequest<{
      updated: boolean;
      accessToken?: string;
      refreshToken?: string;
    }>(
      "/auth/password",
      {
        method: "PATCH",
        body: JSON.stringify(input),
        skipUnauthorizedHandler: true,
      },
      token,
    );
  },
  deleteAccount(
    password: string,
    token?: string | null,
  ): Promise<{ deleted: boolean; anonymized: boolean }> {
    return apiRequest<{ deleted: boolean; anonymized: boolean }>(
      "/auth/account",
      {
        method: "DELETE",
        body: JSON.stringify({ password }),
        skipUnauthorizedHandler: true,
      },
      token,
    );
  },
  requestPasswordResetCode(
    email: string,
  ): Promise<{ accepted: boolean; resendAfterSeconds: number }> {
    return apiRequest<{ accepted: boolean; resendAfterSeconds: number }>(
      "/auth/password-reset/request-code",
      {
        method: "POST",
        body: JSON.stringify({ email }),
        skipUnauthorizedHandler: true,
      },
    );
  },
  confirmPasswordReset(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<{ updated: boolean }> {
    return apiRequest<{ updated: boolean }>("/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify(input),
      skipUnauthorizedHandler: true,
    });
  },
  getProfile(token?: string | null): Promise<User> {
    return apiRequest<User>("/auth/profile", { method: "GET" }, token);
  },
  updateProfile(
    input: { fullName?: string; studentId?: string },
    token?: string | null,
  ): Promise<User> {
    return apiRequest<User>(
      "/auth/profile",
      {
        method: "PATCH",
        body: JSON.stringify(input),
      },
      token,
    );
  },
};
