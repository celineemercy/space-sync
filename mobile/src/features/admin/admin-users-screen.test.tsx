import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AdminUsersScreen from "@/app/(app)/admin-users";
import {
  createAdminUser,
  listAdminUsers,
  resetAdminUserPassword,
  updateAdminUserRole,
} from "@/features/admin/repository";
import type { AdminUser } from "@/types/domain";

let mockUserRole: "ADMIN" | "STUDENT" = "ADMIN";

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    accessToken: "admin-token",
    isAuthenticated: true,
    user: { id: "admin-self", email: "admin@campus.edu", role: mockUserRole },
  }),
}));

jest.mock("@/features/admin/repository", () => ({
  listAdminUsers: jest.fn(),
  createAdminUser: jest.fn(),
  updateAdminUserRole: jest.fn(),
  resetAdminUserPassword: jest.fn(),
}));

const selfAdmin: AdminUser = {
  id: "admin-self",
  email: "admin@campus.edu",
  role: "ADMIN",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const secondAdmin: AdminUser = {
  id: "admin-2",
  email: "ops@campus.edu",
  role: "ADMIN",
  createdAt: "2026-02-01T00:00:00.000Z",
};

const studentAccount: AdminUser = {
  id: "student-1",
  email: "student@campus.edu",
  role: "STUDENT",
  createdAt: "2026-03-01T00:00:00.000Z",
};

const clients: QueryClient[] = [];

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <AdminUsersScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUserRole = "ADMIN";
  jest.mocked(listAdminUsers).mockResolvedValue({
    items: [selfAdmin, secondAdmin],
    total: 2,
    page: 1,
    limit: 20,
    hasMore: false,
  });
  jest.mocked(createAdminUser).mockResolvedValue({
    id: "admin-3",
    email: "newadmin@campus.edu",
    role: "ADMIN",
    createdAt: "2026-04-01T00:00:00.000Z",
  });
  jest.mocked(updateAdminUserRole).mockResolvedValue({
    ...secondAdmin,
    role: "STUDENT",
  });
  jest.mocked(resetAdminUserPassword).mockResolvedValue({
    updated: true,
    id: secondAdmin.id,
  });
});

afterEach(() => {
  clients.forEach((client) => client.clear());
  clients.length = 0;
});

describe("AdminUsersScreen", () => {
  it("renders admin directory, hides demote button on self, and confirms demotion of another admin", async () => {
    const screen = await renderScreen();

    await waitFor(() =>
      expect(screen.getByText("admin@campus.edu (You)")).toBeTruthy(),
    );
    expect(screen.getByText("ops@campus.edu")).toBeTruthy();
    expect(screen.queryByLabelText("Demote admin@campus.edu")).toBeNull();
    expect(screen.getByLabelText("Demote ops@campus.edu")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("Demote ops@campus.edu"));
    await waitFor(() =>
      expect(screen.getByText("Demote to Student?")).toBeTruthy(),
    );

    const confirmButtons = screen.getAllByText("Demote to Student");
    await fireEvent.press(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() =>
      expect(updateAdminUserRole).toHaveBeenCalledWith(
        "admin-token",
        "admin-2",
        "STUDENT",
      ),
    );
  });

  it("validates password length and creates a new admin account", async () => {
    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByText("Add new admin")).toBeTruthy());

    await fireEvent.changeText(
      screen.getByLabelText("Admin email"),
      "NewAdmin@Campus.edu",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Initial password"),
      "short",
    );
    await fireEvent.press(screen.getByLabelText("Create admin account"));
    expect(
      screen.getByText("Admin password must be at least 12 characters."),
    ).toBeTruthy();
    expect(createAdminUser).not.toHaveBeenCalled();

    await fireEvent.changeText(
      screen.getByLabelText("Initial password"),
      "StrongAdminPass!2026",
    );
    await fireEvent.press(screen.getByLabelText("Create admin account"));

    await waitFor(() =>
      expect(createAdminUser).toHaveBeenCalledWith("admin-token", {
        email: "newadmin@campus.edu",
        password: "StrongAdminPass!2026",
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByText("Admin account created for newadmin@campus.edu."),
      ).toBeTruthy(),
    );
  });

  it("supports All users filter, promoting a student, and resetting another user's password", async () => {
    jest.mocked(listAdminUsers).mockImplementation(async (_token, params) => {
      if (!params?.role) {
        return {
          items: [selfAdmin, secondAdmin, studentAccount],
          total: 3,
          page: 1,
          limit: 20,
          hasMore: false,
        };
      }
      return {
        items: [selfAdmin, secondAdmin],
        total: 2,
        page: 1,
        limit: 20,
        hasMore: false,
      };
    });
    jest.mocked(updateAdminUserRole).mockResolvedValue({
      ...studentAccount,
      role: "ADMIN",
    });

    const screen = await renderScreen();
    await waitFor(() => expect(screen.getByText("ops@campus.edu")).toBeTruthy());

    await fireEvent.press(screen.getByText("All users"));
    await waitFor(() =>
      expect(screen.getByText("student@campus.edu")).toBeTruthy(),
    );

    await fireEvent.press(screen.getByLabelText("Promote student@campus.edu"));
    await waitFor(() =>
      expect(screen.getByText("Promote to Admin?")).toBeTruthy(),
    );
    await fireEvent.press(screen.getByLabelText("Promote"));
    await waitFor(() =>
      expect(updateAdminUserRole).toHaveBeenCalledWith(
        "admin-token",
        "student-1",
        "ADMIN",
      ),
    );

    await fireEvent.press(
      screen.getByLabelText("Reset password for ops@campus.edu"),
    );
    await fireEvent.changeText(
      screen.getByLabelText("New password for ops@campus.edu"),
      "ResetAdminPass!2026",
    );
    await fireEvent.press(screen.getByLabelText("Save password"));

    await waitFor(() =>
      expect(resetAdminUserPassword).toHaveBeenCalledWith(
        "admin-token",
        "admin-2",
        "ResetAdminPass!2026",
      ),
    );
  });

  it("blocks student users from accessing AdminUsersScreen", async () => {
    mockUserRole = "STUDENT";
    const screen = await renderScreen();
    expect(screen.getByText("Admin access required.")).toBeTruthy();
    expect(listAdminUsers).not.toHaveBeenCalled();
  });
});
