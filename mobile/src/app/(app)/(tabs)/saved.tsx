import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import {
  SAVED_ROOM_NOTE_MAX_LENGTH,
  type SavedRoom,
} from "@/features/saved-rooms/model";
import {
  useDeleteSavedRoom,
  useSavedRooms,
  useUpdateSavedRoom,
} from "@/features/saved-rooms/queries";
import { logRuntime } from "@/lib/runtime-log";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export default function SavedRoomsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();
  const savedRooms = useSavedRooms();
  const updateSavedRoom = useUpdateSavedRoom();
  const deleteSavedRoom = useDeleteSavedRoom();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [roomToDelete, setRoomToDelete] = useState<SavedRoom | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"recent" | "code" | "capacity">("recent");

  const filteredRooms = (savedRooms.data ?? [])
    .filter((room) =>
      [room.code, room.name, room.location, room.note].some((value) =>
        value.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    )
    .sort((a, b) =>
      sort === "code"
        ? a.code.localeCompare(b.code)
        : sort === "capacity"
          ? b.capacity - a.capacity
          : b.updatedAt.localeCompare(a.updatedAt),
    );

  const startEditing = (savedRoom: SavedRoom) => {
    updateSavedRoom.reset();
    setEditingId(savedRoom.id);
    setDraftNote(savedRoom.note);
  };

  const saveNote = async () => {
    if (!editingId) return;
    try {
      await updateSavedRoom.mutateAsync({ id: editingId, note: draftNote });
      setEditingId(null);
      setDraftNote("");
      showToast("Personal note saved.");
    } catch {
      logRuntime("warn", "saved_room_update_failed");
    }
  };

  const confirmDelete = async () => {
    if (!roomToDelete) return;
    try {
      await deleteSavedRoom.mutateAsync(roomToDelete.id);
      if (editingId === roomToDelete.id) setEditingId(null);
      setRoomToDelete(null);
      showToast("Removed from saved rooms.");
    } catch {
      logRuntime("warn", "saved_room_delete_failed");
    }
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <AppHeader
        title={t("savedTitle")}
        description={t("savedDescription")}
      />
      <Screen
        bottomInset={false}
        contentContainerStyle={styles.content}
        refreshing={savedRooms.isFetching && !savedRooms.isLoading}
        onRefresh={() => void savedRooms.refetch()}
      >
        <View
          style={[
            styles.searchWrap,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderStrong,
            },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            accessibilityLabel="Search saved rooms"
            placeholder="Search saved rooms"
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
            style={[styles.search, { color: colors.text }]}
          />
        </View>

        <View style={styles.sortRow}>
          <View style={styles.sortHeader}>
            <View style={styles.sortTitleWrap}>
              <Ionicons
                name="swap-vertical-outline"
                size={14}
                color={colors.textMuted}
              />
              <Text style={[styles.sortLabel, { color: colors.textMuted }]}>
                {t("sortBy")}
              </Text>
            </View>
            <Text style={[styles.countText, { color: colors.textMuted }]}>
              {filteredRooms.length} saved{" "}
              {filteredRooms.length === 1 ? "room" : "rooms"}
            </Text>
          </View>
          <View style={styles.sortChips}>
            {(
              [
                {
                  id: "recent",
                  label: t("sortNewest"),
                  icon: "time-outline",
                },
                {
                  id: "code",
                  label: t("sortCode"),
                  icon: "text-outline",
                },
                {
                  id: "capacity",
                  label: t("sortLargest"),
                  icon: "people-outline",
                },
              ] as const
            ).map((option) => {
              const active = sort === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Sort by ${option.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setSort(option.id)}
                  style={[
                    styles.sortChip,
                    {
                      backgroundColor: active
                        ? colors.primarySurface
                        : colors.surfaceMuted,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={option.icon}
                    size={14}
                    color={active ? colors.primary : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.sortChipText,
                      { color: active ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {filteredRooms.length === 1 ? (
            <Text style={[styles.sortHint, { color: colors.textMuted }]}>
              {t("sortHintOne")}
            </Text>
          ) : null}
        </View>

        {deleteSavedRoom.error ? (
          <StatusMessage error={deleteSavedRoom.error} />
        ) : null}

        {savedRooms.isLoading ? (
          <LoadingState label="Loading saved rooms..." />
        ) : savedRooms.error ? (
          <ErrorState
            error={savedRooms.error}
            retrying={savedRooms.isFetching}
            onRetry={() => void savedRooms.refetch()}
          />
        ) : filteredRooms.length ? (
          filteredRooms.map((savedRoom) => (
            <View
              key={savedRoom.id}
              style={[
                styles.card,
                Shadows.card,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.cardHeader}>
                <View style={styles.flex}>
                  <Text style={[styles.code, { color: colors.primary }]}>
                    {savedRoom.code}
                  </Text>
                  <Text style={[styles.title, { color: colors.text }]}>
                    {savedRoom.name}
                  </Text>
                </View>
                <View
                  style={[
                    styles.capacityPill,
                    { backgroundColor: colors.primarySurface },
                  ]}
                >
                  <Text style={[styles.capacity, { color: colors.primary }]}>
                    {savedRoom.capacity} seats
                  </Text>
                </View>
              </View>
              <Text style={[styles.location, { color: colors.textMuted }]}>
                {savedRoom.location}
              </Text>

              {editingId === savedRoom.id ? (
                <View style={styles.editor}>
                  <FormField
                    label={`Note for ${savedRoom.name}`}
                    maxLength={SAVED_ROOM_NOTE_MAX_LENGTH}
                    multiline
                    onChangeText={setDraftNote}
                    placeholder="For example, best for group work"
                    value={draftNote}
                  />
                  <Text style={styles.counter}>
                    {draftNote.length}/{SAVED_ROOM_NOTE_MAX_LENGTH}
                  </Text>
                  {updateSavedRoom.error ? (
                    <StatusMessage error={updateSavedRoom.error} />
                  ) : null}
                  <View style={styles.actions}>
                    <AppButton
                      disabled={updateSavedRoom.isPending}
                      label="Cancel edit"
                      size="sm"
                      onPress={() => setEditingId(null)}
                      style={styles.action}
                      variant="secondary"
                    />
                    <AppButton
                      label="Save changes"
                      size="sm"
                      loading={updateSavedRoom.isPending}
                      onPress={saveNote}
                      style={styles.action}
                    />
                  </View>
                </View>
              ) : (
                <>
                  <View
                    style={[
                      styles.noteBox,
                      { backgroundColor: colors.surfaceMuted },
                    ]}
                  >
                    <Text
                      style={[styles.noteLabel, { color: colors.textMuted }]}
                    >
                      Personal note
                    </Text>
                    <Text style={[styles.note, { color: colors.text }]}>
                      {savedRoom.note || "No note yet."}
                    </Text>
                  </View>
                  <View style={styles.actions}>
                    <AppButton
                      label="Open"
                      accessibilityLabel={`View ${savedRoom.name}`}
                      size="sm"
                      onPress={() =>
                        router.push({
                          pathname: "/(app)/room/[id]",
                          params: { id: savedRoom.roomId },
                        })
                      }
                      style={styles.action}
                    />
                    <AppButton
                      label={savedRoom.note ? "Edit note" : "Add note"}
                      size="sm"
                      onPress={() => startEditing(savedRoom)}
                      style={styles.action}
                      variant="secondary"
                    />
                    <AppButton
                      label="Remove"
                      accessibilityLabel={`Remove ${savedRoom.name}`}
                      size="sm"
                      onPress={() => {
                        deleteSavedRoom.reset();
                        setRoomToDelete(savedRoom);
                      }}
                      style={styles.action}
                      variant="danger"
                    />
                  </View>
                </>
              )}
            </View>
          ))
        ) : (
          <View
            style={[
              styles.empty,
              Shadows.subtle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {savedRooms.data?.length
                ? "No matching saved rooms"
                : "No saved rooms yet"}
            </Text>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              {t("savedEmptyHint")}
            </Text>
          </View>
        )}
      </Screen>

      <ConfirmationDialog
        visible={Boolean(roomToDelete)}
        title="Remove this saved room?"
        description={
          roomToDelete
            ? `${roomToDelete.name} and its personal note will be deleted from this device.`
            : ""
        }
        confirmLabel="Remove saved room"
        cancelLabel="Keep room"
        tone="danger"
        loading={deleteSavedRoom.isPending}
        error={deleteSavedRoom.error}
        onClose={() => setRoomToDelete(null)}
        onConfirm={confirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingTop: Spacing.md },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 46,
  },
  search: { flex: 1, ...Typography.body },
  sortRow: { gap: Spacing.xs },
  sortHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sortTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  sortLabel: { ...Typography.caption },
  sortChips: {
    flexDirection: "row",
    gap: Spacing.sm,
  },
  sortChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    minHeight: 36,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  sortChipText: { ...Typography.caption },
  sortHint: { ...Typography.caption, fontSize: 11 },
  countText: { ...Typography.caption },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
    padding: Spacing.lg,
  },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md },
  flex: { flex: 1 },
  code: { ...Typography.overline },
  title: { ...Typography.title },
  capacityPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  capacity: { ...Typography.caption },
  location: { ...Typography.body },
  noteBox: {
    borderRadius: Radius.md,
    gap: 2,
    padding: Spacing.md,
  },
  noteLabel: { ...Typography.caption },
  note: { ...Typography.body },
  editor: { gap: Spacing.sm },
  counter: { ...Typography.caption, textAlign: "right" },
  actions: { flexDirection: "row", gap: Spacing.sm, marginTop: 2 },
  action: { flex: 1 },
  empty: {
    alignItems: "center",
    borderWidth: 1,
    borderRadius: Radius.lg,
    gap: Spacing.sm,
    padding: Spacing.xl,
  },
  emptyTitle: { ...Typography.title },
  emptyText: {
    ...Typography.body,
    textAlign: "center",
  },
});
