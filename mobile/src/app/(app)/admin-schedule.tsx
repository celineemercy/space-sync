import { useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DateTimeControls } from "@/components/date-time-controls";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography, type ThemeColors } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";
import { parseClassScheduleCsv } from "@/features/admin/csv-schedule";
import {
  createClassSchedule,
  importClassSchedules,
  listAdminRooms,
} from "@/features/admin/repository";
import {
  combineDateAndTime,
  defaultSearchRange,
  toCampusInstant,
} from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";

export default function AdminScheduleScreen() {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accessToken, isAuthenticated, user } = useAuth();
  const authed = isAuthenticated ?? Boolean(accessToken);

  const [mode, setMode] = useState<"single" | "csv">("single");
  const [initial] = useState(defaultSearchRange);
  const [roomId, setRoomId] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.startsAt);
  const [endTime, setEndTime] = useState(initial.endsAt);
  const [repeatWeeks, setRepeatWeeks] = useState("1");
  const [csvText, setCsvText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  const roomsQuery = useQuery({
    queryKey: ["admin-rooms", user?.id],
    enabled: user?.role === "ADMIN" && authed,
    queryFn: () => listAdminRooms(accessToken),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-schedules"] }),
      queryClient.invalidateQueries({ queryKey: ["room-schedule"] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const startsAt = toCampusInstant(combineDateAndTime(date, startTime));
      const endsAt = toCampusInstant(combineDateAndTime(date, endTime));
      return createClassSchedule(accessToken, {
        roomId: roomId || (roomsQuery.data?.[0]?.id ?? ""),
        title: title.trim(),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        repeatWeeks: Number(repeatWeeks) || 1,
      });
    },
    onSuccess: async (result) => {
      await invalidateAll();
      setSummary(
        `Added ${result.createdCount} class session(s).`,
      );
      setTitle("");
    },
  });

  const importMutation = useMutation({
    mutationFn: () => {
      const parsed = parseClassScheduleCsv(csvText);
      if (parsed.error) throw new Error(parsed.error);
      return importClassSchedules(accessToken, parsed.rows);
    },
    onSuccess: async (result) => {
      await invalidateAll();
      setSummary(
        `Imported ${result.createdCount} class session(s).`,
      );
      setCsvText("");
    },
  });

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={styles.body}>Admin access required.</Text>
      </Screen>
    );
  }

  if (roomsQuery.isLoading) {
    return (
      <Screen>
        <LoadingState label="Loading rooms..." />
      </Screen>
    );
  }

  if (roomsQuery.error) {
    return (
      <Screen>
        <ErrorState
          error={roomsQuery.error}
          retrying={roomsQuery.isFetching}
          onRetry={() => void roomsQuery.refetch()}
        />
      </Screen>
    );
  }

  const rooms = roomsQuery.data ?? [];
  const selectedRoomId = roomId || rooms[0]?.id || "";

  const handleSaveSingle = () => {
    setFormError(null);
    setSummary(null);
    if (!selectedRoomId) {
      setFormError("Create a room before adding a class schedule.");
      return;
    }
    if (title.trim().length < 2) {
      setFormError("Enter a class title (at least 2 characters).");
      return;
    }
    const weeks = Number(repeatWeeks);
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 20) {
      setFormError("Repeat weeks must be between 1 and 20.");
      return;
    }
    const startsAt = toCampusInstant(combineDateAndTime(date, startTime));
    const endsAt = toCampusInstant(combineDateAndTime(date, endTime));
    if (endsAt <= startsAt) {
      setFormError("End time must be after start time.");
      return;
    }
    createMutation.mutate();
  };

  return (
    <Screen contentContainerStyle={styles.content}>
      <Text style={styles.title}>Class schedules</Text>
      <Text style={styles.subtitle}>
        Add recurring weekly lectures or import a semester CSV timetable.
      </Text>

      <View style={styles.modeRow}>
        {(
          [
            { id: "single", label: "Add / Recurring" },
            { id: "csv", label: "Import CSV" },
          ] as const
        ).map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === item.id }}
            onPress={() => {
              setMode(item.id);
              setFormError(null);
              setSummary(null);
            }}
            style={[styles.modePill, mode === item.id && styles.modePillActive]}
          >
            <Text
              style={[
                styles.modeLabel,
                mode === item.id && styles.modeLabelActive,
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {summary ? (
        <View style={styles.successBox}>
          <Text style={styles.successText}>{summary}</Text>
          <AppButton
            label="Back to admin"
            variant="secondary"
            size="sm"
            onPress={() => router.back()}
          />
        </View>
      ) : null}

      {mode === "single" ? (
        <View style={[styles.card, Shadows.card]}>
          <Text style={styles.label}>Room</Text>
          <View style={styles.roomChips}>
            {rooms.map((room) => {
              const active = room.id === selectedRoomId;
              return (
                <Pressable
                  key={room.id}
                  accessibilityRole="radio"
                  accessibilityLabel={`Room ${room.code}`}
                  accessibilityState={{ checked: active }}
                  onPress={() => setRoomId(room.id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {room.code}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <FormField
            label="Class / Course title *"
            placeholder="e.g., Data Structures & Algorithms"
            value={title}
            onChangeText={setTitle}
            maxLength={120}
          />

          <DateTimeControls
            date={date}
            startsAt={startTime}
            endsAt={endTime}
            onDateChange={(nextDate) => {
              setDate(nextDate);
              setStartTime(combineDateAndTime(nextDate, startTime));
              setEndTime(combineDateAndTime(nextDate, endTime));
            }}
            onStartChange={setStartTime}
            onEndChange={setEndTime}
          />

          <FormField
            label="Repeat weekly (1–20 weeks)"
            keyboardType="number-pad"
            value={repeatWeeks}
            onChangeText={(value) => setRepeatWeeks(value.replace(/[^0-9]/g, ""))}
          />

          {formError ? <StatusMessage error={new Error(formError)} /> : null}
          {createMutation.error ? (
            <StatusMessage error={createMutation.error} />
          ) : null}

          <AppButton
            label="Save class schedule"
            loading={createMutation.isPending}
            onPress={handleSaveSingle}
          />
        </View>
      ) : (
        <View style={[styles.card, Shadows.card]}>
          <Text style={styles.label}>CSV format</Text>
          <Text style={styles.helper}>
            roomCode,title,date,startTime,endTime,repeatWeeks{"\n"}
            Example: R101,Algorithms 101,2027-01-11,08:00,10:00,14
          </Text>
          <FormField
            label="Paste CSV rows"
            placeholder="R101,Algorithms 101,2027-01-11,08:00,10:00,14"
            value={csvText}
            onChangeText={setCsvText}
            multiline
            numberOfLines={6}
          />
          {importMutation.error ? (
            <StatusMessage error={importMutation.error} />
          ) : null}
          <AppButton
            label="Import timetable"
            loading={importMutation.isPending}
            disabled={!csvText.trim()}
            onPress={() => {
              setSummary(null);
              importMutation.mutate();
            }}
          />
        </View>
      )}
    </Screen>
  );
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: { gap: Spacing.md, paddingBottom: Spacing.xl },
    title: { ...Typography.headline, color: colors.text },
    subtitle: { ...Typography.body, color: colors.textSecondary },
    body: { ...Typography.body, color: colors.text },
    modeRow: { flexDirection: "row", gap: Spacing.sm },
    modePill: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: "center",
    },
    modePillActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySurface,
    },
    modeLabel: { ...Typography.label, color: colors.textSecondary },
    modeLabelActive: { color: colors.primary },
    card: {
      backgroundColor: colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: Spacing.lg,
      gap: Spacing.md,
    },
    label: { ...Typography.label, color: colors.textSecondary },
    helper: { ...Typography.caption, color: colors.textMuted },
    roomChips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.xs },
    chip: {
      paddingHorizontal: Spacing.md,
      paddingVertical: 8,
      borderRadius: Radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    chipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySurface,
    },
    chipText: { ...Typography.label, color: colors.textSecondary },
    chipTextActive: { color: colors.primary },
    successBox: {
      padding: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: colors.successBorder,
      backgroundColor: colors.successSurface,
      gap: Spacing.sm,
    },
    successText: { ...Typography.bodyStrong, color: colors.success },
  });
}
