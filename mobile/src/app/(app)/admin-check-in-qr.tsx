import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { Screen } from "@/components/ui/screen";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

export default function AdminCheckInQrScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const enabled = user?.role === "ADMIN" && Boolean(roomId);
  const qr = useQuery({
    queryKey: ["admin-check-in-qr", user?.id, roomId],
    enabled,
    queryFn: ({ signal }) => apiRequest<{ image: string; expiresAt: string }>(
      `/rooms/${encodeURIComponent(roomId)}/check-in-qr`, { signal }, accessToken,
    ),
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  });
  if (!enabled) return null;
  const valid = qr.data && Date.parse(qr.data.expiresAt) > now;
  return (
    <Screen>
      {valid && qr.data ? (
        <>
          <Image
            source={{ uri: qr.data.image }}
            style={styles.qr}
            contentFit="contain"
            cachePolicy="none"
            accessibilityLabel="Room check-in QR code"
          />
          <Text style={{ color: colors.text }}>Scan this code in Space Sync to check in.</Text>
        </>
      ) : qr.error ? (
        <ErrorState error={qr.error} onRetry={() => void qr.refetch()} retrying={qr.isFetching} />
      ) : (
        <LoadingState label="Refreshing check-in QR..." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  qr: { width: "100%", maxWidth: 400, aspectRatio: 1, alignSelf: "center" },
});
