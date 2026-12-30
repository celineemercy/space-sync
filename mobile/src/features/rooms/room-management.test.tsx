import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { RoomCard } from "@/components/room-card";
import RoomDetailScreen from "@/app/(app)/room/[id]";
import AdminScreen from "@/app/(app)/admin";
import {
  getAdminStats,
  listAdminRequests,
  listAdminRooms,
  updateAdminRoom,
} from "@/features/admin/repository";
import type { Room } from "@/types/domain";
import { toCampusLabel } from "@/lib/date-time";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockReserve = jest.fn();
const mockRoomSchedule = jest.fn<null, [unknown]>(() => null);
let mockParams: Record<string, string> = { id: "room-1" };
let mockUserRole: "STUDENT" | "ADMIN" = "STUDENT";
let mockRoomData: { room: Room; stale: boolean; updatedAt: string | null };

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    accessToken: "token",
    isAuthenticated: true,
    user: { id: "user-1", email: "user@space-sync.test", role: mockUserRole },
    signOut: jest.fn(),
  }),
}));
jest.mock("@/features/rooms/queries", () => ({
  useRoom: () => ({
    data: mockRoomData,
    isLoading: false,
    isFetching: false,
    error: null,
    refetch: jest.fn(),
  }),
}));
jest.mock("@/features/rooms/booking-context", () => ({
  useBookingContext: () => ({ data: "Asia/Makassar", error: null, isFetching: false, refetch: jest.fn() }),
}));
jest.mock("@/features/reservations/queries", () => ({
  useCreateReservation: () => ({
    mutateAsync: mockReserve,
    isPending: false,
    error: null,
    reset: jest.fn(),
  }),
}));
jest.mock("@/features/saved-rooms/queries", () => ({
  useSavedRooms: () => ({ data: [], isLoading: false, error: null }),
  useSaveRoom: () => ({ mutateAsync: jest.fn(), isPending: false, error: null }),
}));
jest.mock("@/features/rooms/room-schedule", () => ({
  RoomScheduleSection: (props: unknown) => mockRoomSchedule(props),
}));
jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("@/features/admin/repository", () => ({
  listAdminRequests: jest.fn(),
  getAdminStats: jest.fn(),
  decideRequest: jest.fn(),
  listAdminRooms: jest.fn(),
  updateAdminRoom: jest.fn(),
}));

const activeRoom: Room = {
  id: "room-1",
  code: "R101",
  name: "Seminar Hall",
  location: "Building A",
  capacity: 30,
  description: "Bright corner seminar room.",
  status: "ACTIVE",
  statusNote: null,
  previewImageUrl: "/rooms/room-1/preview?v=1",
  facilities: [{ id: "f1", name: "Projector" }],
};

const renovationRoom: Room = {
  ...activeRoom,
  id: "room-2",
  code: "R202",
  name: "Design Lab",
  status: "MAINTENANCE",
  statusNote: "New flooring until Friday",
};

const clients: QueryClient[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  mockParams = { id: "room-1" };
  mockUserRole = "STUDENT";
  mockRoomData = { room: activeRoom, stale: false, updatedAt: null };
  jest.mocked(listAdminRequests).mockResolvedValue({ items: [], total: 0, page: 1 });
  jest.mocked(getAdminStats).mockResolvedValue({
    timeZone: "Asia/Jakarta",
    date: "2026-12-13",
    weekStart: "2026-12-07",
    pendingToday: 0,
    confirmedThisWeek: 0,
    busiestRoom: null,
  });
  jest.mocked(listAdminRooms).mockResolvedValue([activeRoom, renovationRoom]);
  jest.mocked(updateAdminRoom).mockResolvedValue({ ...activeRoom, status: "MAINTENANCE" });
});

afterEach(() => {
  clients.forEach((client) => client.clear());
  clients.length = 0;
});

