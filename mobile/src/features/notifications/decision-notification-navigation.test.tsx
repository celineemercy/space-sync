import { render, waitFor } from "@testing-library/react-native";
import { DecisionNotificationNavigation } from "./decision-notification-navigation";

const mockPush = jest.fn();
const mockInvalidate = jest.fn().mockResolvedValue(undefined);
const mockClearResponse = jest.fn().mockResolvedValue(undefined);
let mockResponse: object | null = null;
let mockAuth = { accessToken: "token" as string | null, user: { id: "student", role: "STUDENT" } as { id: string; role: string } | null, isRestoring: false };

jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mockInvalidate }) }));
jest.mock("@/providers/auth-provider", () => ({ useAuth: () => mockAuth }));
const mockScheduledIds = jest.fn().mockResolvedValue([]);
const mockFetchReservation = jest.fn();
const mockSyncReminders = jest.fn().mockResolvedValue(undefined);
jest.mock("@/features/reminders/reminders", () => ({
  scheduledReservationIds: () => mockScheduledIds(),
  syncReservationReminders: (...args: unknown[]) => mockSyncReminders(...args),
}));
jest.mock("@/features/reservations/repository", () => ({
  reservationsRepository: { fetchById: (...args: unknown[]) => mockFetchReservation(...args) },
}));
jest.mock("expo-notifications", () => ({
  useLastNotificationResponse: () => mockResponse,
  clearLastNotificationResponseAsync: () => mockClearResponse(),
  DEFAULT_ACTION_IDENTIFIER: "default",
}));

function response(id: unknown, status = "CONFIRMED") {
  return { actionIdentifier: "default", notification: { request: { identifier: "notification-1", content: { data: { reservationId: id, status } } } } };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockResponse = null;
  mockAuth = { accessToken: "token", user: { id: "student", role: "STUDENT" }, isRestoring: false };
});

it("opens a decision only after the student session is restored", async () => {
  mockResponse = response("reservation-1");
  mockAuth = { accessToken: null, user: null, isRestoring: true };
  const screen = await render(<DecisionNotificationNavigation />);
  expect(mockPush).not.toHaveBeenCalled();
  mockAuth = { accessToken: "token", user: { id: "student", role: "STUDENT" }, isRestoring: false };
  await screen.rerender(<DecisionNotificationNavigation />);
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith({ pathname: "/(app)/reservation/[id]", params: { id: "reservation-1" } }));
  expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["reservations", "student"] });
  expect(mockClearResponse).toHaveBeenCalledTimes(1);
});

it("ignores malformed decision data and admin sessions", async () => {
  mockResponse = response({ unexpected: "value" });
  const screen = await render(<DecisionNotificationNavigation />);
  expect(mockPush).not.toHaveBeenCalled();
  await screen.unmount();
  mockResponse = response("reservation-1");
  mockAuth.user = { id: "admin", role: "ADMIN" };
  await render(<DecisionNotificationNavigation />);
  expect(mockPush).not.toHaveBeenCalled();
});

it("navigates to reservation detail when tapping a local reminder notification", async () => {
  mockResponse = {
    actionIdentifier: "default",
    notification: {
      request: {
        identifier: "reminder-1",
        content: { data: { reservationId: "reservation-2", kind: "reminder" } },
      },
    },
  };
  await render(<DecisionNotificationNavigation />);
  await waitFor(() =>
    expect(mockPush).toHaveBeenCalledWith({
      pathname: "/(app)/reservation/[id]",
      params: { id: "reservation-2" },
    }),
  );
});

it("rechecks a scheduled reservation once when opened from a decision notification", async () => {
  const changed = { id: "reservation-1", status: "CANCELLED" };
  mockScheduledIds.mockResolvedValueOnce([changed.id]);
  mockFetchReservation.mockResolvedValueOnce(changed);
  mockResponse = response(changed.id);
  await render(<DecisionNotificationNavigation />);
  await waitFor(() => expect(mockSyncReminders).toHaveBeenCalledWith([changed], expect.any(Function)));
  expect(mockFetchReservation).toHaveBeenCalledTimes(1);
});
