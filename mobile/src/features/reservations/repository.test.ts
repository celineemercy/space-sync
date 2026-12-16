import { reservationsRepository } from "./repository";

jest.mock("@/storage/database", () => ({
  cacheReservations: jest.fn(),
  getCachedReservations: jest.fn(),
}));

it("submits a permission document with the reservation request", async () => {
  process.env.EXPO_PUBLIC_API_URL = "https://api.example.test/api/v1";
  const fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ id: "request-1", status: "PENDING" }) });
  globalThis.fetch = fetchMock;
  await reservationsRepository.create({
    roomId: "room-1",
    startsAt: "2030-01-01T09:00:00.000Z",
    endsAt: "2030-01-01T10:00:00.000Z",
    document: { uri: "file:///permission.pdf", name: "permission.pdf", mimeType: "application/pdf" },
  }, "test-token");
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe("https://api.example.test/api/v1/reservations");
  expect(options.body).toBeInstanceOf(FormData);
  expect(options.headers["Content-Type"]).toBeUndefined();
  expect(options.headers.Authorization).toBe("Bearer test-token");
});

it("fetches every active page so large histories cannot hide active bookings", async () => {
  const fetchMock = jest.fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ items: [{ id: "active-a" }], hasMore: true }) })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ items: [{ id: "active-b" }], hasMore: false }) });
  globalThis.fetch = fetchMock;
  await expect(reservationsRepository.fetchMine("token")).resolves.toEqual([{ id: "active-a" }, { id: "active-b" }]);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    "https://api.example.test/api/v1/reservations/mine/paged?page=1&limit=50&status=ACTIVE",
    "https://api.example.test/api/v1/reservations/mine/paged?page=2&limit=50&status=ACTIVE",
  ]);
});
