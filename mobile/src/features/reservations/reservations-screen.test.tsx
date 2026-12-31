import { fireEvent, render } from "@testing-library/react-native";
import ReservationsScreen from "@/app/(app)/(tabs)/reservations";
import { LanguageProvider } from "@/providers/language-provider";
import type { Reservation } from "@/types/domain";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
const mockRefetchReservations = jest.fn();
const mockRefetchCampus = jest.fn();
let mockZone: string | undefined;
jest.mock("@/features/rooms/booking-context", () => ({ useBookingContext: () => ({ data: mockZone, refetch: mockRefetchCampus }) }));
jest.mock("@/storage/database", () => ({ getPreference: jest.fn(async () => "id"), setPreference: jest.fn() }));
const mockReservationsQuery: {
  data:
    | {
        reservations: Reservation[];
        stale: boolean;
        updatedAt: string | null;
      }
    | undefined;
  error: Error | null;
  isLoading: boolean;
  isFetching: boolean;
  refetch: jest.Mock;
} = {
  data: undefined,
  error: null,
  isLoading: false,
  isFetching: false,
  refetch: mockRefetchReservations,
};
const mockCancellation: {
  error: Error | null;
  isPending: boolean;
  variables: string | undefined;
  mutateAsync: jest.Mock;
  reset: jest.Mock;
} = {
  error: null,
  isPending: false,
  variables: undefined,
  mutateAsync: jest.fn(),
  reset: jest.fn(),
};

const confirmedReservation: Reservation = {
  id: "reservation-1",
  startsAt: "2030-01-01T02:00:00.000Z",
  endsAt: "2030-01-01T03:00:00.000Z",
  status: "CONFIRMED",
  cancelledAt: null,
  createdAt: "2029-12-01T00:00:00.000Z",
  room: {
    id: "room-1",
    code: "A1",
    name: "Campus Room",
    location: "Main building",
    capacity: 10,
  },
};

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: { id: "user", email: "student@example.test", role: "STUDENT" } }),
}));
jest.mock("@/features/reservations/queries", () => ({
  useReservations: () => mockReservationsQuery,
  useCancelReservation: () => mockCancellation,
}));

beforeEach(() => {
  mockZone = "Asia/Makassar";
  mockRefetchCampus.mockReset();
  mockReservationsQuery.data = {
    reservations: [confirmedReservation],
    stale: false,
    updatedAt: null,
  };
  mockReservationsQuery.error = null;
  mockReservationsQuery.isLoading = false;
  mockReservationsQuery.isFetching = false;
  mockCancellation.error = null;
  mockCancellation.isPending = false;
  mockCancellation.variables = undefined;
  mockCancellation.mutateAsync.mockReset();
  mockCancellation.reset.mockReset();
  mockRefetchReservations.mockReset();
  mockPush.mockReset();
});

it("keeps an account containing only no-shows visible in history", async () => {
  mockReservationsQuery.data = { reservations: [{ ...confirmedReservation, status: "NO_SHOW" }], stale: false, updatedAt: null };
  const screen = await render(<ReservationsScreen />);
  expect(screen.getByText("No-show")).toBeTruthy();
  expect(screen.getByText("Campus Room")).toBeTruthy();
  expect(screen.queryByText("No reservations yet")).toBeNull();
});

