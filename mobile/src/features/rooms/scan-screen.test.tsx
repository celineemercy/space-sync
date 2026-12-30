import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import ScanRoomScreen from "@/app/(app)/scan";

const mockReplace = jest.fn();
const mockRefetch = jest.fn();
const mockCheckIn = jest.fn();
const mockCheckInByRoom = jest.fn();
const mockRequestPermission = jest.fn();
let mockReservationId: string | undefined;
let mockPermission = { granted: true, canAskAgain: true };
jest.mock("expo-router", () => ({
  useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => ({ reservationId: mockReservationId }),
}));
jest.mock("@/features/reservations/queries", () => ({
  useCheckInReservation: () => ({ mutateAsync: mockCheckIn }),
  useCheckInByRoom: () => ({ mutateAsync: mockCheckInByRoom }),
}));
jest.mock("@/features/rooms/queries", () => ({ useRooms: () => ({ data: { rooms: [] }, refetch: mockRefetch }) }));
jest.mock("expo-camera", () => {
  const { View } = jest.requireActual("react-native");
  return { CameraView: (props: object) => <View testID="camera" {...props} />, useCameraPermissions: () => [mockPermission, mockRequestPermission] };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockReservationId = undefined;
  mockPermission = { granted: true, canAskAgain: true };
  mockCheckIn.mockReset().mockResolvedValue({ checkedInAt: new Date().toISOString() });
  mockCheckInByRoom.mockReset().mockResolvedValue({ id: "booking-quick", checkedInAt: new Date().toISOString() });
});

it("supports quick check-in by room code when toggled from general scan mode", async () => {
  mockRefetch.mockResolvedValue({ data: { rooms: [{ id: "room", code: "A1" }], stale: false } });
  const screen = await render(<ScanRoomScreen />);
  await fireEvent.press(screen.getByText("Quick check-in"));
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "space-sync:room:A1" });
  await waitFor(() => expect(mockCheckInByRoom).toHaveBeenCalledWith({ roomCode: "A1" }));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: "/(app)/reservation/[id]", params: { id: "booking-quick" } });
});

it("checks in the selected booking and returns to its details", async () => {
  mockReservationId = "booking-1";
  mockRefetch.mockResolvedValue({ data: { rooms: [{ id: "room", code: "A1" }], stale: false } });
  const screen = await render(<ScanRoomScreen />);
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "space-sync:room:A1" });
  await waitFor(() => expect(mockCheckIn).toHaveBeenCalledWith({ reservationId: "booking-1", roomCode: "A1" }));
  expect(mockReplace).toHaveBeenCalledWith({ pathname: "/(app)/reservation/[id]", params: { id: "booking-1" } });
});

it("shows check-in failures and allows another scan", async () => {
  mockReservationId = "booking-1";
  mockRefetch.mockResolvedValue({ data: { rooms: [{ id: "room", code: "A1" }], stale: false } });
  mockCheckIn.mockRejectedValueOnce(new Error("Outside check-in window"));
  const screen = await render(<ScanRoomScreen />);
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "A1" });
  await waitFor(() => expect(screen.getByText("Outside check-in window")).toBeTruthy());
  expect(mockReplace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Scan another code"));
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "A1" });
  await waitFor(() => expect(mockReplace).toHaveBeenCalled());
});

it("keeps check-in available to retry after camera permission is denied", async () => {
  mockReservationId = "booking-1";
  mockPermission = { granted: false, canAskAgain: true };
  const screen = await render(<ScanRoomScreen />);
  expect(screen.queryByTestId("camera")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Allow camera"));
  expect(mockRequestPermission).toHaveBeenCalledTimes(1);
  expect(mockCheckIn).not.toHaveBeenCalled();
});

it("ignores repeated camera events while fetching a new room", async () => {
  let finish!: (value: unknown) => void;
  mockRefetch.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const screen = await render(<ScanRoomScreen />);
  const scan = screen.getByTestId("camera").props.onBarcodeScanned;
  await act(async () => { scan({ data: "NEW-1" }); scan({ data: "NEW-1" }); });
  expect(mockRefetch).toHaveBeenCalledTimes(1);
  await act(async () => finish({ data: { rooms: [{ id: "new", code: "NEW-1" }], stale: false } }));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ pathname: "/(app)/room/[id]", params: { id: "new" } }));
});

it("shows a refresh error for stale fallback data and allows another scan", async () => {
  mockRefetch.mockResolvedValue({ data: { rooms: [], stale: true } });
  const screen = await render(<ScanRoomScreen />);
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "NEW-1" });
  await waitFor(() => expect(screen.getByText(/Could not refresh rooms/)).toBeTruthy());
  await fireEvent.press(screen.getByText("Scan another code"));
  expect(screen.queryByText(/Could not refresh rooms/)).toBeNull();
});

it.each(["cancel", "unmount"])("does not navigate when the scanner is left via %s during a lookup", async (action) => {
  let finish!: (value: unknown) => void;
  mockRefetch.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  const screen = await render(<ScanRoomScreen />);
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", { data: "NEW-1" });
  if (action === "cancel") await fireEvent.press(screen.getByLabelText("Cancel scanning"));
  else await screen.unmount();
  await act(async () => finish({ data: { rooms: [{ id: "new", code: "NEW-1" }], stale: false } }));
  expect(mockReplace).not.toHaveBeenCalled();
});

it.each([false, true])("submits a dynamic QR without a room-list lookup (targeted=%s)", async (targeted) => {
  if (targeted) mockReservationId = "booking-1";
  const screen = await render(<ScanRoomScreen />);
  if (!targeted) await fireEvent.press(screen.getByText("Quick check-in"));
  const checkInToken = `1893456000000.${"a".repeat(43)}`;
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", {
    data: `space-sync:check-in:A%201:${checkInToken}`,
  });
  expect(mockRefetch).not.toHaveBeenCalled();
  if (targeted) {
    expect(mockCheckIn).toHaveBeenCalledWith({ reservationId: "booking-1", roomCode: "A 1", checkInToken });
  } else {
    expect(mockCheckInByRoom).toHaveBeenCalledWith({ roomCode: "A 1", checkInToken });
  }
});

it("shows invalid-QR error instead of network error on malformed percent-encoding in dynamic QR", async () => {
  const screen = await render(<ScanRoomScreen />);
  const checkInToken = `1893456000000.${"a".repeat(43)}`;
  await fireEvent(screen.getByTestId("camera"), "barcodeScanned", {
    data: `space-sync:check-in:%E0%A4%A:${checkInToken}`,
  });
  await waitFor(() =>
    expect(screen.getByText(/does not match a space-sync room/i)).toBeTruthy(),
  );
  expect(mockCheckIn).not.toHaveBeenCalled();
  expect(mockCheckInByRoom).not.toHaveBeenCalled();
});
