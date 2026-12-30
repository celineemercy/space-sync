import { fireEvent, render } from "@testing-library/react-native";
import { Pressable, Text } from "react-native";
import { getPreference, setPreference } from "@/storage/database";
import { useAuth } from "./auth-provider";
import { LanguageProvider, useI18n } from "./language-provider";

jest.mock("./auth-provider", () => ({ useAuth: jest.fn() }));
jest.mock("@/storage/database", () => ({
  getPreference: jest.fn(),
  setPreference: jest.fn(),
}));

function LanguageControls() {
  const { language, languageOptions, setLanguage } = useI18n();
  return (
    <>
      <Text>{language}</Text>
      <Text>{languageOptions.map(({ id }) => id).join(",")}</Text>
      <Pressable onPress={() => setLanguage("th")}>
        <Text>Set Thai</Text>
      </Pressable>
      <Pressable onPress={() => setLanguage("en")}>
        <Text>Set English</Text>
      </Pressable>
    </>
  );
}

it("keeps additional languages exclusive to students on a shared device", async () => {
  const student = {
    id: "student",
    email: "student@example.test",
    role: "STUDENT",
  } as const;
  const admin = {
    id: "admin",
    email: "admin@example.test",
    role: "ADMIN",
  } as const;
  const auth = jest.mocked(useAuth);
  const preferences = new Map([["app-language", "ja"]]);
  jest.mocked(getPreference).mockImplementation(async (key) =>
    preferences.get(key) ?? null,
  );
  jest.mocked(setPreference).mockImplementation(async (key, value) => {
    preferences.set(key, value);
  });

  auth.mockReturnValue({ user: student } as ReturnType<typeof useAuth>);
  const tree = () => (
    <LanguageProvider>
      <LanguageControls />
    </LanguageProvider>
  );
  const screen = await render(tree());
  expect(await screen.findByText("ja")).toBeTruthy();
  expect(screen.getByText("id,en,ja,zh,ko,th")).toBeTruthy();
  await fireEvent.press(screen.getByText("Set Thai"));
  expect(screen.getByText("th")).toBeTruthy();

  auth.mockReturnValue({ user: admin } as ReturnType<typeof useAuth>);
  await screen.rerender(tree());
  expect(screen.getByText("id,en")).toBeTruthy();
  await fireEvent.press(screen.getByText("Set Thai"));
  expect(screen.getByText("id")).toBeTruthy();
  await fireEvent.press(screen.getByText("Set English"));
  expect(screen.getByText("en")).toBeTruthy();

  auth.mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
  await screen.rerender(tree());
  expect(screen.getByText("id,en")).toBeTruthy();
  expect(screen.getByText("en")).toBeTruthy();

  auth.mockReturnValue({ user: student } as ReturnType<typeof useAuth>);
  await screen.unmount();
  const reloaded = await render(tree());
  expect(await reloaded.findByText("th")).toBeTruthy();
});
