import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { RoomStatusBadge } from "@/components/room-status-badge";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import { useTheme } from "@/providers/theme-provider";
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
  const { colors } = useTheme();
  const imageUri = resolvePreviewImageUrl(room.previewImageUrl);
  const status = room.status ?? "ACTIVE";
  const unavailable = status !== "ACTIVE";
  const photoCount =
    room.imageCount ?? room.images?.length ?? (imageUri ? 1 : 0);
  const shownFacilities = room.facilities.slice(0, 4);
  const extraCount = Math.max(0, room.facilities.length - shownFacilities.length);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${room.name}, capacity ${room.capacity}${interval ? `, available ${interval}` : ""}${unavailable ? `, ${status === "MAINTENANCE" ? "under renovation" : "disabled"}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        Shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
        pressed && styles.pressed,
      ]}
    >
      {imageUri ? (
        <View
          style={[styles.mediaWrap, { backgroundColor: colors.surfaceMuted }]}
        >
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
          {photoCount > 1 ? (
            <View
              style={styles.photoCountBadge}
              accessibilityLabel={`${photoCount} photos`}
            >
              <Ionicons name="images-outline" size={12} color="#FFFFFF" />
              <Text style={styles.photoCountText}>{photoCount}</Text>
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.topBar}>
          <View
            style={[
              styles.codeBadge,
              { backgroundColor: colors.primarySurface },
            ]}
          >
            <Text style={[styles.code, { color: colors.primary }]}>
              {room.code}
            </Text>
          </View>
          <RoomStatusBadge
            status={status}
            label={interval && !unavailable ? `Open · ${interval}` : undefined}
          />
        </View>
      )}

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text
            numberOfLines={2}
            style={[styles.title, { color: colors.text }]}
          >
            {room.name}
          </Text>
          <View
            style={[
              styles.capacityBadge,
              { backgroundColor: colors.primarySurface },
            ]}
          >
            <Ionicons name="people-outline" size={14} color={colors.primary} />
            <Text style={[styles.capacity, { color: colors.primary }]}>
              {room.capacity}
            </Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <Ionicons name="location-outline" size={15} color={colors.textMuted} />
          <Text
            numberOfLines={1}
            style={[styles.location, { color: colors.textMuted }]}
          >
            {room.location}
          </Text>
        </View>

        {unavailable && room.statusNote ? (
          <View
            style={[
              styles.statusBanner,
              {
                backgroundColor:
                  status === "DISABLED"
                    ? colors.dangerSurface
                    : colors.warningSurface,
              },
            ]}
          >
            <Ionicons
              name={
                status === "MAINTENANCE" ? "construct-outline" : "ban-outline"
              }
              size={14}
              color={status === "DISABLED" ? colors.danger : colors.warning}
            />
            <Text
              numberOfLines={2}
              style={[
                styles.statusNoteText,
                {
                  color:
                    status === "DISABLED" ? colors.danger : colors.warning,
                },
              ]}
            >
              {room.statusNote}
            </Text>
          </View>
        ) : null}

        {shownFacilities.length ? (
          <View style={styles.facilities}>
            {shownFacilities.map((facility) => (
              <Text
                key={facility.id}
                style={[
                  styles.chip,
                  {
                    color: colors.textSecondary,
                    backgroundColor: colors.surfaceMuted,
                  },
                ]}
              >
                {facility.name}
              </Text>
            ))}
            {extraCount > 0 ? (
              <Text
                style={[
                  styles.chip,
                  {
                    color: colors.textSecondary,
                    backgroundColor: colors.surfaceMuted,
                  },
                ]}
              >
                +{extraCount} more
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: "hidden",
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.995 }] },
  mediaWrap: {
    height: 156,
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
  photoCountBadge: {
    position: "absolute",
    right: Spacing.md,
    bottom: Spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(15, 23, 42, 0.78)",
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  photoCountText: { ...Typography.caption, color: "#FFFFFF" },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    gap: Spacing.sm,
  },
  codeBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  code: { ...Typography.overline },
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
  title: { flex: 1, ...Typography.title },
  capacityBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
  },
  capacity: { ...Typography.caption },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  location: { flex: 1, ...Typography.body },
  statusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
  },
  statusNoteText: { flex: 1, ...Typography.caption },
  facilities: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  chip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
    overflow: "hidden",
    ...Typography.caption,
  },
});
