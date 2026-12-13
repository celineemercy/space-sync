import { fireEvent, render } from "@testing-library/react-native";
import SavedRoomsScreen from "@/app/(app)/(tabs)/saved";
import type { SavedRoom } from "@/features/saved-rooms/model";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

const savedRoom: SavedRoom = {
  id: "room-1",
  roomId: "room-1",
  code: "A1",
  name: "Campus Room",
  location: "Main building",
  capacity: 10,
  note: "Quiet after lunch",
  createdAt: "2030-01-01T00:00:00.000Z",
  updatedAt: "2030-01-01T00:00:00.000Z",
};

const mockRefetch = jest.fn();
const mockSavedRoomsQuery: {
  data: SavedRoom[] | undefined;
  error: Error | null;
  isLoading: boolean;
  isFetching: boolean;
  refetch: jest.Mock;
} = {
  data: undefined,
  error: null,
  isLoading: false,
  isFetching: false,
  refetch: mockRefetch,
};
const mockUpdate = {
  error: null as Error | null,
  isPending: false,
  mutateAsync: jest.fn(),
  reset: jest.fn(),
};
const mockDelete = {
  error: null as Error | null,
  isPending: false,
  mutateAsync: jest.fn(),
  reset: jest.fn(),
};

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: { id: "user", email: "student@example.test" } }),
}));
jest.mock("@/features/saved-rooms/queries", () => ({
  useSavedRooms: () => mockSavedRoomsQuery,
  useUpdateSavedRoom: () => mockUpdate,
  useDeleteSavedRoom: () => mockDelete,
}));

beforeEach(() => {
  mockSavedRoomsQuery.data = [savedRoom];
  mockSavedRoomsQuery.error = null;
  mockSavedRoomsQuery.isLoading = false;
  mockSavedRoomsQuery.isFetching = false;
  mockRefetch.mockReset();
  mockPush.mockReset();
  mockUpdate.error = null;
  mockUpdate.isPending = false;
  mockUpdate.mutateAsync.mockReset().mockResolvedValue(savedRoom);
  mockUpdate.reset.mockReset();
  mockDelete.error = null;
  mockDelete.isPending = false;
  mockDelete.mutateAsync.mockReset().mockResolvedValue(undefined);
  mockDelete.reset.mockReset();
});

it("reads saved rooms from local persistence", async () => {
  const screen = await render(<SavedRoomsScreen />);

  expect(screen.getByText("Campus Room")).toBeTruthy();
  expect(screen.getByText("Quiet after lunch")).toBeTruthy();
});

it("filters saved rooms by note and reports the result count", async () => {
  const screen = await render(<SavedRoomsScreen />);
  await fireEvent.changeText(screen.getByLabelText("Search saved rooms"), "quiet");
  expect(screen.getByText("Campus Room")).toBeTruthy();
  expect(screen.getByText("1 saved room")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Search saved rooms"), "missing");
  expect(screen.getByText("No matching saved rooms")).toBeTruthy();
});

it("opens a saved room's details", async () => {
  const screen = await render(<SavedRoomsScreen />);
  await fireEvent.press(screen.getByLabelText("View Campus Room"));
  expect(mockPush).toHaveBeenCalledWith({
    pathname: "/(app)/room/[id]",
    params: { id: "room-1" },
  });
});

it("renders an empty state when nothing is saved", async () => {
  mockSavedRoomsQuery.data = [];
  const screen = await render(<SavedRoomsScreen />);

  expect(screen.getByText("No saved rooms yet")).toBeTruthy();
});

it("updates a personal note", async () => {
  const screen = await render(<SavedRoomsScreen />);

  await fireEvent.press(screen.getByLabelText("Edit note"));
  await fireEvent.changeText(
    screen.getByLabelText("Note for Campus Room"),
    "Bring an HDMI adapter",
  );
  await fireEvent.press(screen.getByLabelText("Save changes"));

  expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({
    id: savedRoom.id,
    note: "Bring an HDMI adapter",
  });
});

it("offers Add note and the 200-character editor for a room without a note", async () => {
  mockSavedRoomsQuery.data = [{ ...savedRoom, note: "" }];
  const screen = await render(<SavedRoomsScreen />);
  await fireEvent.press(screen.getByLabelText("Add note"));
  expect(screen.getByLabelText("Note for Campus Room").props.maxLength).toBe(200);
  await fireEvent.changeText(screen.getByLabelText("Note for Campus Room"), "Bring an adapter");
  await fireEvent.press(screen.getByLabelText("Save changes"));
  expect(mockUpdate.mutateAsync).toHaveBeenCalledWith({ id: savedRoom.id, note: "Bring an adapter" });
});

it("deletes a saved room after confirmation", async () => {
  const screen = await render(<SavedRoomsScreen />);

  await fireEvent.press(screen.getByLabelText("Remove Campus Room"));
  expect(screen.getByText("Remove this saved room?")).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Remove saved room"));

  expect(mockDelete.mutateAsync).toHaveBeenCalledWith(savedRoom.id);
});
