import { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { StatusMessage } from "@/components/ui/status-message";
import { Spacing, Typography } from "@/constants/theme";
import { cancelReminder, isReminderScheduled, reminderDate, scheduleReminder } from "@/features/reminders/reminders";
import { useTheme } from "@/providers/theme-provider";
import type { Reservation } from "@/types/domain";

export function ReminderButton({ reservation }: { reservation: Reservation }) {
  const { colors } = useTheme();
  const [scheduled, setScheduled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void isReminderScheduled(reservation.id).then((value) => {
      if (active) setScheduled(value);
    }).catch((reason) => {
      if (active) setError(reason instanceof Error ? reason : new Error("Unable to check reminder."));
    });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [reservation.id]);

  if (Platform.OS === "web" || (!scheduled && !reminderDate(reservation.startsAt))) return null;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (scheduled) await cancelReminder(reservation.id);
      else await scheduleReminder(reservation);
      if (mounted.current) setScheduled(!scheduled);
    } catch (reason) {
      if (mounted.current) {
        setError(reason instanceof Error ? reason : new Error("Unable to update reminder."));
      }
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.hint, { color: colors.textMuted }]}>Optional: get a notification 30 minutes before this reservation.</Text>
      {error ? <StatusMessage error={error} /> : null}
      <AppButton label={scheduled ? "Turn off reminder" : "Remind me 30 min before"} variant="secondary" loading={busy} onPress={() => void toggle()} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.sm },
  hint: { ...Typography.caption },
});
