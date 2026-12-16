import { fireEvent, render } from "@testing-library/react-native";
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
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock("@/features/reservations/queries", () => ({ useReservation: (id: string) => ({ data: { reservation: mockReservations.find((item) => item.id === id), stale: false }, isLoading: false, error: null }) }));

beforeEach(() => { mockId = "mine"; mockReservations = [ownReservation]; });

it("shows the matching reservation and its decision", async () => {
  const screen = await render(<ReservationDetailScreen />);
  expect(screen.getByText("Study Room")).toBeTruthy();
  expect(screen.getByText("Status: rejected")).toBeTruthy();
  expect(screen.getByText("Reason: Document is incomplete.")).toBeTruthy();
});

it("does not expose a reservation missing from the signed-in account", async () => {
  mockId = "another-account";
  const screen = await render(<ReservationDetailScreen />);
  expect(screen.getByText("This reservation is unavailable for this account.")).toBeTruthy();
  expect(screen.queryByText("Study Room")).toBeNull();
});

it("opens the scanner for an eligible confirmed booking", async () => {
  mockReservations = [{ ...ownReservation, status: "CONFIRMED", startsAt: new Date(Date.now() + 5 * 60_000).toISOString() }];
  const screen = await render(<ReservationDetailScreen />);
  await fireEvent.press(screen.getByLabelText("Scan QR to check in"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/scan", params: { reservationId: "mine" } });
});

it.each([-16, 16])("hides check-in when the start is %s minutes from now", async (minutes) => {
  mockReservations = [{ ...ownReservation, status: "CONFIRMED", startsAt: new Date(Date.now() + minutes * 60_000).toISOString() }];
  const screen = await render(<ReservationDetailScreen />);
  expect(screen.queryByLabelText("Scan QR to check in")).toBeNull();
});
