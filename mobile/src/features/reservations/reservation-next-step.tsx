import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Text } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { toCampusLabel } from "@/lib/date-time";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import type { Reservation } from "@/types/domain";

export function reservationStatusLabel(
  reservation: Reservation,
  now: number,
  t: ReturnType<typeof useI18n>["t"],
) {
  if (reservation.checkedOutAt) return t("statusCheckedOut");
  if (reservation.status === "PENDING") return t("statusPending");
  if (reservation.status === "CONFIRMED") {
    return Date.parse(reservation.endsAt) <= now
      ? t("statusCompleted")
      : t("statusApproved");
  }
  if (reservation.status === "NO_SHOW") return t("statusNoShow");
  if (reservation.status === "EXPIRED") return t("statusExpired");
  if (reservation.status === "REJECTED") return t("statusRejected");
  return t("statusCancelled");
}

export function useReservationClock(reservations: readonly Reservation[]) {
  const [now, setNow] = useState(Date.now);
  let next = Infinity;
  for (const reservation of reservations) {
    for (const time of [
      Date.parse(reservation.pendingExpiresAt ?? ""),
      Date.parse(reservation.checkInWindow?.opensAt ?? ""),
      Date.parse(reservation.checkInWindow?.closesAt ?? "") + 1,
      Date.parse(reservation.startsAt),
      Date.parse(reservation.endsAt),
    ]) {
      if (time > now && time < next) next = time;
    }
  }
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timeout = setTimeout(
      () => setNow(Date.now()),
      Math.min(60_000, Math.max(1, next - Date.now())),
    );
    return () => clearTimeout(timeout);
  }, [next, now]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(Date.now());
    });
    return () => subscription.remove();
  }, []);
  return now;
}

export function ReservationNextStep({
  reservation,
  timeZone,
  now,
  stale,
  onRefresh,
  compact,
}: {
  reservation: Reservation;
  timeZone?: string;
  now: number;
  stale: boolean;
  onRefresh: () => void;
  compact?: boolean;
}) {
  const { t, language } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const textStyle = { color: colors.textSecondary };
  const showRefresh = (message: string) => (
    <>
      <Text style={textStyle}>{message}</Text>
      <AppButton
        label={t("refreshBooking")}
        variant="secondary"
        size="sm"
        onPress={onRefresh}
      />
    </>
  );

  if (reservation.status === "REJECTED") {
    const reason =
      reservation.rejectionReason?.trim() || t("noRejectionReason");
    return (
      <>
        <Text
          accessibilityLabel={t("rejectionReasonLabel", { reason })}
          style={{ color: colors.danger }}
        >
          {t("rejectedReasonDisplay", { reason })}
        </Text>
        <AppButton
          label={t("newBookingForRoom")}
          variant="secondary"
          size="sm"
          onPress={() =>
            router.push({
              pathname: "/(app)/room/[id]",
              params: { id: reservation.room.id },
            })
          }
        />
      </>
    );
  }
  if (reservation.status === "PENDING") {
    const deadline = Date.parse(reservation.pendingExpiresAt ?? "");
    if (now >= deadline) return showRefresh(t("pendingRefresh"));
    if (!timeZone || !Number.isFinite(deadline))
      return showRefresh(t("bookingRefreshTime"));
    return (
      <Text style={textStyle}>
        {t("pendingDeadline", {
          time: toCampusLabel(new Date(deadline), timeZone, language),
        })}
      </Text>
    );
  }
  if (
    reservation.status !== "CONFIRMED" ||
    reservation.checkedInAt ||
    reservation.checkedOutAt
  )
    return null;

  const opens = Date.parse(reservation.checkInWindow?.opensAt ?? "");
  const closes = Date.parse(reservation.checkInWindow?.closesAt ?? "");
  if (
    !timeZone ||
    !Number.isFinite(opens) ||
    !Number.isFinite(closes) ||
    opens > closes
  ) {
    return Date.parse(reservation.endsAt) >= now
      ? showRefresh(t("bookingRefreshTime"))
      : null;
  }
  if (now > closes) return <Text style={textStyle}>{t("checkInClosed")}</Text>;
  const time = toCampusLabel(
    new Date(now < opens ? opens : closes),
    timeZone,
    language,
  );
  return (
    <>
      <Text style={textStyle}>
        {t(now < opens ? "checkInOpens" : "checkInCloses", { time })}
      </Text>
      {now >= opens && !stale ? (
        <AppButton
          label={t(compact ? "checkIn" : "scanQrToCheckIn")}
          size="sm"
          onPress={() => {
            const current = Date.now();
            if (current < opens || current > closes) {
              onRefresh();
              return;
            }
            router.push({
              pathname: "/(app)/scan",
              params: { reservationId: reservation.id },
            });
          }}
        />
      ) : null}
    </>
  );
}
