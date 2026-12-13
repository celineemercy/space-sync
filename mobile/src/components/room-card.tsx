import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
import type { Room } from "@/types/domain";

export function RoomCard({
  room,
  onPress,
  interval,
}: {
  room: Room;
  onPress: () => void;
  interval?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${room.name}, capacity ${room.capacity}${interval ? `, available ${interval}` : ""}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.titleRow}>
        <View style={styles.flex}>
          <Text style={styles.code}>{room.code}</Text>
          <Text style={styles.title}>{room.name}</Text>
        </View>
        <View style={styles.capacityBadge}><Ionicons name="people-outline" size={15} color={Colors.primary} /><Text style={styles.capacity}>{room.capacity}</Text></View>
      </View>
      <View style={styles.metaRow}><Ionicons name="location-outline" size={16} color={Colors.textMuted} /><Text style={styles.location}>{room.location}</Text></View>
      {interval ? <View style={styles.availability}><View style={styles.dot} /><Text style={styles.interval}>Available · {interval}</Text></View> : null}
      <View style={styles.facilities}>
        {room.facilities.map((facility) => (
          <Text key={facility.id} style={styles.chip}>
            {facility.name}
          </Text>
        ))}
      </View>
      <View style={styles.openRow}><Text style={styles.openText}>View room</Text><Ionicons name="arrow-forward" size={16} color={Colors.primary} /></View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  pressed: { opacity: 0.78 },
  titleRow: { flexDirection: "row", gap: Spacing.md, alignItems: "flex-start" },
  flex: { flex: 1 },
  code: {
    color: Colors.primary,
    ...Typography.overline,
    letterSpacing: 0.8,
  },
  title: {
    color: Colors.text,
    ...Typography.title,
    marginTop: 2,
  },
  capacityBadge: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: Colors.successSurface, borderRadius: Radius.pill, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs },
  capacity: { ...Typography.label, color: Colors.primary },
  metaRow: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  location: { ...Typography.body, color: Colors.textMuted },
  availability: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.primary },
  interval: { ...Typography.label, color: Colors.primary },
  facilities: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    color: Colors.text,
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.pill,
    ...Typography.caption,
  },
  openRow: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: Spacing.xs, borderTopWidth: 1, borderTopColor: Colors.border, paddingTop: Spacing.md },
  openText: { ...Typography.label, color: Colors.primary },
});
