import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { bookingTools, type ChangeRequest } from "./repository";
import { openPermissionDocument } from "@/features/admin/open-document";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useI18n } from "@/providers/language-provider";
import { bookingError } from "@/features/reservations/booking-error";
import { toCampusLabel } from "@/lib/date-time";
import { Radius, Spacing, Typography } from "@/constants/theme";
const labels = {
  PENDING: "Menunggu persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  WITHDRAWN: "Ditarik",
  EXPIRED: "Kedaluwarsa",
};
const studentStatuses = {
  PENDING: "statusPending",
  APPROVED: "statusApproved",
  REJECTED: "statusRejected",
  WITHDRAWN: "bookingChangeWithdrawn",
  EXPIRED: "statusExpired",
} as const;

export function ChangeList({ reservationId, timeZone }: { reservationId?: string; timeZone?: string }) {
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const student = Boolean(reservationId) && user?.role !== "ADMIN";
  const [pendingOnly, setPendingOnly] = useState(!reservationId);
  const query = useInfiniteQuery({
    queryKey: ["reservation-changes", user?.id, reservationId, pendingOnly],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => bookingTools.changePage(reservationId, pageParam, pendingOnly, accessToken),
    getNextPageParam: last => last.nextCursor ?? undefined,
    refetchInterval: 30000,
  });
  return (
    <View style={{ gap: Spacing.md }}>
      <Text style={[Typography.title, { color: colors.text }]}>{student ? t("bookingChanges") : "Permintaan perubahan"}</Text>
      {!reservationId ? <AppButton label={pendingOnly ? "Tampilkan semua riwayat" : "Tampilkan yang menunggu"} variant="secondary" onPress={() => setPendingOnly(value => !value)} /> : null}
      {query.isLoading ? <Text style={{ color: colors.textMuted }}>{student ? t("loadingBookingChanges") : "Memuat perubahan..."}</Text> : null}
      {query.error ? (
        <>
          <StatusMessage error={student ? bookingError(query.error, t) : query.error} />
          <AppButton
            label={student ? t("refreshBookingChanges") : "Muat ulang perubahan"}
            onPress={() => void query.refetch()}
          />
        </>
      ) : null}
      {query.data?.pages[0].items.length === 0 ? (
        <Text style={{ color: colors.textMuted }}>{student ? t("noBookingChanges") : "Belum ada permintaan perubahan."}</Text>
      ) : null}
      {query.data?.pages.flatMap(page => page.items).map((c) => (
        <ChangeCard key={c.id} change={c} student={student} timeZone={timeZone} />
      ))}
      {query.hasNextPage ? <AppButton label={student ? t("moreBookingChanges") : "Perubahan berikutnya"} loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    </View>
  );
}
function ChangeCard({ change: c, student, timeZone }: { change: ChangeRequest; student: boolean; timeZone?: string }) {
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const bookingRange = (start: string, end: string) => timeZone
    ? t("bookingTimeRange", { start: toCampusLabel(start, timeZone, language), end: toCampusLabel(end, timeZone, language) })
    : t("bookingTimeUnknown");
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const mutation = useMutation({
    mutationFn: (action: "approve" | "reject" | "withdraw") =>
      bookingTools.decide(c.id, action, reason, accessToken),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["reservation-changes"] }),
        client.invalidateQueries({ queryKey: ["reservations"] }),
        client.invalidateQueries({ queryKey: ["admin-requests"] }),
        client.invalidateQueries({ queryKey: ["room-schedule"] }),
      ]);
    },
  });
  return (
    <View
      style={{
        gap: Spacing.sm,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: Radius.md,
        padding: Spacing.md,
      }}
    >
      <Text style={[Typography.bodyStrong, { color: colors.text }]}>{student ? t(studentStatuses[c.status]) : labels[c.status]}</Text>
      <Text style={{ ...Typography.body, color: colors.textSecondary }}>
        {student ? t("originalBooking", { room: c.originalRoomCode, time: bookingRange(c.originalStartsAt, c.originalEndsAt) }) :
          `Semula: ${c.originalRoomCode} · ${toCampusLabel(c.originalStartsAt)} – ${toCampusLabel(c.originalEndsAt)}`}
      </Text>
      <Text style={{ ...Typography.body, color: colors.textSecondary }}>
        {student ? t("proposedBooking", { room: c.room.code, time: bookingRange(c.startsAt, c.endsAt) }) :
          `Usulan: ${c.room.code} · ${toCampusLabel(c.startsAt)} – ${toCampusLabel(c.endsAt)}`}
      </Text>
      {c.rejectionReason ? <Text style={{ ...Typography.body, color: colors.danger }}>{student ? t("rejectedReasonDisplay", { reason: c.rejectionReason }) : `Alasan: ${c.rejectionReason}`}</Text> : null}
      <AppButton
        label={student ? t("openNewBookingDocument") : "Buka dokumen izin baru"}
        variant="secondary"
        onPress={() => {
          setError(null);
          void openPermissionDocument(
            accessToken,
            c.id,
            c.document.mime,
            `/reservation-changes/${encodeURIComponent(c.id)}/document`,
          ).catch((e) => setError(e));
        }}
      />
      {c.status === "PENDING" ? (
        user?.role === "ADMIN" ? (
          <>
            <Text style={{ ...Typography.caption, color: colors.textMuted }}>Slot tujuan akan diperiksa ulang saat disetujui.</Text>
            <AppButton
              label="Setujui perubahan"
              loading={mutation.isPending}
              onPress={() => mutation.mutate("approve")}
            />
            <FormField
              label="Alasan penolakan"
              value={reason}
              onChangeText={setReason}
              maxLength={500}
            />
            <AppButton
              label="Tolak perubahan"
              variant="danger"
              disabled={!reason.trim()}
              loading={mutation.isPending}
              onPress={() => mutation.mutate("reject")}
            />
          </>
        ) : (
          <AppButton
            label={t("withdrawBookingChange")}
            variant="secondary"
            loading={mutation.isPending}
            onPress={() => mutation.mutate("withdraw")}
          />
        )
      ) : null}
      {mutation.error || error ? (
        <StatusMessage error={student ? bookingError(mutation.error ?? error, t) : mutation.error ?? error} />
      ) : null}
    </View>
  );
}
