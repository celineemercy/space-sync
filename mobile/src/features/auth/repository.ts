import { apiRequest } from "@/lib/api";
import type { LoginResponse } from "@/types/domain";
import type { LoginInput, RegisterInput } from "./validation";

export const authRepository = {
  signIn(credentials: LoginInput): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
    });
  },
  signUp({ email, password }: Pick<RegisterInput, "email" | "password">): Promise<LoginResponse> {
    return apiRequest<LoginResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
};
