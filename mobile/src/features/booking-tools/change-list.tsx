import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { bookingTools, type ChangeRequest } from "./repository";
import { openPermissionDocument } from "@/features/admin/open-document";
import { useAuth } from "@/providers/auth-provider";
import { toCampusLabel } from "@/lib/date-time";
import { Colors, Spacing, Typography } from "@/constants/theme";
const labels = {
  PENDING: "Menunggu persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  WITHDRAWN: "Ditarik",
  EXPIRED: "Kedaluwarsa",
};
export function ChangeList({ reservationId }: { reservationId?: string }) {
  const { accessToken, user } = useAuth();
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
      <Text style={Typography.title}>Permintaan perubahan</Text>
      {!reservationId ? <AppButton label={pendingOnly ? "Tampilkan semua riwayat" : "Tampilkan yang menunggu"} variant="secondary" onPress={() => setPendingOnly(value => !value)} /> : null}
      {query.isLoading ? <Text>Memuat perubahan...</Text> : null}
      {query.error ? (
        <>
          <StatusMessage error={query.error} />
          <AppButton
            label="Muat ulang perubahan"
            onPress={() => void query.refetch()}
          />
        </>
      ) : null}
      {query.data?.pages[0].items.length === 0 ? (
        <Text>Belum ada permintaan perubahan.</Text>
      ) : null}
      {query.data?.pages.flatMap(page => page.items).map((c) => (
        <ChangeCard key={c.id} change={c} />
      ))}
      {query.hasNextPage ? <AppButton label="Perubahan berikutnya" loading={query.isFetchingNextPage} onPress={() => void query.fetchNextPage()} /> : null}
    </View>
  );
}
function ChangeCard({ change: c }: { change: ChangeRequest }) {
  const { accessToken, user } = useAuth();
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
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        padding: Spacing.md,
      }}
    >
      <Text style={Typography.bodyStrong}>{labels[c.status]}</Text>
      <Text>
        Semula: {c.originalRoomCode} · {toCampusLabel(c.originalStartsAt)} –{" "}
        {toCampusLabel(c.originalEndsAt)}
      </Text>
      <Text>
        Usulan: {c.room.code} · {toCampusLabel(c.startsAt)} –{" "}
        {toCampusLabel(c.endsAt)}
      </Text>
      {c.rejectionReason ? <Text>Alasan: {c.rejectionReason}</Text> : null}
      <AppButton
        label="Buka dokumen izin baru"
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
            <Text>Slot tujuan akan diperiksa ulang saat disetujui.</Text>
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
            label="Tarik permintaan perubahan"
            variant="secondary"
            loading={mutation.isPending}
            onPress={() => mutation.mutate("withdraw")}
          />
        )
      ) : null}
      {mutation.error || error ? (
        <StatusMessage error={mutation.error ?? error!} />
      ) : null}
    </View>
  );
}
