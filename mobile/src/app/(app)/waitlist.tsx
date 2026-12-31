import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { useWaitlist } from "@/features/room-workflows/queries";
import { apiRequest } from "@/lib/api";
import { toCampusLabel } from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export default function WaitlistScreen() {
  const { entryId } = useLocalSearchParams<{ entryId?: string }>();
  const { accessToken } = useAuth();
  const { colors } = useTheme();
  const { language } = useI18n();
  const isId = language === "id";
  const router = useRouter();
  const client = useQueryClient();
  const query = useWaitlist();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const leave = useMutation({
    mutationFn: (id: string) => apiRequest(`/waitlist/${encodeURIComponent(id)}`, { method: "DELETE" }, accessToken),
    onSuccess: () => Promise.all([
      client.invalidateQueries({ queryKey: ["waitlist"] }),
      client.invalidateQueries({ queryKey: ["room-schedule"] }),
      client.invalidateQueries({ queryKey: ["availability"] }),
    ]),
  });
  const items = query.data?.items ?? [];
  const focused = items.find((item) => item.id === entryId);

  return (
    <Screen>
      {query.isLoading ? (
        <LoadingState label={isId ? "Memuat daftar tunggu..." : "Loading waitlist..."} />
      ) : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : null}
      {query.data && !items.length ? (
        <Text style={{ color: colors.text }}>
          {isId ? "Belum ada reservasi dalam daftar tunggu." : "No waitlisted reservations."}
        </Text>
      ) : null}
      {entryId && query.data && !focused ? (
        <Text style={{ color: colors.text }}>
          {isId ? "Penawaran ini sudah tidak tersedia." : "This offer is unavailable."}
        </Text>
      ) : null}
      {(focused ? [focused, ...items.filter((item) => item !== focused)] : items).map((item) => {
        const offered = item.state === "OFFERED" && Date.parse(item.offerExpiresAt ?? "") > now;
        const state = item.state === "OFFERED" && !offered ? "EXPIRED" : item.state;
        return (
          <View key={item.id} style={{ gap: 8, paddingVertical: 12 }}>
            <Text style={{ color: colors.text }}>{item.room.name} · {state.toLowerCase()}</Text>
            <Text style={{ color: colors.text }}>{toCampusLabel(item.startsAt, undefined, language)} – {toCampusLabel(item.endsAt, undefined, language)}</Text>
            {offered ? <>
              <Text style={{ color: colors.text }}>
                {isId
                  ? `Kirim reservasi sebelum ${toCampusLabel(item.offerExpiresAt!, undefined, language)}.`
                  : `Submit your booking by ${toCampusLabel(item.offerExpiresAt!, undefined, language)}.`}
              </Text>
              <AppButton label={isId ? "Klaim penawaran" : "Claim offer"} onPress={() => router.push({
                pathname: "/(app)/room/[id]",
                params: { id: item.room.id, startsAt: item.startsAt, endsAt: item.endsAt, offerId: item.id },
              })} />
            </> : null}
            {state === "QUEUED" || offered ? (
              <AppButton
                label={
                  offered
                    ? isId
                      ? "Tolak penawaran"
                      : "Decline offer"
                    : isId
                      ? "Keluar dari daftar tunggu"
                      : "Leave waitlist"
                }
                variant="secondary"
                loading={leave.isPending && leave.variables === item.id}
                onPress={() => leave.mutate(item.id)}
              />
            ) : null}
            {item.reservationId ? <AppButton label={isId ? "Buka reservasi" : "Open reservation"} variant="secondary" onPress={() =>
              router.push({ pathname: "/(app)/reservation/[id]", params: { id: item.reservationId! } })
            } /> : null}
          </View>
        );
      })}
      {leave.error ? <StatusMessage error={leave.error} /> : null}
    </Screen>
  );
}
