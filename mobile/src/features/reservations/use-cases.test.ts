import { ApiClientError } from "@/lib/api";
import {
  loadReservation,
  loadReservationHistory,
  loadReservations,
} from "./use-cases";
import type { ReservationsRepository } from "./repository";
import type { Reservation } from "@/types/domain";

jest.mock("@/storage/database", () => ({
  cacheReservations: jest.fn(),
  getCachedReservations: jest.fn(),
}));
const booking = {
  id: "booking",
  status: "CONFIRMED",
  endsAt: "2030-01-01T10:00:00Z",
} as Reservation;
const offline = new ApiClientError("Offline", 0, "NETWORK_ERROR");
const makeRepository = () =>
  ({
    fetchMine: jest.fn().mockResolvedValue([booking]),
    fetchPage: jest
      .fn()
      .mockResolvedValue({
        items: [booking],
        page: 1,
        limit: 50,
        total: 51,
        hasMore: true,
      }),
    fetchById: jest.fn().mockResolvedValue(booking),
    readCache: jest
      .fn()
      .mockResolvedValue({
        reservations: [booking],
        updatedAt: "2026-12-01T00:00:00Z",
      }),
    mergeCache: jest.fn().mockResolvedValue(undefined),
    replaceCache: jest.fn(),
    create: jest.fn(),
    cancel: jest.fn(),
    checkIn: jest.fn(),
    checkInByRoom: jest.fn(),
  }) satisfies ReservationsRepository;

it("merges active bookings into cache without deleting loaded history", async () => {
  const repository = makeRepository();
  await expect(
    loadReservations("user-a", "token", repository),
  ).resolves.toMatchObject({ reservations: [booking], stale: false });
  expect(repository.mergeCache).toHaveBeenCalledWith("user-a", [booking]);
  expect(repository.replaceCache).not.toHaveBeenCalled();
});

it("loads a booking directly even when absent from all list pages", async () => {
  const repository = makeRepository();
  const result = await loadReservation(
    "user-a",
    "booking",
    "token",
    repository,
  );
  expect(result.reservation).toBe(booking);
  expect(repository.fetchById).toHaveBeenCalledWith("booking", "token");
  expect(repository.fetchMine).not.toHaveBeenCalled();
  expect(repository.mergeCache).toHaveBeenCalledWith("user-a", [booking]);
});

it("loads only the requested history page and merges it into the account cache", async () => {
  const repository = makeRepository();
  await loadReservationHistory("user-a", 3, "token", repository);
  expect(repository.fetchPage).toHaveBeenCalledWith(3, "HISTORY", "token");
  expect(repository.mergeCache).toHaveBeenCalledWith("user-a", [booking]);
  expect(repository.replaceCache).not.toHaveBeenCalled();
});

it("uses only the current account cache when a detail request is offline", async () => {
  const repository = makeRepository();
  repository.fetchById.mockRejectedValue(offline);
  await expect(
    loadReservation("user-b", "booking", "token", repository),
  ).resolves.toMatchObject({ stale: true, reservation: booking });
  expect(repository.readCache).toHaveBeenCalledWith("user-b");
  await expect(
    loadReservation("user-b", "missing", "token", repository),
  ).rejects.toBe(offline);
});

it.each([401, 403, 404])(
  "never replaces a detail HTTP %s with cached personal data",
  async (status) => {
    const repository = makeRepository();
    const error = new ApiClientError("Denied", status, "DENIED");
    repository.fetchById.mockRejectedValue(error);
    await expect(
      loadReservation("user-b", "booking", "token", repository),
    ).rejects.toBe(error);
    expect(repository.readCache).not.toHaveBeenCalled();
  },
);

it("keeps successful responses online if cache storage fails", async () => {
  const repository = makeRepository();
  repository.mergeCache.mockRejectedValue(new Error("disk full"));
  await expect(
    loadReservation("user", "booking", "token", repository),
  ).resolves.toMatchObject({ stale: false });
  await expect(
    loadReservationHistory("user", 1, "token", repository),
  ).resolves.toMatchObject({ stale: false });
});

it("shows cached no-show history offline without pretending more pages exist", async () => {
  const repository = makeRepository();
  repository.fetchPage.mockRejectedValue(offline);
  repository.readCache.mockResolvedValue({
    reservations: [{ ...booking, status: "NO_SHOW" }],
    updatedAt: "2026-12-01T00:00:00Z",
  });
  await expect(
    loadReservationHistory("user", 1, "token", repository),
  ).resolves.toMatchObject({
    stale: true,
    hasMore: false,
    items: [{ ...booking, status: "NO_SHOW" }],
  });
  await expect(
    loadReservationHistory("user", 2, "token", repository),
  ).rejects.toBe(offline);
});
