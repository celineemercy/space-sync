import { useLocalSearchParams } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { apiRequest, ApiClientError } from "@/lib/api";
import { toCampusLabel } from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useRoomSchedule } from "@/features/rooms/schedule-queries";

type Interval = { id: string; startsAt: string; endsAt: string };
type Block = Interval & { reason: string };
type Conflicts = Record<string, Interval[]>;
const empty = { startsAt: "", endsAt: "", reason: "" };

export default function AdminRoomBlocksScreen() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const client = useQueryClient();
  const path = `/rooms/${encodeURIComponent(roomId)}/blocks`;
  const schedule = useRoomSchedule(roomId);
  const zone = schedule.data?.[0]?.schedule.timeZone;
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Conflicts | null>(null);
  const query = useQuery({
    queryKey: ["room-blocks", user?.id, roomId],
    queryFn: () => apiRequest<Block[]>(path, {}, accessToken),
    enabled: user?.role === "ADMIN" && Boolean(roomId),
  });
  const preview = useMutation({
    mutationFn: () => apiRequest<Conflicts>(
      `${path}/preview${editing ? `?ignore=${encodeURIComponent(editing)}` : ""}`,
      { method: "POST", body: JSON.stringify({ startsAt: form.startsAt, endsAt: form.endsAt }) }, accessToken,
    ),
    onSuccess: setConflicts,
  });
  const refresh = () => Promise.all(["room-blocks", "room-schedule", "availability", "waitlist"].map((key) =>
    client.invalidateQueries({ queryKey: [key] })));
  const save = useMutation({
    mutationFn: () => apiRequest(editing ? `${path}/${encodeURIComponent(editing)}` : path,
      { method: editing ? "PATCH" : "POST", body: JSON.stringify(form) }, accessToken),
    onSuccess: async () => { setForm(empty); setEditing(null); setConflicts(null); await refresh(); },
    onError: (error) => {
      if (error instanceof ApiClientError && error.code === "ROOM_BLOCK_CONFLICT" && error.details) {
        setConflicts(error.details as Conflicts);
      }
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiRequest(`${path}/${encodeURIComponent(id)}`, { method: "DELETE" }, accessToken),
    onSuccess: (_, id) => {
      if (id === editing) { setForm(empty); setEditing(null); setConflicts(null); }
      return refresh();
    },
  });
  if (user?.role !== "ADMIN" || !roomId) return null;
  const change = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setConflicts(null);
  };
  const rows = Object.entries(conflicts ?? {}).flatMap(([kind, items]) =>
    items.map((item) => ({ ...item, kind })));

  return (
    <Screen>
      {query.isLoading ? <LoadingState label="Loading room blocks..." /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : null}
      {query.data?.map((block) => (
        <View key={block.id} style={{ gap: 8, paddingVertical: 12 }}>
          <Text style={{ color: colors.text }}>{block.reason}</Text>
          <Text style={{ color: colors.text }}>{toCampusLabel(block.startsAt, zone)} – {toCampusLabel(block.endsAt, zone)}</Text>
          <AppButton label="Edit block" variant="secondary" onPress={() => {
            setEditing(block.id); setConflicts(null);
            setForm({ startsAt: block.startsAt, endsAt: block.endsAt, reason: block.reason });
          }} />
          <AppButton label="Remove block" variant="secondary" loading={remove.isPending && remove.variables === block.id}
            onPress={() => remove.mutate(block.id)} />
        </View>
      ))}
      <Text style={{ color: colors.text }}>Use ISO date and time with a time zone, for example 2030-01-01T09:00:00+07:00.</Text>
      <FormField label="Block starts at" value={form.startsAt} onChangeText={(value) => change("startsAt", value)} autoCapitalize="none" />
      <FormField label="Block ends at" value={form.endsAt} onChangeText={(value) => change("endsAt", value)} autoCapitalize="none" />
      <FormField label="Reason" value={form.reason} onChangeText={(value) => change("reason", value)} maxLength={300} />
      <AppButton label="Preview conflicts" variant="secondary" loading={preview.isPending} onPress={() => preview.mutate()} />
      {conflicts && !rows.length ? <Text style={{ color: colors.text }}>No conflicts.</Text> : null}
      {rows.map((item) => <Text key={`${item.kind}:${item.id}`} style={{ color: colors.text }}>
        {item.kind} · {toCampusLabel(item.startsAt, zone)} – {toCampusLabel(item.endsAt, zone)}
      </Text>)}
      <AppButton label={editing ? "Save block" : "Create block"} loading={save.isPending}
        disabled={rows.length > 0} onPress={() => save.mutate()} />
      {editing ? <AppButton label="Stop editing" variant="secondary" onPress={() => {
        setEditing(null); setForm(empty); setConflicts(null);
      }} /> : null}
      {preview.error || save.error || remove.error ? <StatusMessage error={save.error ?? preview.error ?? remove.error} /> : null}
    </Screen>
  );
}
