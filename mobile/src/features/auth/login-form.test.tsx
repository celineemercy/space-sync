import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AdminSetupScreen from "@/app/(auth)/admin-setup";
import LoginScreen from "@/app/(auth)/login";
import { authRepository } from "@/features/auth/repository";

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockSignIn = jest.fn();
const mockSetupAdmin = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
}));
jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ signIn: mockSignIn, setupAdmin: mockSetupAdmin }),
}));

let setupStatusSpy: jest.SpyInstance;

beforeEach(() => {
  mockReplace.mockReset();
  mockPush.mockReset();
  mockSignIn.mockReset();
  mockSetupAdmin.mockReset();
  setupStatusSpy = jest
    .spyOn(authRepository, "getAdminSetupStatus")
    .mockResolvedValue({ canSetup: false, requiresToken: false });
});

afterEach(() => {
  setupStatusSpy.mockRestore();
});

it("opens registration for a new member", async () => {
  const screen = await render(<LoginScreen />);
  await fireEvent.press(screen.getByRole("link"));
  expect(mockPush).toHaveBeenCalledWith("/(auth)/register");
});

it("shows validation errors without calling the API", async () => {
  const screen = await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "bad-email");
  await fireEvent.changeText(screen.getByLabelText("Password"), "short");
  await fireEvent.press(screen.getByLabelText("Sign in"));

  expect(await screen.findByText("Enter a valid email address.")).toBeTruthy();
  expect(screen.getByText("Password must contain at least 8 characters.")).toBeTruthy();
  expect(mockSignIn).not.toHaveBeenCalled();
});

it("navigates after a successful sign in", async () => {
  mockSignIn.mockResolvedValueOnce({ id: "student", email: "student@example.test", role: "STUDENT" });
  const screen = await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "student@example.test");
  await fireEvent.changeText(screen.getByLabelText("Password"), "password123");
  await fireEvent.press(screen.getByLabelText("Sign in"));

  await waitFor(() =>
    expect(mockSignIn).toHaveBeenCalledWith("student@example.test", "password123", "STUDENT"),
  );
  expect(mockReplace).toHaveBeenCalledWith("/(app)/(tabs)/search");
});

it("sends an admin to the review queue when using the Admin tab", async () => {
  mockSignIn.mockResolvedValueOnce({ id: "admin", email: "admin@example.test", role: "ADMIN" });
  const screen = await render(<LoginScreen />);
  await fireEvent.press(screen.getByRole("tab", { name: "Admin" }));
  await screen.findByText("Need an admin account? Ask an existing administrator.");
  expect(screen.queryByText(/Create an account/i)).toBeNull();

  await fireEvent.changeText(screen.getByLabelText("Email"), "admin@example.test");
  await fireEvent.changeText(screen.getByLabelText("Password"), "password123");
  await fireEvent.press(screen.getByLabelText("Sign in as admin"));

  await waitFor(() =>
    expect(mockSignIn).toHaveBeenCalledWith("admin@example.test", "password123", "ADMIN"),
  );
  expect(mockReplace).toHaveBeenCalledWith("/(app)/admin");
});

it("shows the first-time admin setup link when setup is enabled", async () => {
  setupStatusSpy.mockResolvedValueOnce({ canSetup: true, requiresToken: true });
  const screen = await render(<LoginScreen />);
  await fireEvent.press(screen.getByRole("tab", { name: "Admin" }));
  const setupLink = await screen.findByRole("link", { name: /Set up first admin/i });
  await fireEvent.press(setupLink);
  expect(mockPush).toHaveBeenCalledWith("/(auth)/admin-setup");
});

it("shows a sign in failure and stays on the form", async () => {
  mockSignIn.mockRejectedValueOnce(new Error("Invalid credentials."));
  const screen = await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "student@example.test");
  await fireEvent.changeText(screen.getByLabelText("Password"), "password123");
  await fireEvent.press(screen.getByLabelText("Sign in"));

  expect(await screen.findByText("Invalid credentials.")).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
});

it("validates and submits first-time admin setup when required token is enabled", async () => {
  setupStatusSpy.mockResolvedValueOnce({ canSetup: true, requiresToken: true });
  mockSetupAdmin.mockResolvedValueOnce({ id: "admin-1", email: "admin@campus.edu", role: "ADMIN" });

  const screen = await render(<AdminSetupScreen />);
  await fireEvent.changeText(await screen.findByLabelText("Email"), "admin@campus.edu");
  await fireEvent.changeText(screen.getByLabelText("Password"), "short-pass");
  await fireEvent.changeText(screen.getByLabelText("Confirm password"), "short-pass");
  await fireEvent.press(screen.getByLabelText("Create admin account"));
  expect(await screen.findByText("Admin password must contain at least 12 characters.")).toBeTruthy();

  await fireEvent.changeText(screen.getByLabelText("Password"), "admin-password-1234");
  await fireEvent.changeText(screen.getByLabelText("Confirm password"), "admin-password-1234");
  await fireEvent.press(screen.getByLabelText("Create admin account"));
  expect(await screen.findByText("Enter the administrator setup token.")).toBeTruthy();

  await fireEvent.changeText(screen.getByLabelText("Setup token"), "my-secret-setup-token");
  await fireEvent.press(screen.getByLabelText("Create admin account"));

  await waitFor(() =>
    expect(mockSetupAdmin).toHaveBeenCalledWith(
      "admin@campus.edu",
      "admin-password-1234",
      "my-secret-setup-token",
    ),
  );
  expect(mockReplace).toHaveBeenCalledWith("/(app)/admin");
});

it("shows unavailable state on admin setup when locked", async () => {
  setupStatusSpy.mockResolvedValueOnce({ canSetup: false, requiresToken: false });
  const screen = await render(<AdminSetupScreen />);
  expect(await screen.findByText("Setup unavailable")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Back to sign in"));
  expect(mockReplace).toHaveBeenCalledWith("/(auth)/login");
});

it("shows the app version footer and language selector on Login", async () => {
  const screen = await render(<LoginScreen />);
  expect(screen.getByText(/space-sync v/i)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Language"));
  expect(await screen.findByLabelText("Language Indonesian")).toBeTruthy();
  expect(screen.getByLabelText("Language English")).toBeTruthy();
  expect(screen.queryByLabelText("Language Japanese")).toBeNull();
});
