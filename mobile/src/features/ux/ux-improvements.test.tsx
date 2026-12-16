import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Text, View } from "react-native";
import ProfileScreen from "@/app/(app)/(tabs)/profile";
import AdminRoomScreen from "@/app/(app)/admin-room";
import { RoomCard } from "@/components/room-card";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { AppButton } from "@/components/ui/app-button";
import { authRepository } from "@/features/auth/repository";
import {
  listFacilities,
  updateAdminRoom,
  updateAdminRoomImage,
} from "@/features/admin/repository";
import { ThemeProvider, useTheme } from "@/providers/theme-provider";
import { ToastProvider, useToast } from "@/providers/toast-provider";
import { getPreference, setPreference } from "@/storage/database";
import type { Room } from "@/types/domain";

const mockUpdateAccessToken = jest.fn();
const mockSignOut = jest.fn();
const mockBack = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: mockBack }),
  useLocalSearchParams: () => ({ id: "room-1" }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
}));

jest.mock("@/storage/database", () => ({
  getPreference: jest.fn().mockResolvedValue(null),
  setPreference: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    accessToken: "student-token",
    isAuthenticated: true,
    isSigningOut: false,
    user: { id: "u-1", email: "student@campus.edu", role: mockRole },
    signOut: mockSignOut,
    updateAccessToken: mockUpdateAccessToken,
  }),
}));

jest.mock("@/features/notifications/decision-push-control", () => ({
  DecisionPushControl: () => null,
}));

jest.mock("@/features/auth/repository", () => ({
  authRepository: {
    changePassword: jest.fn(),
  },
}));

jest.mock("@/features/rooms/queries", () => ({
  useRoom: () => ({
    data: { room: mockRoom, stale: false, updatedAt: null },
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

jest.mock("@/features/admin/repository", () => ({
  listFacilities: jest.fn(),
  createAdminRoom: jest.fn(),
  updateAdminRoom: jest.fn(),
  uploadAdminRoomImage: jest.fn(),
  updateAdminRoomImage: jest.fn(),
  reorderAdminRoomImages: jest.fn(),
  deleteAdminRoomImage: jest.fn(),
}));

let mockRole: "STUDENT" | "ADMIN" = "STUDENT";

const mockRoom: Room = {
  id: "room-1",
  code: "R101",
  name: "Seminar Hall",
  location: "Building A",
  capacity: 30,
  description: "Main hall",
  status: "ACTIVE",
  statusNote: null,
  previewImageUrl: "/rooms/room-1/images/img-1?v=1",
  imageCount: 4,
  images: [
    {
      id: "img-1",
      url: "/rooms/room-1/images/img-1?v=1",
      caption: "Old caption",
      sortOrder: 0,
      isCover: true,
    },
  ],
  facilities: [{ id: "f1", name: "Projector" }],
};

const clients: QueryClient[] = [];

function makeClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  return client;
}

function ThemeAndToastProbe() {
  const { mode, resolvedScheme } = useTheme();
  const { showToast } = useToast();
  return (
    <View>
      <Text testID="theme-state">{`${mode}:${resolvedScheme}`}</Text>
      <ThemeSelector />
      <AppButton
        label="Trigger toast"
        onPress={() => showToast("Action completed")}
      />
    </View>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  mockRole = "STUDENT";
  jest.mocked(getPreference).mockResolvedValue(null);
  jest.mocked(listFacilities).mockResolvedValue([{ id: "f1", name: "Projector" }]);
});

afterEach(() => {
  clients.forEach((client) => client.clear());
  clients.length = 0;
});

describe("v1.5 Hardening & UI/UX improvements", () => {
  it("switches and persists Light/Dark/System theme and displays floating Toasts", async () => {
    const screen = await render(
      <ThemeProvider>
        <ToastProvider>
          <ThemeAndToastProbe />
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(screen.getByTestId("theme-state").props.children).toBe(
      "system:light",
    );

    await fireEvent.press(screen.getByLabelText("Theme Dark"));
    expect(screen.getByTestId("theme-state").props.children).toBe("dark:dark");
    expect(setPreference).toHaveBeenCalledWith("theme-mode", "dark");

    await fireEvent.press(screen.getByLabelText("Trigger toast"));
    expect(screen.getByText("Action completed")).toBeTruthy();
  });

  it("renders photo count badge on RoomCard when room has multiple photos", async () => {
    const screen = await render(
      <RoomCard room={mockRoom} onPress={jest.fn()} />,
    );
    expect(screen.getByLabelText("4 photos")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
  });

  it("allows students to change password in ProfileScreen and rotates bearer accessToken", async () => {
    jest.mocked(authRepository.changePassword).mockResolvedValue({
      updated: true,
      accessToken: "rotated-student-token",
    });

    const client = makeClient();
    const screen = await render(
      <ThemeProvider>
        <ToastProvider>
          <QueryClientProvider client={client}>
            <ProfileScreen />
          </QueryClientProvider>
        </ToastProvider>
      </ThemeProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText("Current password"),
      "OldPass123",
    );
    await fireEvent.changeText(
      screen.getByLabelText("New password"),
      "NewPass456",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Confirm new password"),
      "NewPass456",
    );
    await fireEvent.press(screen.getByLabelText("Update password"));

    await waitFor(() =>
      expect(authRepository.changePassword).toHaveBeenCalledWith(
        { currentPassword: "OldPass123", newPassword: "NewPass456" },
        "student-token",
      ),
    );
    await waitFor(() =>
      expect(mockUpdateAccessToken).toHaveBeenCalledWith(
        "rotated-student-token",
      ),
    );
    expect(screen.getByText("Password updated successfully.")).toBeTruthy();
  });

  it("auto-saves dirty photo captions when Save room changes is pressed in AdminRoomScreen", async () => {
    mockRole = "ADMIN";
    jest.mocked(updateAdminRoom).mockResolvedValue({
      ...mockRoom,
      affectedUpcomingReservations: 0,
    });
    jest.mocked(updateAdminRoomImage).mockResolvedValue({
      ...mockRoom,
      images: [{ ...mockRoom.images![0], caption: "Auto-saved caption" }],
    });

    const client = makeClient();
    const screen = await render(
      <QueryClientProvider client={client}>
        <AdminRoomScreen />
      </QueryClientProvider>,
    );

    await fireEvent.changeText(
      screen.getByLabelText("Photo 1 caption"),
      "Auto-saved caption",
    );
    await fireEvent.press(screen.getByLabelText("Save room changes"));

    await waitFor(() =>
      expect(updateAdminRoomImage).toHaveBeenCalledWith(
        "student-token",
        "room-1",
        "img-1",
        { caption: "Auto-saved caption" },
      ),
    );
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
  });
});
