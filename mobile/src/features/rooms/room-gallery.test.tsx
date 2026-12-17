import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import AdminRoomScreen from "@/app/(app)/admin-room";
import RoomDetailScreen from "@/app/(app)/room/[id]";
import {
  deleteAdminRoomImage,
  listFacilities,
  reorderAdminRoomImages,
  updateAdminRoomImage,
  uploadAdminRoomImage,
} from "@/features/admin/repository";
import type { Room } from "@/types/domain";

let mockParams: Record<string, string> = { id: "room-1" };
let mockUserRole: "ADMIN" | "STUDENT" = "ADMIN";
let mockRoomData: { room: Room; stale: boolean; updatedAt: string | null };

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));

jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    accessToken: "token",
    isAuthenticated: true,
    user: { id: "user-1", email: "admin@campus.edu", role: mockUserRole },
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

jest.mock("@/features/reservations/queries", () => ({
  useCreateReservation: () => ({
    mutateAsync: jest.fn(),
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
  RoomScheduleSection: () => null,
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

const roomWithGallery: Room = {
  id: "room-1",
  code: "R101",
  name: "Seminar Hall",
  location: "Building A",
  capacity: 30,
  description: "Bright corner seminar room.",
  status: "ACTIVE",
  statusNote: null,
  previewImageUrl: "/rooms/room-1/images/img-1?v=1",
  images: [
    {
      id: "img-1",
      url: "/rooms/room-1/images/img-1?v=1",
      caption: "Main projector view",
      sortOrder: 0,
      isCover: true,
    },
    {
      id: "img-2",
      url: "/rooms/room-1/images/img-2?v=2",
      caption: "Back seating area",
      sortOrder: 1,
      isCover: false,
    },
  ],
  facilities: [{ id: "f1", name: "Projector" }],
};

const clients: QueryClient[] = [];

function createClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  return client;
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  mockParams = { id: "room-1" };
  mockUserRole = "ADMIN";
  mockRoomData = { room: roomWithGallery, stale: false, updatedAt: null };
  jest.mocked(listFacilities).mockResolvedValue([{ id: "f1", name: "Projector" }]);
});

afterEach(() => {
  clients.forEach((client) => client.clear());
  clients.length = 0;
});

describe("Room gallery CRUD & Student carousel", () => {
  it("supports uploading, caption editing, setting cover, reordering, and deleting photos in AdminRoomScreen", async () => {
    const afterUpload: Room = {
      ...roomWithGallery,
      images: [
        ...(roomWithGallery.images ?? []),
        {
          id: "img-3",
          url: "/rooms/room-1/images/img-3?v=3",
          caption: "Whiteboard corner",
          sortOrder: 2,
          isCover: false,
        },
      ],
    };
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({
      canceled: false,
      assets: [
        {
          uri: "file:///tmp/photo.jpg",
          name: "photo.jpg",
          mimeType: "image/jpeg",
          size: 1024,
          lastModified: 1700000000000,
        },
      ],
    });
    jest.mocked(uploadAdminRoomImage).mockResolvedValue(afterUpload);
    jest.mocked(updateAdminRoomImage).mockResolvedValue({
      ...afterUpload,
      images: afterUpload.images?.map((img) =>
        img.id === "img-2"
          ? { ...img, isCover: true }
          : { ...img, isCover: false },
      ),
    });
    jest.mocked(reorderAdminRoomImages).mockResolvedValue({
      ...afterUpload,
      images: [
        afterUpload.images![1],
        afterUpload.images![0],
        afterUpload.images![2],
      ],
    });
    jest.mocked(deleteAdminRoomImage).mockResolvedValue({
      ...roomWithGallery,
      images: [roomWithGallery.images![1]],
    });

    const client = createClient();
    const screen = await render(
      <QueryClientProvider client={client}>
        <AdminRoomScreen />
      </QueryClientProvider>,
    );

    expect(screen.getByText("2 / 8")).toBeTruthy();
    expect(screen.getByText("Cover")).toBeTruthy();

    // Upload a new photo with caption
    await fireEvent.changeText(
      screen.getByLabelText("New photo caption (optional)"),
      "Whiteboard corner",
    );
    await fireEvent.press(screen.getByLabelText("+ Add photo"));
    await waitFor(() =>
      expect(uploadAdminRoomImage).toHaveBeenCalledWith(
        "token",
        "room-1",
        {
          uri: "file:///tmp/photo.jpg",
          name: "photo.jpg",
          mimeType: "image/jpeg",
          file: undefined,
        },
        { caption: "Whiteboard corner", isCover: false },
      ),
    );
    await waitFor(() => expect(screen.getByText("3 / 8")).toBeTruthy());

    // Set photo #2 as cover
    await fireEvent.press(screen.getByLabelText("Set photo 2 as cover"));
    await waitFor(() =>
      expect(updateAdminRoomImage).toHaveBeenCalledWith(
        "token",
        "room-1",
        "img-2",
        { isCover: true },
      ),
    );

    // Edit caption on photo #1
    await fireEvent.changeText(
      screen.getByLabelText("Photo 1 caption"),
      "Updated front view",
    );
    await fireEvent.press(screen.getByLabelText("Save caption for photo 1"));
    await waitFor(() =>
      expect(updateAdminRoomImage).toHaveBeenCalledWith(
        "token",
        "room-1",
        "img-1",
        { caption: "Updated front view" },
      ),
    );

    // Move photo #2 up
    await fireEvent.press(screen.getByLabelText("Move photo 2 up"));
    await waitFor(() =>
      expect(reorderAdminRoomImages).toHaveBeenCalledWith("token", "room-1", [
        "img-2",
        "img-1",
        "img-3",
      ]),
    );

    // Delete photo #1 with confirmation dialog
    await fireEvent.press(screen.getByLabelText("Remove photo 1"));
    await waitFor(() =>
      expect(screen.getByText("Remove room photo?")).toBeTruthy(),
    );
    await fireEvent.press(screen.getByLabelText("Remove photo"));
    await waitFor(() =>
      expect(deleteAdminRoomImage).toHaveBeenCalledWith(
        "token",
        "room-1",
        "img-2",
      ),
    );
  });

  it("renders swipeable multi-photo gallery and fullscreen lightbox in RoomDetailScreen", async () => {
    mockUserRole = "STUDENT";
    const screen = await render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><RoomDetailScreen /></QueryClientProvider>,
    );

    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(screen.getByText("Main projector view")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Preview photo of Seminar Hall"));
    await waitFor(() =>
      expect(screen.getByLabelText("Close photo preview")).toBeTruthy(),
    );

    await fireEvent.press(screen.getByLabelText("Next photo"));
    await waitFor(() =>
      expect(screen.getAllByText("2 / 2").length).toBeGreaterThan(0),
    );
    expect(screen.getAllByText("Back seating area").length).toBeGreaterThan(0);

    await fireEvent.press(screen.getByLabelText("Close photo preview"));
    await waitFor(() =>
      expect(screen.queryByLabelText("Close photo preview")).toBeNull(),
    );
  });
});

jest.mock("@/features/room-workflows/queries", () => ({ useWaitlist: () => ({ data: undefined }) }));
