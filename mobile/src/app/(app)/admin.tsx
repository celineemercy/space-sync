import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { RoomCard } from "@/components/room-card";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import {
  decideRequest,
  deleteClassSchedule,
  getAdminStats,
  listAdminRequests,
  listAdminRooms,
  listClassSchedules,
  updateAdminRoom,
} from "@/features/admin/repository";
import { authRepository } from "@/features/auth/repository";
import { toCampusLabel } from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";
import type { AdminClassSchedule, Room, RoomStatus } from "@/types/domain";

function formatReservationStatus(value: string) {
  if (value === "ALL") return "All statuses";
  if (value === "HISTORY") return "History";
  if (value === "NO_SHOW") return "No-show";
  return value.charAt(0) + value.slice(1).toLowerCase();
}

const statuses = [
  "PENDING",
  "CONFIRMED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
  "NO_SHOW",
  "HISTORY",
  "ALL",
] as const;

type AdminTab = "requests" | "rooms" | "schedules" | "account";
type Decision = { id: string; decision: "approve" | "reject"; reason?: string };

function statusBadgeStyle(status: string) {
  if (status === "CONFIRMED") {
    return { bg: Colors.successSurface, border: Colors.successBorder, text: Colors.success };
  }
  if (status === "PENDING") {
    return { bg: Colors.warningSurface, border: Colors.warningBorder, text: Colors.warning };
  }
  if (status === "REJECTED") {
    return { bg: Colors.dangerSurface, border: Colors.dangerBorder, text: Colors.danger };
  }
  return { bg: Colors.neutralSurface, border: Colors.border, text: Colors.neutral };
}