it("opens a booking from its card", async () => {
  const screen = await render(<ReservationsScreen />);
  await fireEvent.press(screen.getByLabelText("View booking"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/reservation/[id]", params: { id: "reservation-1" } });
});

it("shows a check-in action during the allowed window", async () => {
  const now = Date.now();
  mockReservationsQuery.data = { reservations: [{ ...confirmedReservation, checkInWindow: {
    opensAt: new Date(now - 60_000).toISOString(), closesAt: new Date(now + 60_000).toISOString(),
  } }], stale: false, updatedAt: null };
  const screen = await render(<ReservationsScreen />);
  await fireEvent.press(screen.getByLabelText("Check in"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/scan", params: { reservationId: "reservation-1" } });
});

it("prompts to refresh an overdue pending request without claiming it is expired", async () => {
  mockReservationsQuery.data!.reservations = [{ ...confirmedReservation, status: "PENDING", pendingExpiresAt: new Date(Date.now() - 60_000).toISOString() }];
  const screen = await render(<LanguageProvider><ReservationsScreen /></LanguageProvider>);
  expect(await screen.findByText("Batas persetujuan sudah lewat. Muat ulang untuk memastikan status.")).toBeTruthy();
  expect(screen.queryByText("Kedaluwarsa")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Muat ulang reservasi"));
  expect(mockRefetchReservations).toHaveBeenCalled();
  expect(mockRefetchCampus).toHaveBeenCalled();
});

it("does not open the scanner on offline data or without a campus zone", async () => {
  const now = Date.now();
  mockReservationsQuery.data = { reservations: [{ ...confirmedReservation, checkInWindow: {
    opensAt: new Date(now - 60_000).toISOString(), closesAt: new Date(now + 60_000).toISOString(),
  } }], stale: true, updatedAt: null };
  const screen = await render(<ReservationsScreen />);
  expect(screen.queryByLabelText("Check in")).toBeNull();
  mockReservationsQuery.data.stale = false;
  mockZone = undefined;
  await screen.rerender(<ReservationsScreen />);
  expect(screen.queryByLabelText("Check in")).toBeNull();
  expect(screen.getByLabelText("Refresh booking")).toBeTruthy();
});

describe("ReservationsScreen primary states", () => {
  it.each([null, undefined, "", "   "])("shows a fallback for a rejected reservation with reason %p", async (rejectionReason) => {
    mockReservationsQuery.data = { reservations: [{ ...confirmedReservation, status: "REJECTED", rejectionReason }], stale: true, updatedAt: "2026-11-20T00:00:00Z" };
    const screen = await render(<ReservationsScreen />);
    expect(screen.getByText("Reason: No reason provided")).toBeTruthy();
  });

  it("shows a rejected reason but never exposes it on other statuses", async () => {
    mockReservationsQuery.data = { reservations: [{ ...confirmedReservation, status: "REJECTED", rejectionReason: "Missing signature" }], stale: false, updatedAt: null };
    const screen = await render(<ReservationsScreen />);
    expect(screen.getByLabelText("Rejection reason: Missing signature")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Request this room again"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/room/[id]", params: { id: "room-1" } });
    mockReservationsQuery.data.reservations[0].status = "CONFIRMED";
    await screen.rerender(<ReservationsScreen />);
    expect(screen.queryByText("Reason: Missing signature")).toBeNull();
  });
  it("renders the initial loading state", async () => {
    mockReservationsQuery.data = undefined;
    mockReservationsQuery.isLoading = true;
    const screen = await render(<ReservationsScreen />);
    expect(screen.getByLabelText("Loading your reservations...")).toBeTruthy();
  });

  it("renders reservations after data loads", async () => {
    const screen = await render(<ReservationsScreen />);
    expect(screen.getByText("Campus Room")).toBeTruthy();
    expect(screen.getByText("Approved")).toBeTruthy();
    expect(screen.getByLabelText(/Room A1, Campus Room, .*Approved/)).toBeTruthy();
  });

  it("renders the empty state", async () => {
    mockReservationsQuery.data = {
      reservations: [],
      stale: false,
      updatedAt: null,
    };
    const screen = await render(<ReservationsScreen />);
    expect(
      screen.getByText("No reservations yet"),
    ).toBeTruthy();
    expect(
      screen.getByText("Choose a time and find a room that works for you."),
    ).toBeTruthy();
  });

  it("renders an error and retries the reservations query", async () => {
    mockReservationsQuery.data = undefined;
    mockReservationsQuery.error = new Error(
      "Reservations could not be loaded.",
    );
    const screen = await render(<ReservationsScreen />);
    await fireEvent.press(screen.getByLabelText("Try again"));
    expect(screen.getByText("The request could not be completed. Try again.")).toBeTruthy();
    expect(mockRefetchReservations).toHaveBeenCalledTimes(1);
  });

  it("disables cancellation controls while submit is pending", async () => {
    const screen = await render(<ReservationsScreen />);

    await fireEvent.press(screen.getByLabelText("Cancel reservation"));
    mockCancellation.isPending = true;
    mockCancellation.variables = confirmedReservation.id;
    await screen.rerender(<ReservationsScreen />);
    const pendingControls = screen.getAllByLabelText("Cancel reservation");
    expect(
      pendingControls.every(
        (control) => control.props.accessibilityState?.disabled === true,
      ),
    ).toBe(true);

    await fireEvent.press(pendingControls.at(-1)!);
    expect(mockCancellation.mutateAsync).not.toHaveBeenCalled();
  });
});

jest.mock("@/features/room-workflows/queries", () => ({
  useInbox: () => ({ data: { unread: 2 } }),
  useInboxUnreadCount: () => ({ data: { unread: 2 } }),
  useWaitlist: () => ({ data: { enabled: true, items: [] } }),
}));

it("links to the notification inbox and waitlist", async () => {
  const screen = await render(<ReservationsScreen />);
  await fireEvent.press(screen.getByText("Notifications (2 unread)"));
  await fireEvent.press(screen.getByText("Waitlist"));
  expect(mockPush).toHaveBeenCalledWith("/(app)/inbox");
  expect(mockPush).toHaveBeenCalledWith("/(app)/waitlist");
});
