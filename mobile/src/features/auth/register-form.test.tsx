import { fireEvent, render, waitFor } from "@testing-library/react-native";
import RegisterScreen from "@/app/(auth)/register";

const mockReplace = jest.fn();
const mockSignUp = jest.fn();
const mockRequestCode = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));
jest.mock("@/providers/auth-provider", () => ({ useAuth: () => ({ signUp: mockSignUp }) }));
jest.mock("./repository", () => ({ authRepository: { requestRegistrationCode: (...args: unknown[]) => mockRequestCode(...args) } }));

beforeEach(() => {
  mockReplace.mockReset();
  mockSignUp.mockReset();
  mockRequestCode.mockReset().mockResolvedValue({ accepted: true, resendAfterSeconds: 60 });
});

it("requires matching passwords before registering", async () => {
  const screen = await render(<RegisterScreen />);
  await fireEvent.changeText(screen.getByLabelText("Email"), "new@example.test");
  await fireEvent.press(screen.getByLabelText("Send verification code"));
  await fireEvent.changeText(await screen.findByLabelText("Verification code"), "012345");
  await fireEvent.changeText(screen.getByLabelText("Password"), "long-password-123");
  await fireEvent.changeText(screen.getByLabelText("Confirm password"), "different-password");
  await fireEvent.press(screen.getByLabelText("Create account"));
  expect(await screen.findByText("Passwords do not match.")).toBeTruthy();
  expect(mockSignUp).not.toHaveBeenCalled();
});

it("creates an account and opens room search", async () => {
  mockSignUp.mockResolvedValueOnce({ id: "new-student", email: "new@example.test", role: "STUDENT" });
  const screen = await render(<RegisterScreen />);
  expect(screen.queryByLabelText("Password")).toBeNull();
  await fireEvent.changeText(screen.getByLabelText("Email"), "new@example.test");
  await fireEvent.press(screen.getByLabelText("Send verification code"));
  expect(mockRequestCode).toHaveBeenCalledWith("new@example.test");
  await fireEvent.changeText(await screen.findByLabelText("Verification code"), "012345");
  await fireEvent.changeText(screen.getByLabelText("Password"), "long-password-123");
  await fireEvent.changeText(screen.getByLabelText("Confirm password"), "long-password-123");
  await fireEvent.press(screen.getByLabelText("Create account"));
  await waitFor(() => expect(mockSignUp).toHaveBeenCalledWith("new@example.test", "long-password-123", "012345"));
  expect(mockReplace).toHaveBeenCalledWith("/(app)/(tabs)/search");
});