export default function AdminScreen() {
  const { accessToken, isAuthenticated, user, signOut, isSigningOut } = useAuth();
  const authed = isAuthenticated ?? Boolean(accessToken);
  const router = useRouter();
  const client = useQueryClient();

  const [activeTab, setActiveTab] = useState<AdminTab>("requests");
  const [status, setStatus] = useState<string>("PENDING");
  const [page, setPage] = useState(1);
  const [date, setDate] = useState("");
  const [draftDate, setDraftDate] = useState("");
  const [dateError, setDateError] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [schedulePage, setSchedulePage] = useState(1);
  const [scheduleRoomId, setScheduleRoomId] = useState<string | undefined>(
    undefined,
  );
  const [scheduleToDelete, setScheduleToDelete] =
    useState<AdminClassSchedule | null>(null);
  const [roomAffectedNotice, setRoomAffectedNotice] = useState<string | null>(
    null,
  );
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordFormError, setPasswordFormError] = useState<string | null>(
    null,
  );
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const isAdmin = user?.role === "ADMIN" && authed;
  const requestsEnabled = isAdmin && activeTab === "requests";
  const roomsEnabled = isAdmin && activeTab === "rooms";
  const schedulesEnabled = isAdmin && activeTab === "schedules";

  const query = useQuery({
    queryKey: ["admin-requests", user?.id, status, date, page],
    enabled: requestsEnabled,
    queryFn: () =>
      listAdminRequests(
        accessToken,
        status === "ALL" ? undefined : status,
        page,
        date || undefined,
      ),
  });

  const stats = useQuery({
    queryKey: ["admin-stats", user?.id],
    enabled: requestsEnabled,
    queryFn: () => getAdminStats(accessToken),
  });

  const roomsQuery = useQuery({
    queryKey: ["admin-rooms", user?.id],
    enabled: roomsEnabled || schedulesEnabled,
    queryFn: () => listAdminRooms(accessToken),
  });

  const schedulesQuery = useQuery({
    queryKey: ["admin-schedules", user?.id, scheduleRoomId ?? "all", schedulePage],
    enabled: schedulesEnabled,
    queryFn: () => listClassSchedules(accessToken, scheduleRoomId, schedulePage),
  });

  const deleteScheduleMutation = useMutation({
    mutationFn: (scheduleId: string) =>
      deleteClassSchedule(accessToken, scheduleId),
    onSuccess: async () => {
      setScheduleToDelete(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin-schedules"] }),
        client.invalidateQueries({ queryKey: ["room-schedule"] }),
      ]);
    },
  });

  const decision = useMutation({
    mutationFn: (input: Decision) =>
      decideRequest(accessToken, input.id, input.decision, input.reason),
    onSuccess: async () => {
      setRejectingId(null);
      setReason("");
      await Promise.all(
        [
          "admin-requests",
          "admin-stats",
          "admin-request",
          "reservations",
          "room-schedule",
        ].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });

  const quickStatusMutation = useMutation({
    mutationFn: ({ roomId, nextStatus }: { roomId: string; nextStatus: RoomStatus }) =>
      updateAdminRoom(accessToken, roomId, {
        status: nextStatus,
        statusNote:
          nextStatus === "MAINTENANCE"
            ? "Temporarily closed for renovation."
            : nextStatus === "DISABLED"
              ? "Temporarily disabled by administrator."
              : null,
      }),
    onSuccess: async (updated) => {
      if (
        updated.affectedUpcomingReservations &&
        updated.affectedUpcomingReservations > 0
      ) {
        setRoomAffectedNotice(
          `${updated.code} updated. ${updated.affectedUpcomingReservations} upcoming student booking(s) still exist — review them in Requests.`,
        );
      } else {
        setRoomAffectedNotice(null);
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin-rooms"] }),
        client.invalidateQueries({ queryKey: ["rooms"] }),
        client.invalidateQueries({ queryKey: ["room"] }),
      ]);
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      authRepository.changePassword(
        { currentPassword, newPassword },
        accessToken,
      ),
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordFormError(null);
      setPasswordSuccess("Password updated successfully.");
    },
  });

  const handleChangePassword = () => {
    setPasswordFormError(null);
    setPasswordSuccess(null);
    if (!currentPassword) {
      setPasswordFormError("Enter your current password.");
      return;
    }
    if (newPassword.length < 12) {
      setPasswordFormError(
        "Admin password must be at least 12 characters.",
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFormError("New passwords do not match.");
      return;
    }
    changePasswordMutation.reset();
    changePasswordMutation.mutate();
  };

  const applyDate = () => {
    const value = draftDate.trim();
    const parsed = new Date(`${value}T00:00:00Z`);
    if (
      value &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== value)
    ) {
      setDateError("Use a valid date in YYYY-MM-DD format.");
      return;
    }
    setDateError("");
    setDate(value);
    setPage(1);
  };

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={styles.empty}>Admin access required.</Text>
      </Screen>
    );
  }

  return (
    <View style={styles.page}>
      <AppHeader
        title={
          activeTab === "requests"
            ? "Admin requests"
            : activeTab === "rooms"
              ? "Manage rooms"
              : activeTab === "schedules"
                ? "Class schedules"
                : "Admin account"
        }
        description={
          activeTab === "requests"
            ? "Campus time · Asia/Jakarta"
            : activeTab === "rooms"
              ? "Add rooms, update photos, or pause during renovation"
              : activeTab === "schedules"
                ? "Manage semester lectures and CSV imports"
                : user.email
        }
        actionLabel={
          activeTab === "rooms"
            ? "Add room"
            : activeTab === "schedules"
              ? "Add / Import"
              : undefined
        }
        actionIcon="add"
        onAction={
          activeTab === "rooms"
            ? () => router.push("/(app)/admin-room")
            : activeTab === "schedules"
              ? () => router.push("/(app)/admin-schedule")
              : undefined
        }
      />

      <View style={styles.segmentWrap}>
        <View style={styles.segmentBar}>
          {(
            [
              { id: "requests", label: "Requests", icon: "clipboard-outline" },
              { id: "rooms", label: "Rooms", icon: "business-outline" },
              { id: "schedules", label: "Schedules", icon: "calendar-outline" },
              { id: "account", label: "Account", icon: "person-outline" },
            ] as const
          ).map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected }}
                onPress={() => setActiveTab(tab.id)}
                style={[styles.segmentItem, selected && styles.segmentItemActive]}
              >
                <Ionicons
                  name={tab.icon}
                  size={16}
                  color={selected ? Colors.primary : Colors.textMuted}
                />
                <Text
                  style={[
                    styles.segmentLabel,
                    selected && styles.segmentLabelActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Screen contentContainerStyle={styles.content}>
        <AppButton label="Tinjau perubahan reservasi" variant="secondary" onPress={() => router.push("/(app)/admin-changes")} />
        <AppButton label="Laporan masalah fasilitas" variant="secondary" onPress={() => router.push("/(app)/facility-issues")} />
        {activeTab === "schedules" ? (
          <View style={styles.list}>
            {roomsQuery.data?.length ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filters}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: !scheduleRoomId }}
                  onPress={() => {
                    setScheduleRoomId(undefined);
                    setSchedulePage(1);
                  }}
                  style={[
                    styles.filterPill,
                    !scheduleRoomId && styles.filterPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      !scheduleRoomId && styles.filterPillTextActive,
                    ]}
                  >
                    All rooms
                  </Text>
                </Pressable>
                {roomsQuery.data.map((room) => {
                  const selected = scheduleRoomId === room.id;
                  return (
                    <Pressable
                      key={room.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setScheduleRoomId(room.id);
                        setSchedulePage(1);
                      }}
                      style={[
                        styles.filterPill,
                        selected && styles.filterPillActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.filterPillText,
                          selected && styles.filterPillTextActive,
                        ]}
                      >
                        {room.code}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            {deleteScheduleMutation.error ? (
              <StatusMessage error={deleteScheduleMutation.error} />
            ) : null}
            {schedulesQuery.isLoading ? (
              <LoadingState label="Loading class schedules..." />
            ) : schedulesQuery.error ? (
              <ErrorState
                error={schedulesQuery.error}
                onRetry={() => void schedulesQuery.refetch()}
              />
            ) : !schedulesQuery.data?.items.length ? (
              <View style={[styles.card, Shadows.card]}>
                <Text style={styles.emptyTitle}>No class schedules yet</Text>
                <Text style={styles.submittedText}>
                  Add a recurring lecture or import a semester CSV timetable.
                </Text>
                <AppButton
                  label="Add or import schedules"
                  onPress={() => router.push("/(app)/admin-schedule")}
                />
              </View>
            ) : (
              <>
                <Text style={styles.count}>
                  {schedulesQuery.data.total} scheduled session(s)
                </Text>
                {schedulesQuery.data.items.map((item) => (
                  <View key={item.id} style={[styles.card, Shadows.card]}>
                    <Text style={styles.requestTitle}>
                      {item.room.code} · {item.title}
                    </Text>
                    <Text style={styles.submittedText}>
                      {toCampusLabel(item.startsAt)} – {toCampusLabel(item.endsAt)}
                    </Text>
                    <AppButton
                      label="Remove"
                      variant="danger"
                      size="sm"
                      loading={
                        deleteScheduleMutation.isPending &&
                        deleteScheduleMutation.variables === item.id
                      }
                      onPress={() => {
                        deleteScheduleMutation.reset();
                        setScheduleToDelete(item);
                      }}
                    />
                  </View>
                ))}
                <View style={styles.tabs}>
                  {schedulePage > 1 ? (
                    <AppButton
                      label="Previous"
                      variant="secondary"
                      size="sm"
                      onPress={() => setSchedulePage((value) => value - 1)}
                      style={styles.tab}
                    />
                  ) : null}
                  {schedulesQuery.data.hasMore ? (
                    <AppButton
                      label="Next"
                      variant="secondary"
                      size="sm"
                      onPress={() => setSchedulePage((value) => value + 1)}
                      style={styles.tab}
                    />
                  ) : null}
                </View>
              </>
            )}
          </View>
        ) : activeTab === "account" ? (
          <View style={styles.list}>
            <View style={[styles.card, Shadows.card]}>
              <View style={styles.avatar}>
                <Ionicons name="shield-checkmark-outline" size={26} color={Colors.primary} />
              </View>
              <Text style={styles.room}>Administrator</Text>
              <Text style={styles.metaText}>{user.email}</Text>
              <AppButton
                label="Manage admin accounts"
                onPress={() => router.push("/(app)/admin-users")}
              />
              <AppButton
                label="Sign out"
                variant="secondary"
                loading={Boolean(isSigningOut)}
                loadingLabel="Signing out..."
                onPress={() => void signOut()}
              />
            </View>

            <View style={[styles.card, Shadows.card]}>
              <Text style={styles.room}>Change password</Text>
              <Text style={styles.submittedText}>
                Use at least 12 characters. Other active web sessions will be signed out.
              </Text>
              {passwordSuccess ? (
                <View accessibilityRole="alert" style={styles.successBanner}>
                  <Ionicons name="checkmark-circle-outline" size={16} color={Colors.success} />
                  <Text style={styles.successText}>{passwordSuccess}</Text>
                </View>
              ) : null}
              <FormField
                label="Current password"
                value={currentPassword}
                onChangeText={(value) => {
                  setPasswordFormError(null);
                  setPasswordSuccess(null);
                  setCurrentPassword(value);
                }}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              <FormField
                label="New password"
                value={newPassword}
                onChangeText={(value) => {
                  setPasswordFormError(null);
                  setPasswordSuccess(null);
                  setNewPassword(value);
                }}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="At least 12 characters"
              />
              <FormField
                label="Confirm new password"
                value={confirmPassword}
                onChangeText={(value) => {
                  setPasswordFormError(null);
                  setPasswordSuccess(null);
                  setConfirmPassword(value);
                }}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
              />
              {passwordFormError ? (
                <StatusMessage error={new Error(passwordFormError)} />
              ) : null}
              {changePasswordMutation.error ? (
                <StatusMessage error={changePasswordMutation.error} />
              ) : null}
              <AppButton
                label="Update password"
                loading={changePasswordMutation.isPending}
                loadingLabel="Updating..."
                onPress={handleChangePassword}
              />
            </View>
          </View>
        ) : activeTab === "rooms" ? (
          <>
            <AppButton
              label="Add new room"
              onPress={() => router.push("/(app)/admin-room")}
            />
            {roomAffectedNotice ? (
              <View style={styles.policyAlert}>
                <Ionicons name="warning-outline" size={16} color={Colors.warning} />
                <Text style={styles.review}>{roomAffectedNotice}</Text>
              </View>
            ) : null}
            {quickStatusMutation.error ? (
              <StatusMessage error={quickStatusMutation.error} />
            ) : null}
            {roomsQuery.isLoading ? (
              <LoadingState label="Loading campus rooms..." />
            ) : roomsQuery.error ? (
              <ErrorState
                error={roomsQuery.error}
                onRetry={() => void roomsQuery.refetch()}
              />
            ) : roomsQuery.data?.length ? (
              roomsQuery.data.map((room: Room) => {
                const roomStatus = room.status ?? "ACTIVE";
                return (
                  <View key={room.id} style={styles.roomManageWrap}>
                    <RoomCard
                      room={room}
                      onPress={() =>
                        router.push({
                          pathname: "/(app)/admin-room",
                          params: { id: room.id },
                        })
                      }
                    />
                    <View style={styles.roomActions}>
                      <AppButton
                        label="Edit room"
                        accessibilityLabel={`Edit ${room.name}`}
                        variant="secondary"
                        size="sm"
                        onPress={() =>
                          router.push({
                            pathname: "/(app)/admin-room",
                            params: { id: room.id },
                          })
                        }
                        style={styles.tab}
                      />
                      {roomStatus === "ACTIVE" ? (
                        <AppButton
                          label="Renovation"
                          accessibilityLabel={`Set ${room.code} to renovation`}
                          variant="danger"
                          size="sm"
                          disabled={quickStatusMutation.isPending}
                          onPress={() =>
                            quickStatusMutation.mutate({
                              roomId: room.id,
                              nextStatus: "MAINTENANCE",
                            })
                          }
                          style={styles.tab}
                        />
                      ) : (
                        <AppButton
                          label="Re-enable"
                          accessibilityLabel={`Re-enable ${room.code}`}
                          size="sm"
                          disabled={quickStatusMutation.isPending}
                          onPress={() =>
                            quickStatusMutation.mutate({
                              roomId: room.id,
                              nextStatus: "ACTIVE",
                            })
                          }
                          style={styles.tab}
                        />
                      )}
                    </View>
                  </View>
                );
              })
            ) : (
              <View style={[styles.card, Shadows.card]}>
                <Text style={styles.empty}>No rooms added yet. Tap Add new room to get started.</Text>
              </View>
            )}
          </>
        ) : (
          <>
            {stats.isLoading ? (
              <LoadingState label="Loading statistics..." />
            ) : stats.error ? (
              <ErrorState error={stats.error} onRetry={() => void stats.refetch()} />
            ) : stats.data ? (
              <View style={styles.kpiSection}>
                <View style={styles.kpiRow}>
                  <View style={[styles.kpiCard, Shadows.subtle]}>
                    <Text style={styles.kpiLabel}>Pending today</Text>
                    <Text style={styles.kpiValue}>{stats.data.pendingToday}</Text>
                  </View>
                  <View style={[styles.kpiCard, Shadows.subtle]}>
                    <Text style={styles.kpiLabel}>Confirmed this week</Text>
                    <Text style={styles.kpiValue}>{stats.data.confirmedThisWeek}</Text>
                  </View>
                </View>
                <View style={[styles.busiestCard, Shadows.subtle]}>
                  <View style={styles.flex}>
                    <Text style={styles.kpiLabel}>Busiest room this week</Text>
                    <Text style={styles.busiestRoom}>
                      {stats.data.busiestRoom
                        ? `${stats.data.busiestRoom.code} · ${stats.data.busiestRoom.name}`
                        : "No confirmed bookings"}
                    </Text>
                  </View>
                  {stats.data.busiestRoom ? (
                    <View style={styles.bookingCountPill}>
                      <Text style={styles.bookingCountText}>
                        {stats.data.busiestRoom.bookings} bookings
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            ) : null}

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filters}
            >
              {statuses.map((value) => {
                const label = formatReservationStatus(value);
                const selected = status === value;
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setStatus(value);
                      setPage(1);
                    }}
                    style={[styles.filterPill, selected && styles.filterPillActive]}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        selected && styles.filterPillTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={[styles.datePanel, Shadows.subtle]}>
              <FormField
                label="Reservation date (YYYY-MM-DD)"
                value={draftDate}
                onChangeText={setDraftDate}
                placeholder="All dates"
                error={dateError || undefined}
              />
              <View style={styles.tabs}>
                <AppButton
                  label="Apply date"
                  size="sm"
                  onPress={applyDate}
                  style={styles.tab}
                />
                <AppButton
                  label="Clear date"
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    setDraftDate("");
                    setDate("");
                    setDateError("");
                    setPage(1);
                  }}
                  style={styles.tab}
                />
              </View>
            </View>

            {query.isLoading ? (
              <LoadingState label="Loading requests..." />
            ) : query.error ? (
              <ErrorState error={query.error} onRetry={() => void query.refetch()} />
            ) : (
              <>
                <Text style={styles.count}>
                  {query.data?.total ?? 0}{" "}
                  {status === "PENDING" ? "awaiting review" : "requests"}
                </Text>
                {query.data?.items.length ? (
                  query.data.items.map((item) => {
                    const badge = statusBadgeStyle(item.status);
                    return (
                      <View key={item.id} style={[styles.card, Shadows.card]}>
                        <View style={styles.cardHeader}>
                          <View style={styles.flex}>
                            <Text style={styles.room}>{item.room.name}</Text>
                            <Text style={styles.metaText}>
                              {item.room.code} · {toCampusLabel(item.startsAt)}
                            </Text>
                          </View>
                          <View
                            style={[
                              styles.statusPill,
                              { backgroundColor: badge.bg, borderColor: badge.border },
                            ]}
                          >
                            <Text style={[styles.statusPillText, { color: badge.text }]}>
                              {formatReservationStatus(item.status)}
                            </Text>
                          </View>
                        </View>

                        <Text style={styles.studentLine}>
                          {item.student.email} · {formatReservationStatus(item.status)}
                        </Text>

                        {item.purpose || item.organization || item.expectedAttendees != null ? (
                          <Text style={styles.submittedText}>
                            {[
                              item.purpose,
                              item.organization,
                              item.expectedAttendees != null
                                ? `${item.expectedAttendees}/${item.room.capacity} seats`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>
                        ) : null}

                        {item.policyReviewRequired ? (
                          <View style={styles.policyAlert}>
                            <Ionicons name="warning-outline" size={15} color={Colors.warning} />
                            <Text style={styles.review}>
                              Policy exception · review the time and date
                            </Text>
                          </View>
                        ) : null}

                        <Text style={styles.submittedText}>
                          Submitted {toCampusLabel(item.createdAt)}
                        </Text>

                        <AppButton
                          label="Review details"
                          accessibilityLabel={`Review ${item.room.name}`}
                          variant="secondary"
                          size="sm"
                          onPress={() =>
                            router.push({
                              pathname: "/(app)/admin-request/[id]",
                              params: { id: item.id },
                            })
                          }
                        />

                        {item.status === "PENDING" ? (
                          <>
                            <View style={styles.tabs}>
                              <AppButton
                                label="Approve"
                                accessibilityLabel={`Approve ${item.room.code}`}
                                size="sm"
                                disabled={decision.isPending}
                                loading={
                                  decision.isPending &&
                                  decision.variables?.id === item.id &&
                                  decision.variables.decision === "approve"
                                }
                                onPress={() => {
                                  decision.reset();
                                  decision.mutate({
                                    id: item.id,
                                    decision: "approve",
                                  });
                                }}
                                style={styles.tab}
                              />
                              <AppButton
                                label="Reject"
                                accessibilityLabel={`Reject ${item.room.code}`}
                                size="sm"
                                disabled={decision.isPending}
                                variant="danger"
                                onPress={() => {
                                  decision.reset();
                                  setRejectingId(item.id);
                                  setReason("");
                                }}
                                style={styles.tab}
                              />
                            </View>
                            {rejectingId === item.id ? (
                              <View style={styles.rejectBox}>
                                <FormField
                                  label={`Rejection reason for ${item.room.code}`}
                                  value={reason}
                                  onChangeText={setReason}
                                  maxLength={500}
                                  multiline
                                  placeholder="Required if rejecting"
                                />
                                <View style={styles.tabs}>
                                  <AppButton
                                    label="Cancel rejection"
                                    variant="secondary"
                                    size="sm"
                                    disabled={decision.isPending}
                                    onPress={() => setRejectingId(null)}
                                    style={styles.tab}
                                  />
                                  <AppButton
                                    label="Confirm rejection"
                                    size="sm"
                                    disabled={decision.isPending || !reason.trim()}
                                    loading={
                                      decision.isPending &&
                                      decision.variables?.id === item.id
                                    }
                                    variant="danger"
                                    onPress={() =>
                                      decision.mutate({
                                        id: item.id,
                                        decision: "reject",
                                        reason: reason.trim(),
                                      })
                                    }
                                    style={styles.tab}
                                  />
                                </View>
                              </View>
                            ) : null}
                            {decision.error && decision.variables?.id === item.id ? (
                              <StatusMessage error={decision.error} />
                            ) : null}
                          </>
                        ) : null}
                      </View>
                    );
                  })
                ) : (
                  <View style={[styles.card, Shadows.subtle]}>
                    <Text style={styles.empty}>No requests in this section.</Text>
                  </View>
                )}

                <View style={styles.tabs}>
                  {page > 1 ? (
                    <AppButton
                      label="Previous"
                      variant="secondary"
                      size="sm"
                      onPress={() => setPage((value) => value - 1)}
                      style={styles.tab}
                    />
                  ) : null}
                  {(query.data?.total ?? 0) > page * 20 ? (
                    <AppButton
                      label="Next"
                      variant="secondary"
                      size="sm"
                      onPress={() => setPage((value) => value + 1)}
                      style={styles.tab}
                    />
                  ) : null}
                </View>
              </>
            )}
          </>
        )}
      </Screen>
      <ConfirmationDialog
        visible={Boolean(scheduleToDelete)}
        title="Remove class schedule?"
        description={
          scheduleToDelete
            ? `${scheduleToDelete.room.code} · ${scheduleToDelete.title} (${toCampusLabel(scheduleToDelete.startsAt)}) will be removed.`
            : ""
        }
        confirmLabel="Remove schedule"
        cancelLabel="Keep schedule"
        tone="danger"
        loading={deleteScheduleMutation.isPending}
        error={deleteScheduleMutation.error}
        onClose={() => setScheduleToDelete(null)}
        onConfirm={() => {
          if (scheduleToDelete) {
            deleteScheduleMutation.mutate(scheduleToDelete.id);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { paddingTop: Spacing.md },
  segmentWrap: {
    backgroundColor: Colors.surface,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  segmentBar: {
    flexDirection: "row",
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
    padding: 4,
    gap: 4,
  },
  segmentItem: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 38,
    borderRadius: Radius.sm,
  },
  segmentItemActive: {
    backgroundColor: Colors.surface,
    ...Shadows.subtle,
  },
  segmentLabel: { ...Typography.label, color: Colors.textMuted },
  segmentLabelActive: { color: Colors.primary },
  kpiSection: { gap: Spacing.sm },
  kpiRow: { flexDirection: "row", gap: Spacing.sm },
  kpiCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: 4,
  },
  kpiLabel: { ...Typography.caption, color: Colors.textMuted },
  kpiValue: { ...Typography.display, color: Colors.text },
  busiestCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
  },
  busiestRoom: { ...Typography.bodyStrong, color: Colors.text, marginTop: 2 },
  bookingCountPill: {
    backgroundColor: Colors.primarySurface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  bookingCountText: { ...Typography.caption, color: Colors.primary },
  filters: { flexDirection: "row", gap: Spacing.sm, paddingVertical: 2 },
  filterPill: {
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  filterPillActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterPillText: { ...Typography.label, color: Colors.textSecondary },
  filterPillTextActive: { color: "#FFFFFF" },
  datePanel: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  tabs: { flexDirection: "row", gap: Spacing.sm },
  tab: { flex: 1 },
  flex: { flex: 1 },
  card: {
    backgroundColor: Colors.surface,
    padding: Spacing.lg,
    gap: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  room: { ...Typography.title, color: Colors.text },
  metaText: { ...Typography.body, color: Colors.textSecondary },
  studentLine: { ...Typography.label, color: Colors.textSecondary },
  submittedText: { ...Typography.caption, color: Colors.textMuted },
  statusPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  statusPillText: { ...Typography.overline },
  policyAlert: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.warningSurface,
    borderRadius: Radius.sm,
    padding: Spacing.sm,
  },
  review: { flex: 1, ...Typography.caption, color: Colors.warning },
  rejectBox: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  count: { ...Typography.label, color: Colors.textMuted },
  empty: { ...Typography.body, color: Colors.textMuted, textAlign: "center" },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.primarySurface,
    alignItems: "center",
    justifyContent: "center",
  },
  roomManageWrap: { gap: Spacing.sm },
  roomActions: { flexDirection: "row", gap: Spacing.sm },
  list: { gap: Spacing.md },
  successBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.successSurface,
    borderWidth: 1,
    borderColor: Colors.successBorder,
    borderRadius: Radius.sm,
    padding: Spacing.sm,
  },
  successText: { flex: 1, ...Typography.caption, color: Colors.success },
  emptyTitle: { ...Typography.title, color: Colors.text },
  requestTitle: { ...Typography.title, color: Colors.text },
});