describe("v1.3 Room preview, renovation mode, inline booking, and admin rooms tab", () => {
  it("renders preview photo and renovation status banner on RoomCard", async () => {
    const screen = await render(<RoomCard room={renovationRoom} onPress={jest.fn()} />);
    expect(screen.getByLabelText("Preview photo of Design Lab")).toBeTruthy();
    expect(screen.getByText("Under renovation")).toBeTruthy();
    expect(screen.getByText("New flooring until Friday")).toBeTruthy();
  });

  it("shows inline booking time controls on RoomDetailScreen even without Search params, and blocks renovation rooms", async () => {
    const activeScreen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><RoomDetailScreen /></QueryClientProvider>);
    expect(activeScreen.getByText("Request this room")).toBeTruthy();
    expect(activeScreen.getByText("1 · Booking time")).toBeTruthy();
    expect(activeScreen.getByLabelText("Attach PDF or image")).toBeTruthy();

    mockRoomData = { room: renovationRoom, stale: false, updatedAt: null };
    const maintenanceScreen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><RoomDetailScreen /></QueryClientProvider>);
    expect(maintenanceScreen.getByText("Room under renovation")).toBeTruthy();
    expect(maintenanceScreen.getByText("New flooring until Friday")).toBeTruthy();
    expect(maintenanceScreen.queryByText("Request this room")).toBeNull();
  });

  it("hides student booking form for admins and handles malformed preset params safely", async () => {
    mockUserRole = "ADMIN";
    mockParams = { id: "room-1", startsAt: "not-a-date", endsAt: "also-bad" };
    const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><RoomDetailScreen /></QueryClientProvider>);
    expect(screen.getByText("Admin preview")).toBeTruthy();
    expect(screen.queryByText("Request this room")).toBeNull();
  });

  it("keeps a Makassar slot consistent between the schedule, confirmation and reservation payload", async () => {
    const start = new Date(Date.now() + 86_400_000);
    start.setUTCHours(16, 15, 0, 0);
    const end = new Date(+start + 3_600_000);
    mockParams = { id: "room-1", startsAt: start.toISOString(), endsAt: end.toISOString() };
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValueOnce({ canceled: false, assets: [
      { uri: "file:///permission.pdf", name: "permission.pdf", mimeType: "application/pdf", lastModified: 0 },
    ] });
    const client = new QueryClient();
    clients.push(client);
    const screen = await render(<QueryClientProvider client={client}><RoomDetailScreen /></QueryClientProvider>);
    expect(mockRoomSchedule).toHaveBeenCalledWith(expect.objectContaining({
      focusedDate: new Date(+start + 86_400_000).toISOString().slice(0, 10),
      focusedTimeRange: expect.stringMatching(/00[.:]15.*01[.:]15/),
    }));
    await fireEvent.changeText(screen.getByLabelText("Purpose *"), "Robotics workshop");
    await fireEvent.changeText(screen.getByLabelText("Expected attendees * (max 30)"), "10");
    await fireEvent.press(screen.getByLabelText("Attach PDF or image"));
    await screen.findByText("permission.pdf");
    await fireEvent.press(screen.getByLabelText("Review & submit"));
    expect(await screen.findByText(new RegExp(`will be reserved from ${toCampusLabel(start, "Asia/Makassar")}`))).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Submit request"));
    expect(mockReserve).toHaveBeenCalledWith(expect.objectContaining({ startsAt: mockParams.startsAt, endsAt: mockParams.endsAt }));
  });

  it("lets admins switch to the Rooms tab, add rooms, and toggle renovation status", async () => {
    mockUserRole = "ADMIN";
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
        mutations: { retry: false, gcTime: Infinity },
      },
    });
    clients.push(client);
    const screen = await render(
      <QueryClientProvider client={client}>
        <AdminScreen />
      </QueryClientProvider>,
    );

    await fireEvent.press(screen.getByLabelText("Rooms"));
    await waitFor(() => expect(screen.getByText("Seminar Hall")).toBeTruthy());
    expect(screen.getByText("Design Lab")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Add new room"));
    expect(mockPush).toHaveBeenCalledWith("/(app)/admin-room");

    await fireEvent.press(screen.getByLabelText("Set R101 to renovation"));
    await waitFor(() =>
      expect(updateAdminRoom).toHaveBeenCalledWith("token", "room-1", {
        status: "MAINTENANCE",
        statusNote: "Temporarily closed for renovation.",
      }),
    );
  });
});

jest.mock("@/features/room-workflows/queries", () => ({ useWaitlist: () => ({ data: undefined }) }));
