import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography, type ThemeColors } from "@/constants/theme";
import { openPermissionDocument } from "@/features/admin/open-document";
import { decideRequest, getAdminRequest } from "@/features/admin/repository";
import { useBookingContext } from "@/features/rooms/booking-context";
import { toCampusLabel } from "@/lib/date-time";
import { logRuntime } from "@/lib/runtime-log";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

const REJECTION_PRESETS = [
  "Missing required permit signature",
  "Overlaps scheduled campus event",
  "Incomplete booking details",
  "Room unavailable for maintenance",
] as const;

export default function AdminRequestScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? "") : (params.id ?? "");
  const { accessToken, isAuthenticated, user } = useAuth();
  const authed = isAuthenticated ?? Boolean(accessToken);
  const router = useRouter();
  const client = useQueryClient();
  const bookingContext = useBookingContext();
  const timeZone =
    typeof bookingContext.data === "string"
      ? bookingContext.data
      : "Asia/Jakarta";
  const [reason, setReason] = useState("");
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["admin-request", id],
    enabled: user?.role === "ADMIN" && Boolean(id && authed),
    queryFn: () => getAdminRequest(accessToken, id),
  });
  const mutation = useMutation({
    mutationFn: (value: "approve" | "reject") =>
      decideRequest(
        accessToken,
        id,
        value,
        value === "reject" ? reason.trim() : undefined,
      ),
    onSuccess: async () => {
      setDecision(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["admin-requests"] }),
        client.invalidateQueries({ queryKey: ["admin-request", id] }),
        client.invalidateQueries({ queryKey: ["admin-stats"] }),
        client.invalidateQueries({ queryKey: ["reservations"] }),
        client.invalidateQueries({ queryKey: ["room-schedule"] }),
      ]);
      router.back();
    },
    onError: () => {
      logRuntime("warn", "admin_decision_failed");
      void query.refetch();
    },
  });

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={styles.value}>Admin access required.</Text>
      </Screen>
    );
  }
  if (query.isLoading) {
    return (
      <Screen>
        <LoadingState label="Loading request..." />
      </Screen>
    );
  }
  if (query.error || !query.data) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }

  const item = query.data;
  return (
    <Screen>
      <View style={styles.headerBlock}>
        <Text style={styles.code}>{item.room.code}</Text>
        <Text style={styles.title}>{item.room.name}</Text>
      </View>

      <View style={[styles.card, Shadows.card]}>
        <Text style={styles.label}>Student</Text>
        <Text style={styles.value}>{item.student.email}</Text>
        {item.student.fullName || item.student.studentId ? (
          <Text style={styles.subvalue}>
            {[item.student.fullName, item.student.studentId]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}

        <Text style={styles.label}>Room and time</Text>
        <Text style={styles.value}>
          {item.room.code} · {item.room.location}
        </Text>
        <Text style={styles.subvalue}>
          {toCampusLabel(item.startsAt, timeZone)} – {toCampusLabel(item.endsAt, timeZone)}
        </Text>

        <Text style={styles.label}>Status</Text>
        <Text style={styles.value}>{item.status}</Text>

        {item.purpose ? (
          <>
            <Text style={styles.label}>Purpose</Text>
            <Text style={styles.value}>{item.purpose}</Text>
          </>
        ) : null}

        {item.organization ? (
          <>
            <Text style={styles.label}>Organization</Text>
            <Text style={styles.value}>{item.organization}</Text>
          </>
        ) : null}

        {item.expectedAttendees != null ? (
          <>
            <Text style={styles.label}>Expected attendees</Text>
            <Text style={styles.value}>
              {item.expectedAttendees} / {item.room.capacity} seats
            </Text>
          </>
        ) : null}

        {item.policyReviewRequired ? (
          <View style={styles.policyBox}>
            <Ionicons name="warning-outline" size={18} color={colors.warning} />
            <Text style={styles.review}>
              Policy exception: this older request exceeds the new booking horizon or eight hour limit. Review before deciding.
            </Text>
          </View>
        ) : null}

        {item.status === "PENDING" && item.pendingExpiresAt ? (
          <Text style={styles.subvalue}>
            Request expires {toCampusLabel(item.pendingExpiresAt, timeZone)}
          </Text>
        ) : null}

        {item.rejectionReason ? (
          <Text style={styles.reasonText}>Reason: {item.rejectionReason}</Text>
        ) : null}

        <Text style={styles.label}>Permission document</Text>
        <AppButton
          label={`Open ${item.document?.name ?? "document"}`}
          variant="secondary"
          disabled={!item.document}
          onPress={async () => {
            try {
              setOpenError(null);
              await openPermissionDocument(
                accessToken,
                id,
                item.document?.mime ?? "application/pdf",
              );
            } catch {
              logRuntime("warn", "document_open_failed");
              setOpenError("Unable to open the document. Try again.");
            }
          }}
        />
        {openError ? <StatusMessage error={new Error(openError)} /> : null}
      </View>

      {mutation.error ? <StatusMessage error={mutation.error} /> : null}

      {item.status === "PENDING" ? (
        <View style={[styles.card, Shadows.card]}>
          <Text style={styles.label}>Quick rejection reasons</Text>
          <View style={styles.presetRow}>
            {REJECTION_PRESETS.map((preset) => (
              <Pressable
                key={preset}
                accessibilityRole="button"
                onPress={() => setReason(preset)}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor:
                      reason === preset
                        ? colors.dangerSurface
                        : colors.surfaceMuted,
                    borderColor:
                      reason === preset ? colors.danger : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.presetText,
                    {
                      color:
                        reason === preset
                          ? colors.danger
                          : colors.textSecondary,
                    },
                  ]}
                >
                  {preset}
                </Text>
              </Pressable>
            ))}
          </View>
          <FormField
            label="Rejection reason"
            value={reason}
            onChangeText={setReason}
            maxLength={500}
            multiline
            placeholder="Required if rejecting"
          />
          <AppButton
            label="Approve request"
            onPress={() => {
              mutation.reset();
              setDecision("approve");
            }}
          />
          <AppButton
            label="Reject request"
            variant="danger"
            disabled={!reason.trim()}
            onPress={() => {
              mutation.reset();
              setDecision("reject");
            }}
          />
        </View>
      ) : null}

      <ConfirmationDialog
        visible={decision !== null}
        title={decision === "approve" ? "Approve this request?" : "Reject this request?"}
        description={`${item.room.name} · ${toCampusLabel(item.startsAt, timeZone)} – ${toCampusLabel(item.endsAt, timeZone)}. ${decision === "approve" ? `Confirm for ${item.student.email}?` : `Reason: ${reason.trim()}`}`}
        confirmLabel={decision === "approve" ? "Approve" : "Reject"}
        cancelLabel="Go back"
        tone={decision === "reject" ? "danger" : undefined}
        loading={mutation.isPending}
        error={mutation.error}
        onClose={() => setDecision(null)}
        onConfirm={() => {
          if (decision) mutation.mutate(decision);
        }}
      />
    </Screen>
  );
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headerBlock: { gap: 2 },
    code: { ...Typography.overline, color: colors.primary },
    title: { ...Typography.headline, color: colors.text },
    card: {
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      gap: Spacing.sm,
    },
    label: { ...Typography.caption, color: colors.textMuted, marginTop: Spacing.xs },
    value: { ...Typography.bodyStrong, color: colors.text },
    subvalue: { ...Typography.body, color: colors.textSecondary },
    reasonText: { ...Typography.body, color: colors.danger },
    policyBox: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: Spacing.sm,
      backgroundColor: colors.warningSurface,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      padding: Spacing.md,
    },
    review: { flex: 1, ...Typography.body, color: colors.warning },
    presetRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
    presetChip: {
      paddingHorizontal: Spacing.sm,
      paddingVertical: 6,
      borderRadius: Radius.pill,
      borderWidth: 1,
    },
    presetText: { ...Typography.caption },
  });
}
