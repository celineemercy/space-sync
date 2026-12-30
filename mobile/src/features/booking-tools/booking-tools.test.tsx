import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Alternatives } from "./alternatives";
import { ChangeList } from "./change-list";
import FacilityIssuesScreen from "@/app/(app)/facility-issues";
import { bookingTools } from "./repository";

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    user: { id: "student", role: "STUDENT" },
    accessToken: "token",
  }),
}));
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => ({ roomId: "room", roomName: "Ruang A" }),
  useRouter: () => ({ setParams: jest.fn() }),
}));
jest.mock("@/features/admin/open-document", () => ({
  openPermissionDocument: jest.fn(),
}));
jest.mock("@/storage/database", () => ({
  cachePrivateTools: jest.fn().mockResolvedValue(undefined),
  readPrivateTools: jest.fn().mockResolvedValue(null),
}));
jest.mock("./repository", () => ({
  bookingTools: {
    alternatives: jest.fn(),
    changes: jest.fn(),
    changePage: jest.fn(),
    decide: jest.fn(),
    issues: jest.fn(),
    createIssue: jest.fn(),
  },
  issueLabels: {
    NEW: "Baru",
    IN_PROGRESS: "Diproses",
    RESOLVED: "Selesai",
    REJECTED: "Ditolak",
  },
}));

function wrap(child: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  return render(
    <QueryClientProvider client={client}>{child}</QueryClientProvider>,
  );
}
beforeEach(() => jest.clearAllMocks());

it("uses the chosen alternative including room, duration and time", async () => {
  const suggestion = {
    kind: "TIME",
    room: { id: "room", code: "A", name: "Ruang A" },
    startsAt: "2030-01-01T07:00:00Z",
    endsAt: "2030-01-01T08:00:00Z",
  };
  jest
    .mocked(bookingTools.alternatives)
    .mockResolvedValue({ suggestions: [suggestion] } as never);
  const onSelect = jest.fn();
  await wrap(
    <Alternatives
      input={{
        roomId: "room",
        startsAt: "2030-01-01T03:00:00Z",
        endsAt: "2030-01-01T04:00:00Z",
        minCapacity: 10,
        facilityIds: ["projector"],
      }}
      onSelect={onSelect}
    />,
  );
  await fireEvent.press(
    screen.getByText("Find another room or time"),
  );
  await screen.findByText("Choose alternative");
  await fireEvent.press(screen.getByText("Choose alternative"));
  expect(onSelect).toHaveBeenCalledWith(suggestion);
  expect(bookingTools.alternatives).toHaveBeenCalledWith(
    expect.objectContaining({ minCapacity: 10, facilityIds: ["projector"] }),
    "token",
  );
});

it("offers withdrawal to the student and retains the old booking on server conflict", async () => {
  jest
    .mocked(bookingTools.changePage)
    .mockResolvedValue({ items: [
      {
        id: "change",
        status: "PENDING",
        originalRoomCode: "A",
        originalRoomId: "room",
        originalStartsAt: "2030-01-01T03:00:00Z",
        originalEndsAt: "2030-01-01T04:00:00Z",
        room: { code: "B" },
        startsAt: "2030-01-01T07:00:00Z",
        endsAt: "2030-01-01T08:00:00Z",
        document: { mime: "application/pdf" },
      },
    ], nextCursor: null } as never);
  jest
    .mocked(bookingTools.decide)
    .mockRejectedValue(new Error("Permintaan sudah ditutup."));
  await wrap(<ChangeList reservationId="booking" />);
  await screen.findByText("Withdraw change request");
  expect(screen.queryByText("Setujui perubahan")).toBeNull();
  await fireEvent.press(screen.getByText("Withdraw change request"));
  await screen.findByText("The request could not be completed. Try again.");
  expect(bookingTools.decide).toHaveBeenCalledWith(
    "change",
    "withdraw",
    "",
    "token",
  );
  expect(screen.getByText(/Original: A/)).toBeTruthy();
});

it("requires a description and submits a report without a photo", async () => {
  jest
    .mocked(bookingTools.issues)
    .mockResolvedValue({ items: [], nextCursor: null });
  jest
    .mocked(bookingTools.createIssue)
    .mockResolvedValue({ id: "issue" } as never);
  await wrap(<FacilityIssuesScreen />);
  await screen.findByText("Belum ada laporan pada status ini.");
  await fireEvent.press(screen.getByText("Kirim laporan"));
  expect(bookingTools.createIssue).not.toHaveBeenCalled();
  await fireEvent.changeText(
    screen.getByLabelText("Deskripsi masalah (wajib)"),
    "AC tidak dingin",
  );
  await fireEvent.press(screen.getByText("Kirim laporan"));
  await waitFor(() =>
    expect(bookingTools.createIssue).toHaveBeenCalledWith(
      "room",
      "AC tidak dingin",
      undefined,
      "token",
    ),
  );
});
