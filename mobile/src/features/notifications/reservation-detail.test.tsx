import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import ReservationDetailScreen from "@/app/(app)/reservation/[id]";
import type { Reservation } from "@/types/domain";

const ownReservation: Reservation = {
  id: "mine", startsAt: "2030-01-01T09:00:00.000Z", endsAt: "2030-01-01T10:00:00.000Z",
  status: "REJECTED", cancelledAt: null, createdAt: "2029-12-01T00:00:00.000Z",
  rejectionReason: "Document is incomplete.",
  room: { id: "room", code: "A1", name: "Study Room", location: "Library", capacity: 8 },
};
const mockPush = jest.fn();
let mockId = "mine";
let mockReservations: Reservation[] = [ownReservation];

jest.mock("@/features/booking-tools/change-list", () => ({ ChangeList: () => null }));
jest.mock("@/features/rooms/booking-context", () => ({ useBookingContext: () => ({ data: "Asia/Jakarta", refetch: jest.fn() }) }));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("@/features/reservations/queries", () => ({ useReservation: (id: string) => ({ data: { reservation: mockReservations.find((item) => item.id === id), stale: false }, isLoading: false, error: null }) }));

beforeEach(() => { mockId = "mine"; mockReservations = [ownReservation]; });

it("shows the matching reservation and its decision", async () => {
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  expect(screen.getByText("Study Room")).toBeTruthy();
  expect(screen.getByText("Status: Rejected")).toBeTruthy();
  expect(screen.getByText("Reason: Document is incomplete.")).toBeTruthy();
});

it("does not expose a reservation missing from the signed-in account", async () => {
  mockId = "another-account";
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  expect(screen.getByText("This reservation is unavailable for this account.")).toBeTruthy();
  expect(screen.queryByText("Study Room")).toBeNull();
});

it("opens the scanner for an eligible confirmed booking", async () => {
  const now = Date.now();
  mockReservations = [{ ...ownReservation, status: "CONFIRMED", checkInWindow: {
    opensAt: new Date(now - 60_000).toISOString(), closesAt: new Date(now + 60_000).toISOString(),
  } }];
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  await fireEvent.press(screen.getByLabelText("Scan QR to check in"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/scan", params: { reservationId: "mine" } });
});

it.each([-16, 16])("hides check-in when the start is %s minutes from now", async (minutes) => {
  const start = Date.now() + minutes * 60_000;
  mockReservations = [{ ...ownReservation, status: "CONFIRMED", checkInWindow: {
    opensAt: new Date(start - 900_000).toISOString(), closesAt: new Date(start + 900_000).toISOString(),
  } }];
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  expect(screen.queryByLabelText("Scan QR to check in")).toBeNull();
});

jest.mock("@/providers/auth-provider", () => ({ useAuth: () => ({ accessToken: "token" }) }));

const mockCheckout = jest.fn().mockResolvedValue({});
jest.mock("@/lib/api", () => ({ apiRequest: (...args: unknown[]) => mockCheckout(...args) }));
jest.mock("@/features/reminders/reminders", () => ({ cancelReminder: jest.fn().mockResolvedValue(undefined) }));

it("confirms checkout for a checked-in reservation", async () => {
  mockReservations = [{ ...ownReservation, status: "CONFIRMED",
    startsAt: new Date(Date.now() - 60_000).toISOString(), checkedInAt: new Date().toISOString(),
    endsAt: new Date(Date.now() + 60_000).toISOString(),
  }];
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  await fireEvent.press(screen.getByLabelText("Finish using room"));
  expect(mockCheckout).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Check out"));
  await waitFor(() => expect(mockCheckout).toHaveBeenCalledWith(
    "/reservations/mine/check-out", { method: "POST" }, "token",
  ));
});

it("confirms cancellation directly from the reservation detail screen", async () => {
  mockCheckout.mockClear();
  mockReservations = [{
    ...ownReservation,
    status: "CONFIRMED",
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + 7_200_000).toISOString(),
  }];
  const screen = await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } } })}><ReservationDetailScreen /></QueryClientProvider>);
  const cancelButtons = screen.getAllByLabelText("Cancel reservation");
  await fireEvent.press(cancelButtons[0]);
  expect(mockCheckout).not.toHaveBeenCalled();
  const confirmButtons = screen.getAllByLabelText("Cancel reservation");
  await fireEvent.press(confirmButtons[confirmButtons.length - 1]);
  await waitFor(() => expect(mockCheckout).toHaveBeenCalledWith(
    "/reservations/mine/cancel", { method: "PATCH" }, "token",
  ));
});
