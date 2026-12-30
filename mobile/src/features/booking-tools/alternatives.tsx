import { useMutation } from "@tanstack/react-query";

import { Text, View } from "react-native";

import { AppButton } from "@/components/ui/app-button";

import { StatusMessage } from "@/components/ui/status-message";

import { Radius, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useI18n } from "@/providers/language-provider";
import { bookingError } from "@/features/reservations/booking-error";
import { toCampusLabel } from "@/lib/date-time";
import type { AvailabilityInput } from "@/types/domain";
import { bookingTools, type Suggestion } from "./repository";

export function Alternatives({
  input,
  onSelect,
  timeZone,
}: {
  input: AvailabilityInput & { roomId?: string; reservationId?: string };
  onSelect: (suggestion: Suggestion) => void;
  timeZone?: string;
}) {
  const { accessToken } = useAuth();
  const { colors } = useTheme();
  const { t, language } = useI18n();

  const query = useMutation({
    mutationFn: () => bookingTools.alternatives(input, accessToken),
  });
  const campusZone = query.data?.timeZone ?? timeZone;

  return (
    <View style={{ gap: Spacing.sm }}>
      <AppButton
        label={t("findAlternatives")}
        variant="secondary"
        loading={query.isPending}
        onPress={() => query.mutate()}
      />

      <Text style={{ ...Typography.caption, color: colors.textSecondary }}>
        {t("alternativesHint")}
      </Text>

      {query.error ? <StatusMessage error={bookingError(query.error, t)} /> : null}

      {query.data?.suggestions.length === 0 ? (
        <Text style={{ ...Typography.body, color: colors.textMuted }}>
          {t("noAlternatives")}
        </Text>
      ) : null}

      {query.data?.suggestions.map((s) => (
        <View
          key={`${s.room.id}:${s.startsAt}`}
          style={{
            padding: Spacing.md,
            gap: Spacing.sm,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: Radius.md,
          }}
        >
          <Text style={{ ...Typography.bodyStrong, color: colors.text }}>
            {s.room.code} · {s.room.name}
          </Text>

          <Text style={{ ...Typography.body, color: colors.textSecondary }}>
            {campusZone ? t("bookingTimeRange", { start: toCampusLabel(s.startsAt, campusZone, language), end: toCampusLabel(s.endsAt, campusZone, language) }) : t("bookingTimeUnknown")}
          </Text>

          <Text style={{ ...Typography.caption, color: colors.textMuted }}>
            {s.kind === "ROOM"
              ? t("alternativeRoom")
              : t("alternativeTime")}
          </Text>

          <AppButton label={t("selectAlternative")} onPress={() => onSelect(s)} />
        </View>
      ))}
    </View>
  );
}
