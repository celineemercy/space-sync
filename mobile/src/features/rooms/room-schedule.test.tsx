import { fireEvent, render } from "@testing-library/react-native";
import { RoomScheduleSection } from "./room-schedule";
const mockRefetch = jest.fn();
let mockError: Error | null = null;
jest.mock("./schedule-queries", () => ({ useRoomSchedule: () => ({
  isLoading: false, error: mockError, refetch: mockRefetch, isFetching: false,
  data: [{ schedule: { date: "2030-01-01", items: [{ id: "c", kind: "class", startsAt: "2030-01-01T01:00:00Z", endsAt: "2030-01-01T02:00:00Z" }, { id: "r", kind: "reservation", startsAt: "2030-01-01T03:00:00Z", endsAt: "2030-01-01T04:00:00Z" }] }, stale: true, updatedAt: "2026-11-20T00:00:00Z" }, { schedule: { date: "2030-01-02", items: [] }, stale: false, updatedAt: "2026-11-20T00:00:00Z" }],
}) }));
beforeEach(() => { mockError = null; mockRefetch.mockClear(); });
it("renders classes, confirmed reservations and stale-cache information without borrower names", async () => {
  const screen = await render(<RoomScheduleSection roomId="r" />);
  expect(screen.getByText("Availability calendar")).toBeTruthy();
  expect(screen.getByText(/Class schedule ·/)).toBeTruthy();
  expect(screen.getByText(/Confirmed reservation ·/)).toBeTruthy();
  expect(screen.getByText(/offline/i)).toBeTruthy();
});
it("shows the selected day's schedule", async () => {
  const screen = await render(<RoomScheduleSection roomId="r" />);
  await fireEvent.press(screen.getByLabelText("Wed 2, 0 scheduled events"));
  expect(screen.getByText("No classes or confirmed bookings listed for this day.")).toBeTruthy();
});
it("provides a retry when schedule loading fails", async () => {
  mockError = new Error("Schedule unavailable");
  const screen = await render(<RoomScheduleSection roomId="r" />);
  await fireEvent.press(screen.getByLabelText("Try again"));
  expect(mockRefetch).toHaveBeenCalledTimes(1);
});

it("focuses on the searched date with a read-only 7-day overview when focusedDate is provided", async () => {
  const screen = await render(
    <RoomScheduleSection
      roomId="r"
      focusedDate="2030-01-02"
      focusedTimeRange="09:00–11:00 WIB"
    />,
  );
  expect(screen.getByText("Room availability")).toBeTruthy();
  expect(screen.getByText("Wednesday, Jan 2")).toBeTruthy();
  expect(screen.getByText("Requested window · 09:00–11:00 WIB")).toBeTruthy();
  expect(screen.getByText("7-day overview")).toBeTruthy();
  expect(screen.getByText("No classes or confirmed bookings listed for this day.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Tue 1/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /Wed 2/i })).toBeNull();
});
