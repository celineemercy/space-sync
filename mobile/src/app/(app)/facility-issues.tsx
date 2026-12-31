import { useLocalSearchParams, useRouter } from "expo-router";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useState } from "react";
import { Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import {
  bookingTools,
  issueLabels,
  type FacilityIssue,
  type IssueStatus,
  type Upload,
} from "@/features/booking-tools/repository";
import { openPermissionDocument } from "@/features/admin/open-document";
import { reservationDocumentMime } from "@/features/reservations/document";
import { compressImageIfNeeded } from "@/lib/image-compression";
import { isOfflineError } from "@/features/reservations/use-cases";
import { cachePrivateTools, readPrivateTools } from "@/storage/database";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { toCampusLabel } from "@/lib/date-time";
import { Radius, Spacing, Typography } from "@/constants/theme";
export default function FacilityIssuesScreen() {
  const { roomId, roomName } = useLocalSearchParams<{
    roomId?: string;
    roomName?: string;
  }>();
  const { user, accessToken } = useAuth();
  const { colors } = useTheme();
  const client = useQueryClient();
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<Upload>();
  const [error, setError] = useState<Error | null>(null);
  const [status, setStatus] = useState<IssueStatus>();
  const query = useInfiniteQuery({
    queryKey: ["facility-issues", user?.id, status],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => {
      const key = `issues:${status ?? "all"}`;
      try {
        const result = await bookingTools.issues(
          status,
          pageParam,
          accessToken,
        );
        if (!pageParam && user)
          await cachePrivateTools(user.id, key, result).catch(() => undefined);
        return { ...result, stale: false, updatedAt: new Date().toISOString() };
      } catch (e) {
        if (isOfflineError(e) && !pageParam && user) {
          const cached = await readPrivateTools<{
            items: FacilityIssue[];
            nextCursor: string | null;
          }>(user.id, key);
          if (cached)
            return {
              ...cached.value,
              nextCursor: null,
              stale: true,
              updatedAt: cached.updatedAt,
            };
        }
        throw e;
      }
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30000,
  });
  const mutation = useMutation({
    mutationFn: () => {
      if (!roomId || description.trim().length < 3)
        throw new Error("Deskripsi masalah minimal 3 karakter.");
      return bookingTools.createIssue(roomId, description, photo, accessToken);
    },
    onSuccess: async () => {
      setDescription("");
      setPhoto(undefined);
      await client.invalidateQueries({ queryKey: ["facility-issues"] });
      router.setParams({ roomId: "", roomName: "" });
    },
  });
  const pick = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/jpeg", "image/png"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      const mimeType = reservationDocumentMime(asset);
      if (!mimeType.startsWith("image/") || (asset.size ?? 0) > 5 * 1024 * 1024)
        throw new Error("Gunakan foto JPG atau PNG maksimum 5 MB.");
      const prepared = await compressImageIfNeeded({ ...asset, mimeType });
      setPhoto(prepared);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Gagal memilih foto."));
    }
  };
  const stale = query.data?.pages.some((page) => page.stale);
  return (
    <Screen>
      <View style={{ gap: Spacing.md }}>
        <Text style={[Typography.headline, { color: colors.text }]}>
          {user?.role === "ADMIN" ? "Laporan fasilitas" : "Laporan Saya"}
        </Text>
        {roomId && user?.role === "STUDENT" ? (
          <>
            <Text style={[Typography.title, { color: colors.text }]}>
              Laporkan masalah · {roomName || roomId}
            </Text>
            <FormField
              label="Deskripsi masalah (wajib)"
              value={description}
              onChangeText={setDescription}
              multiline
              maxLength={2000}
            />
            <AppButton
              label={
                photo
                  ? `Foto: ${photo.name}`
                  : "Tambahkan foto (opsional, maks. 5 MB)"
              }
              variant="secondary"
              onPress={() => void pick()}
            />
            {photo ? (
              <>
                <Image
                  source={{ uri: photo.uri }}
                  style={{
                    width: "100%",
                    height: 150,
                    borderRadius: Radius.md,
                    backgroundColor: colors.surfaceMuted,
                  }}
                  contentFit="cover"
                />
                <AppButton
                  label="Hapus foto"
                  variant="secondary"
                  onPress={() => setPhoto(undefined)}
                />
              </>
            ) : null}
            <Text style={{ ...Typography.caption, color: colors.textMuted }}>
              Laporan diperiksa admin; ketersediaan ruangan tidak berubah
              otomatis.
            </Text>
            <AppButton
              label="Kirim laporan"
              loading={mutation.isPending}
              disabled={description.trim().length < 3}
              onPress={() => mutation.mutate()}
            />
          </>
        ) : null}
        {error || mutation.error ? (
          <StatusMessage error={error ?? mutation.error!} />
        ) : null}
        <View
          style={{ flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm }}
        >
          <AppButton
            label="Semua"
            variant="secondary"
            onPress={() => setStatus(undefined)}
          />
          {(Object.keys(issueLabels) as IssueStatus[]).map((s) => (
            <AppButton
              key={s}
              label={`${status === s ? "Dipilih: " : ""}${issueLabels[s]}`}
              variant="secondary"
              onPress={() => setStatus(s)}
            />
          ))}
        </View>
        {query.isLoading ? <Text style={{ color: colors.textMuted }}>Memuat laporan...</Text> : null}
        {query.error ? <StatusMessage error={query.error} /> : null}
        {stale ? (
          <OfflineBanner updatedAt={query.data?.pages[0].updatedAt ?? null} />
        ) : null}
        <AppButton
          label="Muat ulang laporan"
          variant="secondary"
          loading={query.isFetching}
          onPress={() => void query.refetch()}
        />
        {query.data?.pages
          .flatMap((page) => page.items)
          .map((issue) => (
            <IssueCard key={issue.id} issue={issue} stale={Boolean(stale)} />
          ))}
        {query.data?.pages[0].items.length === 0 ? (
          <Text style={{ ...Typography.body, color: colors.textMuted }}>Belum ada laporan pada status ini.</Text>
        ) : null}
        {query.hasNextPage ? (
          <AppButton
            label="Laporan berikutnya"
            loading={query.isFetchingNextPage}
            onPress={() => void query.fetchNextPage()}
          />
        ) : null}
      </View>
    </Screen>
  );
}
function IssueCard({ issue, stale }: { issue: FacilityIssue; stale: boolean }) {
  const { user, accessToken } = useAuth();
  const { colors } = useTheme();
  const client = useQueryClient();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const mutation = useMutation({
    mutationFn: (status: IssueStatus) =>
      bookingTools.updateIssue(issue.id, status, note, accessToken),
    onSuccess: async () => {
      setNote("");
      await client.invalidateQueries({ queryKey: ["facility-issues"] });
    },
  });
  return (
    <View
      style={{
        gap: Spacing.sm,
        padding: Spacing.md,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: Radius.md,
      }}
    >
      <Text style={[Typography.title, { color: colors.text }]}>
        {issue.room.code} · {issueLabels[issue.status]}
      </Text>
      <Text style={{ ...Typography.body, color: colors.textSecondary }}>{issue.description}</Text>
      <Text style={{ ...Typography.caption, color: colors.textMuted }}>{toCampusLabel(issue.createdAt)}</Text>
      {issue.photo ? (
        <AppButton
          label="Buka foto laporan"
          variant="secondary"
          disabled={stale}
          onPress={() => {
            void openPermissionDocument(
              accessToken,
              issue.id,
              issue.photo!.mime,
              `/facility-issues/${encodeURIComponent(issue.id)}/photo`,
            ).catch((e) => setError(e));
          }}
        />
      ) : null}
      {issue.updates.map((update) => (
        <Text key={update.id} style={{ ...Typography.caption, color: colors.textSecondary }}>
          {toCampusLabel(update.createdAt)} · {issueLabels[update.status]}
          {update.note ? `: ${update.note}` : ""}
        </Text>
      ))}
      {user?.role === "ADMIN" ? (
        <>
          <AppButton
            label="Kelola ruangan"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/(app)/admin-room",
                params: { id: issue.room.id },
              })
            }
          />
          {["NEW", "IN_PROGRESS"].includes(issue.status) ? (
            <>
              <FormField
                label="Tanggapan admin / alasan penolakan"
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={1000}
              />
              <AppButton
                label={
                  issue.status === "NEW" ? "Tandai diproses" : "Tandai selesai"
                }
                loading={mutation.isPending}
                disabled={stale}
                onPress={() =>
                  mutation.mutate(
                    issue.status === "NEW" ? "IN_PROGRESS" : "RESOLVED",
                  )
                }
              />
              <AppButton
                label="Tolak laporan"
                variant="danger"
                disabled={stale || !note.trim()}
                loading={mutation.isPending}
                onPress={() => mutation.mutate("REJECTED")}
              />
            </>
          ) : null}
        </>
      ) : null}
      {error || mutation.error ? (
        <StatusMessage error={error ?? mutation.error!} />
      ) : null}
    </View>
  );
}
