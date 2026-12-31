import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { AppUpdateGate } from "./app-update-gate";

jest.mock("@/lib/api", () => ({
  apiRequest: jest.fn(),
}));

jest.mock("@/providers/theme-provider", () => ({
  useTheme: () => ({
    colors: {
      surface: "#ffffff",
      border: "#e2e8f0",
      text: "#0f172a",
      textSecondary: "#475569",
      primary: "#0f766e",
      onPrimary: "#ffffff",
    },
  }),
}));

const { apiRequest } = jest.requireMock("@/lib/api") as {
  apiRequest: jest.Mock;
};

describe("AppUpdateGate", () => {
  it("renders a blocking update modal when versionCode is below minAndroidVersionCode", async () => {
    const openUrlSpy = jest
      .spyOn(Linking, "openURL")
      .mockResolvedValue(undefined as never);
    apiRequest.mockResolvedValueOnce({
      minAndroidVersionCode: 5,
      latestAndroidVersionCode: 6,
      playStoreUrl:
        "https://play.google.com/store/apps/details?id=com.celineemercy.spacesync",
      privacyPolicyUrl: null,
      termsUrl: null,
      accountDeletionUrl: null,
      supportEmail: null,
      campusTimeZone: "Asia/Jakarta",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    try {
      await render(
        <QueryClientProvider client={queryClient}>
          <AppUpdateGate currentVersionCode={3} forceEnableOnAllPlatforms />
        </QueryClientProvider>,
      );

      expect(await screen.findByText("Update required")).toBeTruthy();
      await fireEvent.press(screen.getByText("Update on Google Play"));
      expect(openUrlSpy).toHaveBeenCalledWith(
        "https://play.google.com/store/apps/details?id=com.celineemercy.spacesync",
      );
    } finally {
      queryClient.clear();
      openUrlSpy.mockRestore();
    }
  });

  it("renders nothing when versionCode meets or exceeds minAndroidVersionCode", async () => {
    apiRequest.mockResolvedValueOnce({
      minAndroidVersionCode: 5,
      latestAndroidVersionCode: 5,
      playStoreUrl: null,
      privacyPolicyUrl: null,
      termsUrl: null,
      accountDeletionUrl: null,
      supportEmail: null,
      campusTimeZone: "Asia/Jakarta",
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });

    try {
      await render(
        <QueryClientProvider client={queryClient}>
          <AppUpdateGate currentVersionCode={5} forceEnableOnAllPlatforms />
        </QueryClientProvider>,
      );

      expect(screen.queryByText("Update required")).toBeNull();
    } finally {
      queryClient.clear();
    }
  });
});
