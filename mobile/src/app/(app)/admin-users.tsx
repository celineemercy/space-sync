import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import {
  createAdminUser,
  listAdminUsers,
  resetAdminUserPassword,
  updateAdminUserRole,
} from "@/features/admin/repository";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
import type { AdminUser } from "@/types/domain";

const MIN_ADMIN_PASSWORD_LENGTH = 12;

type RoleFilter = "ADMIN" | "ALL";

type PendingRoleAction = {
  target: AdminUser;
  nextRole: "ADMIN" | "STUDENT";
};

export default function AdminUsersScreen() {
  const { accessToken, isAuthenticated, user } = useAuth();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const authed = isAuthenticated ?? Boolean(accessToken);
  const queryClient = useQueryClient();

  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ADMIN");
  const [draftSearch, setDraftSearch] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const [pendingRoleAction, setPendingRoleAction] =
    useState<PendingRoleAction | null>(null);

  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);

  const isAdmin = user?.role === "ADMIN" && authed;

  const usersQuery = useQuery({
    queryKey: ["admin-users", user?.id, roleFilter, search, page],
    enabled: isAdmin,
    queryFn: () =>
      listAdminUsers(accessToken, {
        role: roleFilter === "ADMIN" ? "ADMIN" : undefined,
        search: search || undefined,
        page,
      }),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createAdminUser(accessToken, {
        email: newEmail.trim().toLowerCase(),
        password: newPassword,
      }),
    onSuccess: async (created) => {
      setNewEmail("");
      setNewPassword("");
      setCreateError(null);
      const message = `Admin account created for ${created.email}.`;
      setSuccessNotice(message);
      showToast(message);
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ target, nextRole }: PendingRoleAction) =>
      updateAdminUserRole(accessToken, target.id, nextRole),
    onSuccess: async (updated) => {
      setPendingRoleAction(null);
      const message =
        updated.role === "ADMIN"
          ? `${updated.email} promoted to Admin.`
          : `${updated.email} demoted to Student.`;
      setSuccessNotice(message);
      showToast(message);
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: ({
      userId,
      password,
    }: {
      userId: string;
      email: string;
      password: string;
    }) => resetAdminUserPassword(accessToken, userId, password),
    onSuccess: async (_result, variables) => {
      setResetTargetId((current) =>
        current === variables.userId ? null : current,
      );
      setResetPasswordValue("");
      setResetError(null);
      const message = `Password updated for ${variables.email}.`;
      setSuccessNotice(message);
      showToast(message);
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
  });

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={[styles.denied, { color: colors.textSecondary }]}>
          Admin access required.
        </Text>
      </Screen>
    );
  }

  const handleCreateAdmin = () => {
    setCreateError(null);
    setSuccessNotice(null);
    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setCreateError("Enter a valid email address.");
      return;
    }
    if (newPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
      setCreateError(
        `Admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    createMutation.reset();
    createMutation.mutate();
  };

  const handleSaveResetPassword = (target: AdminUser) => {
    setResetError(null);
    if (resetPasswordValue.length < MIN_ADMIN_PASSWORD_LENGTH) {
      setResetError(
        `Password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    resetPasswordMutation.reset();
    resetPasswordMutation.mutate({
      userId: target.id,
      email: target.email,
      password: resetPasswordValue,
    });
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <Screen
        refreshing={usersQuery.isFetching && !usersQuery.isLoading}
        onRefresh={() => void usersQuery.refetch()}
      >
        {successNotice ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.successBanner,
              {
                backgroundColor: colors.successSurface,
                borderColor: colors.successBorder,
              },
            ]}
          >
            <Ionicons
              name="checkmark-circle-outline"
              size={18}
              color={colors.success}
            />
            <Text style={[styles.successText, { color: colors.success }]}>
              {successNotice}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Add new admin
          </Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
            Create an administrator account with a strong password (minimum 12
            characters).
          </Text>
          <FormField
            label="Admin email"
            value={newEmail}
            onChangeText={(value) => {
              setCreateError(null);
              setNewEmail(value);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="admin2@campus.edu"
          />
          <FormField
            label="Initial password"
            value={newPassword}
            onChangeText={(value) => {
              setCreateError(null);
              setNewPassword(value);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="At least 12 characters"
          />
          {createError ? <StatusMessage error={new Error(createError)} /> : null}
          {createMutation.error ? (
            <StatusMessage error={createMutation.error} />
          ) : null}
          <AppButton
            label="Create admin account"
            loading={createMutation.isPending}
            loadingLabel="Creating..."
            onPress={handleCreateAdmin}
          />
        </View>

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            User directory
          </Text>
          <View style={styles.filterRow}>
            {(
              [
                { id: "ADMIN", label: "Admins" },
                { id: "ALL", label: "All users" },
              ] as const
            ).map((option) => {
              const selected = roleFilter === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setRoleFilter(option.id);
                    setPage(1);
                  }}
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: selected
                        ? colors.primary
                        : colors.surface,
                      borderColor: selected
                        ? colors.primary
                        : colors.borderStrong,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: selected ? "#FFFFFF" : colors.textSecondary },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <FormField
            label="Search by email"
            value={draftSearch}
            onChangeText={setDraftSearch}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Filter accounts..."
            onSubmitEditing={() => {
              setSearch(draftSearch.trim());
              setPage(1);
            }}
          />
          <View style={styles.row}>
            <AppButton
              label="Search"
              size="sm"
              onPress={() => {
                setSearch(draftSearch.trim());
                setPage(1);
              }}
              style={styles.flex}
            />
            {search || draftSearch ? (
              <AppButton
                label="Clear"
                variant="secondary"
                size="sm"
                onPress={() => {
                  setDraftSearch("");
                  setSearch("");
                  setPage(1);
                }}
                style={styles.flex}
              />
            ) : null}
          </View>
        </View>

        {usersQuery.isLoading ? (
          <LoadingState label="Loading accounts..." />
        ) : usersQuery.error ? (
          <ErrorState
            error={usersQuery.error}
            onRetry={() => void usersQuery.refetch()}
          />
        ) : !usersQuery.data?.items.length ? (
          <View
            style={[
              styles.card,
              Shadows.subtle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.empty, { color: colors.textMuted }]}>
              No matching accounts found.
            </Text>
          </View>
        ) : (
          <>
            <Text style={[styles.count, { color: colors.textMuted }]}>
              {usersQuery.data.total} account(s)
            </Text>
            {usersQuery.data.items.map((account) => {
              const isSelf = account.id === user.id;
              const isAccountAdmin = account.role === "ADMIN";
              const isResetting = resetTargetId === account.id;
              return (
                <View
                  key={account.id}
                  style={[
                    styles.card,
                    Shadows.card,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <View style={styles.userHeader}>
                    <View style={styles.flex}>
                      <Text style={[styles.emailText, { color: colors.text }]}>
                        {account.email}
                        {isSelf ? " (You)" : ""}
                      </Text>
                      <Text
                        style={[styles.metaText, { color: colors.textMuted }]}
                      >
                        Created{" "}
                        {new Date(account.createdAt).toLocaleDateString()}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.rolePill,
                        isAccountAdmin
                          ? {
                              backgroundColor: colors.primarySurface,
                              borderColor: colors.primary,
                            }
                          : {
                              backgroundColor: colors.neutralSurface,
                              borderColor: colors.border,
                            },
                      ]}
                    >
                      <Text
                        style={[
                          styles.rolePillText,
                          {
                            color: isAccountAdmin
                              ? colors.primary
                              : colors.neutral,
                          },
                        ]}
                      >
                        {account.role}
                      </Text>
                    </View>
                  </View>

                  {isSelf ? (
                    <Text
                      style={[styles.selfHint, { color: colors.textMuted }]}
                    >
                      Use the Account tab to change your own password.
                    </Text>
                  ) : (
                    <>
                      <View style={styles.row}>
                        {isAccountAdmin ? (
                          <AppButton
                            label="Demote to Student"
                            accessibilityLabel={`Demote ${account.email}`}
                            variant="danger"
                            size="sm"
                            disabled={roleMutation.isPending}
                            onPress={() => {
                              roleMutation.reset();
                              setPendingRoleAction({
                                target: account,
                                nextRole: "STUDENT",
                              });
                            }}
                            style={styles.flex}
                          />
                        ) : (
                          <AppButton
                            label="Promote to Admin"
                            accessibilityLabel={`Promote ${account.email}`}
                            size="sm"
                            disabled={roleMutation.isPending}
                            onPress={() => {
                              roleMutation.reset();
                              setPendingRoleAction({
                                target: account,
                                nextRole: "ADMIN",
                              });
                            }}
                            style={styles.flex}
                          />
                        )}
                        <AppButton
                          label="Reset password"
                          accessibilityLabel={`Reset password for ${account.email}`}
                          variant="secondary"
                          size="sm"
                          onPress={() => {
                            resetPasswordMutation.reset();
                            setResetError(null);
                            if (isResetting) {
                              setResetTargetId(null);
                              setResetPasswordValue("");
                            } else {
                              setResetTargetId(account.id);
                              setResetPasswordValue("");
                            }
                          }}
                          style={styles.flex}
                        />
                      </View>

                      {isResetting ? (
                        <View
                          style={[
                            styles.resetBox,
                            { borderTopColor: colors.border },
                          ]}
                        >
                          <FormField
                            label={`New password for ${account.email}`}
                            value={resetPasswordValue}
                            onChangeText={(value) => {
                              setResetError(null);
                              setResetPasswordValue(value);
                            }}
                            secureTextEntry
                            autoCapitalize="none"
                            autoCorrect={false}
                            placeholder="At least 12 characters"
                          />
                          {resetError ? (
                            <StatusMessage error={new Error(resetError)} />
                          ) : null}
                          {resetPasswordMutation.error ? (
                            <StatusMessage
                              error={resetPasswordMutation.error}
                            />
                          ) : null}
                          <View style={styles.row}>
                            <AppButton
                              label="Cancel"
                              variant="secondary"
                              size="sm"
                              disabled={resetPasswordMutation.isPending}
                              onPress={() => {
                                setResetTargetId(null);
                                setResetPasswordValue("");
                                setResetError(null);
                              }}
                              style={styles.flex}
                            />
                            <AppButton
                              label="Save password"
                              size="sm"
                              loading={resetPasswordMutation.isPending}
                              loadingLabel="Saving..."
                              onPress={() => handleSaveResetPassword(account)}
                              style={styles.flex}
                            />
                          </View>
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              );
            })}

            <View style={styles.row}>
              {page > 1 ? (
                <AppButton
                  label="Previous"
                  variant="secondary"
                  size="sm"
                  onPress={() => setPage((value) => value - 1)}
                  style={styles.flex}
                />
              ) : null}
              {usersQuery.data.hasMore ? (
                <AppButton
                  label="Next"
                  variant="secondary"
                  size="sm"
                  onPress={() => setPage((value) => value + 1)}
                  style={styles.flex}
                />
              ) : null}
            </View>
          </>
        )}
      </Screen>

      <ConfirmationDialog
        visible={Boolean(pendingRoleAction)}
        title={
          pendingRoleAction?.nextRole === "ADMIN"
            ? "Promote to Admin?"
            : "Demote to Student?"
        }
        description={
          pendingRoleAction?.nextRole === "ADMIN"
            ? `${pendingRoleAction.target.email} will gain full administrator access to rooms, schedules, reservations, and accounts.`
            : pendingRoleAction
              ? `${pendingRoleAction.target.email} will lose administrator access and any active web sessions will be signed out.`
              : ""
        }
        confirmLabel={
          pendingRoleAction?.nextRole === "ADMIN"
            ? "Promote"
            : "Demote to Student"
        }
        cancelLabel="Cancel"
        tone={pendingRoleAction?.nextRole === "STUDENT" ? "danger" : "default"}
        loading={roleMutation.isPending}
        error={roleMutation.error}
        onClose={() => setPendingRoleAction(null)}
        onConfirm={() => {
          if (pendingRoleAction) {
            roleMutation.mutate(pendingRoleAction);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  denied: { ...Typography.body },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  sectionTitle: { ...Typography.title },
  sectionSubtitle: { ...Typography.caption },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  successText: { flex: 1, ...Typography.label },
  filterRow: { flexDirection: "row", gap: Spacing.sm },
  filterPill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  filterPillText: { ...Typography.label },
  row: { flexDirection: "row", gap: Spacing.sm },
  flex: { flex: 1 },
  count: { ...Typography.label },
  empty: { ...Typography.body, textAlign: "center" },
  userHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  emailText: { ...Typography.bodyStrong },
  metaText: { ...Typography.caption, marginTop: 2 },
  selfHint: { ...Typography.caption },
  rolePill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  rolePillText: { ...Typography.overline },
  resetBox: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
  },
});
