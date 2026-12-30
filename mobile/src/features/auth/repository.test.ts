import { authRepository } from "@/features/auth/repository";

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
});

it("sends login credentials to the auth endpoint and returns the session", async () => {
  const session = {
    accessToken: "test-token",
    user: { id: "student-1", email: "student@example.test" },
  };
  fetchMock.mockResolvedValueOnce({
    ok: true,
    status: 200,
    json: jest.fn().mockResolvedValue(session),
  });

  await expect(
    authRepository.signIn({ email: "student@example.test", password: "password123" }),
  ).resolves.toEqual(session);
  expect(fetchMock).toHaveBeenCalledWith(
    "https://api.example.test/api/v1/auth/login",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ email: "student@example.test", password: "password123" }),
    }),
  );
});

it("requests a verification code using only the email", async () => {
  const result = { accepted: true, resendAfterSeconds: 60 };
  fetchMock.mockResolvedValueOnce({ ok: true, status: 202, json: jest.fn().mockResolvedValue(result) });
  await expect(authRepository.requestRegistrationCode("new@example.test")).resolves.toEqual(result);
  expect(fetchMock).toHaveBeenCalledWith("https://api.example.test/api/v1/auth/register/request-code", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({ email: "new@example.test" }),
  }));
});

it("sends the verification code with credentials on mobile and web", async () => {
  const session = { accessToken: "new-token", user: { id: "new-student", email: "new@example.test", role: "STUDENT" } };
  const payload = { email: "new@example.test", password: "long-password-123", code: "012345" };
  fetchMock.mockResolvedValue({ ok: true, status: 201, json: jest.fn().mockResolvedValue(session) });
  await expect(authRepository.signUp(payload)).resolves.toEqual(session);
  await authRepository.signUpWeb(payload);
  for (const route of ["/auth/register", "/auth/web/register"]) {
    expect(fetchMock).toHaveBeenCalledWith(`https://api.example.test/api/v1${route}`, expect.objectContaining({
      method: "POST",
      body: JSON.stringify(payload),
    }));
  }
});
