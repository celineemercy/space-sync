import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RoomStatusBadge } from "@/components/room-status-badge";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import type { Room } from "@/types/domain";

export const RoomCard = memo(function RoomCard({
  room,
  onPress,
  interval,
}: {
  room: Room;
  onPress: () => void;
  interval?: string;
}) {
  const imageUri = resolvePreviewImageUrl(room.previewImageUrl);
  const status = room.status ?? "ACTIVE";
  const unavailable = status !== "ACTIVE";
  const shownFacilities = room.facilities.slice(0, 4);
  const extraCount = Math.max(0, room.facilities.length - shownFacilities.length);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${room.name}, capacity ${room.capacity}${interval ? `, available ${interval}` : ""}${unavailable ? `, ${status === "MAINTENANCE" ? "under renovation" : "disabled"}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, Shadows.card, pressed && styles.pressed]}
    >
      {imageUri ? (
        <View style={styles.mediaWrap}>
          <Image
            source={{ uri: imageUri }}
            recyclingKey={room.id}
            cachePolicy="memory-disk"
            style={styles.media}
            contentFit="cover"
            transition={200}
            accessibilityLabel={`Preview photo of ${room.name}`}
          />
          <View style={styles.mediaOverlayTop}>
            <View style={styles.codePill}>
              <Text style={styles.codePillText}>{room.code}</Text>
            </View>
            <RoomStatusBadge
              status={status}
              label={interval && !unavailable ? `Open · ${interval}` : undefined}
            />
          </View>
        </View>
      ) : (
        <View style={styles.topBar}>
          <View style={styles.codeBadge}>
            <Text style={styles.code}>{room.code}</Text>
          </View>
          <RoomStatusBadge
            status={status}
            label={interval && !unavailable ? `Open · ${interval}` : undefined}
          />
        </View>
      )}

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text numberOfLines={2} style={styles.title}>
            {room.name}
          </Text>
          <View style={styles.capacityBadge}>
            <Ionicons name="people-outline" size={14} color={Colors.primary} />
            <Text style={styles.capacity}>{room.capacity}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Ionicons name="location-outline" size={15} color={Colors.textMuted} />
          <Text numberOfLines={1} style={styles.location}>
            {room.location}
          </Text>
        </View>

        {unavailable && room.statusNote ? (
          <View
            style={[
              styles.statusBanner,
              status === "DISABLED" && styles.statusBannerDisabled,
            ]}
          >
            <Ionicons
              name={status === "MAINTENANCE" ? "construct-outline" : "ban-outline"}
              size={14}
              color={status === "DISABLED" ? Colors.danger : Colors.warning}
            />
            <Text
              numberOfLines={2}
              style={[
                styles.statusNoteText,
                status === "DISABLED" && styles.statusNoteDisabled,
              ]}
            >
              {room.statusNote}
            </Text>
          </View>
        ) : null}

        {shownFacilities.length ? (
          <View style={styles.facilities}>
            {shownFacilities.map((facility) => (
              <Text key={facility.id} style={styles.chip}>
                {facility.name}
              </Text>
            ))}
            {extraCount > 0 ? (
              <Text style={styles.chip}>+{extraCount} more</Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.995 }] },
  mediaWrap: {
    height: 156,
    backgroundColor: Colors.surfaceMuted,
    position: "relative",
  },
  media: { width: "100%", height: "100%" },
  mediaOverlayTop: {
    position: "absolute",
    top: Spacing.md,
    left: Spacing.md,
    right: Spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  codePill: {
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  codePillText: { ...Typography.overline, color: "#FFFFFF" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.sm,
  },
  codeBadge: {
    backgroundColor: Colors.primarySurface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  code: { ...Typography.overline, color: Colors.primary },
  body: {
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  title: { flex: 1, color: Colors.text, ...Typography.title },
  capacityBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.primarySurface,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  capacity: { ...Typography.caption, color: Colors.primary },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  location: { flex: 1, ...Typography.body, color: Colors.textMuted },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.warningSurface,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  statusBannerDisabled: { backgroundColor: Colors.dangerSurface },
  statusNoteText: { flex: 1, ...Typography.caption, color: Colors.warning },
  statusNoteDisabled: { color: Colors.danger },
  facilities: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  chip: {
    color: Colors.textSecondary,
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    overflow: "hidden",
    ...Typography.caption,
  },
});
