import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import {
  createAdminRoom,
  deleteAdminRoomPreview,
  listFacilities,
  updateAdminRoom,
  uploadAdminRoomPreview,
} from "@/features/admin/repository";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import { useRoom } from "@/features/rooms/queries";
import { useAuth } from "@/providers/auth-provider";
import type { Room, RoomStatus } from "@/types/domain";

const STATUS_OPTIONS: {
  value: RoomStatus;
  label: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  {
    value: "ACTIVE",
    label: "Active",
    description: "Open for students to search and request",
    icon: "checkmark-circle-outline",
  },
  {
    value: "MAINTENANCE",
    label: "Under renovation",
    description: "Hidden from search; shows renovation notice",
    icon: "construct-outline",
  },
  {
    value: "DISABLED",
    label: "Disabled",
    description: "Temporarily closed to all bookings",
    icon: "ban-outline",
  },
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

type SelectedImage = {
  uri: string;
  name: string;
  mimeType: string;
  file?: File;
};

export default function AdminRoomScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const roomId = Array.isArray(params.id) ? params.id[0] : params.id;
  const isEditing = Boolean(roomId);
  const { accessToken, isAuthenticated, user } = useAuth();
  const authed = isAuthenticated ?? Boolean(accessToken);
  const roomQuery = useRoom(roomId ?? "");

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={styles.denied}>Admin access required.</Text>
      </Screen>
    );
  }

  if (isEditing && roomQuery.isLoading) {
    return (
      <Screen scroll={false} style={styles.center}>
        <LoadingState label="Loading room..." />
      </Screen>
    );
  }

  const loadedRoom = isEditing ? roomQuery.data?.room : undefined;
  if (isEditing && (roomQuery.error || !loadedRoom)) {
    return (
      <Screen>
        <ErrorState
          error={roomQuery.error ?? new Error("Room not found.")}
          onRetry={() => void roomQuery.refetch()}
        />
      </Screen>
    );
  }

  return (
    <AdminRoomForm
      key={loadedRoom?.id ?? "new"}
      roomId={roomId}
      loadedRoom={loadedRoom}
      accessToken={accessToken}
      authed={authed}
    />
  );
}

function AdminRoomForm({
  roomId,
  loadedRoom,
  accessToken,
  authed,
}: {
  roomId?: string;
  loadedRoom?: Room;
  accessToken?: string | null;
  authed: boolean;
}) {
  const [createdRoomId, setCreatedRoomId] = useState<string | undefined>(undefined);
  const effectiveRoomId = roomId ?? createdRoomId;
  const isEditing = Boolean(effectiveRoomId && (loadedRoom || createdRoomId));
  const router = useRouter();
  const queryClient = useQueryClient();

  const facilitiesQuery = useQuery({
    queryKey: ["facilities"],
    enabled: authed,
    queryFn: () => listFacilities(accessToken),
  });

  const [code, setCode] = useState(loadedRoom?.code ?? "");
  const [name, setName] = useState(loadedRoom?.name ?? "");
  const [location, setLocation] = useState(loadedRoom?.location ?? "");
  const [capacity, setCapacity] = useState(
    loadedRoom ? String(loadedRoom.capacity) : "",
  );
  const [description, setDescription] = useState(loadedRoom?.description ?? "");
  const [status, setStatus] = useState<RoomStatus>(loadedRoom?.status ?? "ACTIVE");
  const [statusNote, setStatusNote] = useState(loadedRoom?.statusNote ?? "");
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>(
    loadedRoom?.facilities.map((item) => item.name) ?? [],
  );
  const [customFacility, setCustomFacility] = useState("");
  const [pendingImage, setPendingImage] = useState<SelectedImage | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [affectedWarning, setAffectedWarning] = useState<number>(0);

  const existingImageUri = !removeExistingImage
    ? resolvePreviewImageUrl(loadedRoom?.previewImageUrl)
    : null;
  const previewUri = pendingImage?.uri ?? existingImageUri;

  const knownFacilityNames = Array.from(
    new Set([
      ...(facilitiesQuery.data?.map((item) => item.name) ?? []),
      ...selectedFacilities,
    ]),
  ).sort((a, b) => a.localeCompare(b));

  const pickPreviewImage = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["image/jpeg", "image/png", "image/webp"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      if (asset.size && asset.size > MAX_IMAGE_BYTES) {
        setFormError("Choose a JPG, PNG, or WebP photo up to 5 MB.");
        return;
      }
      const ext = asset.name.split(".").pop()?.toLowerCase();
      const guessedMime =
        ext === "png"
          ? "image/png"
          : ext === "webp"
            ? "image/webp"
            : ext === "jpg" || ext === "jpeg"
              ? "image/jpeg"
              : "";
      const mimeType = asset.mimeType?.split(";")[0].trim().toLowerCase() || guessedMime;
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        setFormError("Choose a JPG, PNG, or WebP photo up to 5 MB.");
        return;
      }
      setPendingImage({
        uri: asset.uri,
        name: asset.name,
        mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
        file: asset.file,
      });
      setRemoveExistingImage(false);
      setFormError(null);
    } catch {
      setFormError("Unable to open image picker. Try again.");
    }
  };

  const addCustomFacility = () => {
    const trimmed = customFacility.trim();
    if (!trimmed) return;
    if (!selectedFacilities.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      if (selectedFacilities.length >= 20) {
        setFormError("A room can have at most 20 facilities.");
        return;
      }
      setSelectedFacilities((prev) => [...prev, trimmed]);
    }
    setCustomFacility("");
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsedCapacity = Number(capacity);
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        location: location.trim(),
        capacity: parsedCapacity,
        description: description.trim() || null,
        status,
        statusNote: status === "ACTIVE" ? null : statusNote.trim() || null,
        facilityNames: selectedFacilities,
      };

      let targetRoomId = effectiveRoomId;
      let affected = 0;

      if (isEditing && targetRoomId) {
        const updated = await updateAdminRoom(accessToken, targetRoomId, payload);
        affected = updated.affectedUpcomingReservations ?? 0;
      } else {
        const created = await createAdminRoom(accessToken, payload);
        targetRoomId = created.id;
        setCreatedRoomId(created.id);
      }

      if (targetRoomId && pendingImage) {
        try {
          await uploadAdminRoomPreview(accessToken, targetRoomId, pendingImage);
        } catch (error) {
          // Room creation already succeeded; refresh lists so the room is visible on retry.
          void Promise.all([
            queryClient.invalidateQueries({ queryKey: ["rooms"] }),
            queryClient.invalidateQueries({ queryKey: ["admin-rooms"] }),
            queryClient.invalidateQueries({ queryKey: ["facilities"] }),
          ]);
          throw error;
        }
      } else if (isEditing && targetRoomId && removeExistingImage && loadedRoom?.previewImageUrl) {
        await deleteAdminRoomPreview(accessToken, targetRoomId);
      }

      return { affected, targetRoomId };
    },
    onSuccess: async ({ affected, targetRoomId }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["rooms"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-rooms"] }),
        ...(targetRoomId
          ? [queryClient.invalidateQueries({ queryKey: ["room", targetRoomId] })]
          : []),
        queryClient.invalidateQueries({ queryKey: ["facilities"] }),
      ]);
      if (affected > 0) {
        setAffectedWarning(affected);
      } else {
        router.back();
      }
    },
  });

  const handleSave = () => {
    setFormError(null);
    if (!code.trim()) {
      setFormError("Enter a room code (for example, R301).");
      return;
    }
    if (name.trim().length < 2) {
      setFormError("Enter a room name.");
      return;
    }
    if (location.trim().length < 2) {
      setFormError("Enter the room location or building.");
      return;
    }
    const parsedCapacity = Number(capacity);
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 10000) {
      setFormError("Enter a valid seat capacity (1 to 10,000).");
      return;
    }
    saveMutation.mutate();
  };

  return (
    <Screen>
      {affectedWarning > 0 ? (
        <View style={styles.warningCard}>
          <Text style={styles.warningTitle}>Room saved with active bookings</Text>
          <Text style={styles.warningBody}>
            This room is now marked {status === "MAINTENANCE" ? "under renovation" : "disabled"}.{" "}
            {affectedWarning} upcoming pending or confirmed{" "}
            {affectedWarning === 1 ? "reservation" : "reservations"} still exist — review them in the Requests tab.
          </Text>
          <AppButton label="Done" onPress={() => router.back()} />
        </View>
      ) : null}

      <View style={[styles.card, Shadows.card]}>
        <Text style={styles.sectionTitle}>Room preview photo</Text>
        <Text style={styles.sectionSubtitle}>
          Shown to students on room cards and room details (JPG, PNG, or WebP up to 5 MB).
        </Text>
        {previewUri ? (
          <View style={styles.previewWrap}>
            <Image
              source={{ uri: previewUri }}
              style={styles.previewImage}
              contentFit="cover"
              transition={200}
            />
          </View>
        ) : (
          <View style={styles.previewPlaceholder}>
            <Ionicons name="image-outline" size={32} color={Colors.textMuted} />
            <Text style={styles.placeholderText}>No preview photo yet</Text>
          </View>
        )}
        <View style={styles.row}>
          <AppButton
            label={previewUri ? "Change photo" : "Upload photo"}
            variant="secondary"
            size="sm"
            onPress={() => void pickPreviewImage()}
            style={styles.flex}
          />
          {previewUri ? (
            <AppButton
              label="Remove photo"
              variant="danger"
              size="sm"
              onPress={() => {
                setPendingImage(null);
                setRemoveExistingImage(true);
              }}
              style={styles.flex}
            />
          ) : null}
        </View>
      </View>

      <View style={[styles.card, Shadows.card]}>
        <Text style={styles.sectionTitle}>Availability status</Text>
        <Text style={styles.sectionSubtitle}>
          Disable or mark a room under renovation to prevent new student bookings.
        </Text>
        <View style={styles.statusList}>
          {STATUS_OPTIONS.map((option) => {
            const active = status === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => setStatus(option.value)}
                style={[
                  styles.statusOption,
                  active && styles.statusOptionSelected,
                ]}
              >
                <Ionicons
                  name={option.icon}
                  size={20}
                  color={
                    option.value === "ACTIVE"
                      ? Colors.success
                      : option.value === "MAINTENANCE"
                        ? Colors.warning
                        : Colors.danger
                  }
                />
                <View style={styles.flex}>
                  <Text style={styles.statusLabel}>{option.label}</Text>
                  <Text style={styles.statusDesc}>{option.description}</Text>
                </View>
                <Ionicons
                  name={active ? "radio-button-on" : "radio-button-off"}
                  size={20}
                  color={active ? Colors.primary : Colors.borderStrong}
                />
              </Pressable>
            );
          })}
        </View>
        {status !== "ACTIVE" ? (
          <FormField
            label="Reason shown to students (optional)"
            value={statusNote}
            onChangeText={setStatusNote}
            maxLength={300}
            placeholder="e.g. Under AC renovation until Dec 20"
          />
        ) : null}
      </View>

      <View style={[styles.card, Shadows.card]}>
        <Text style={styles.sectionTitle}>Room details</Text>
        <View style={styles.row}>
          <View style={styles.flex}>
            <FormField
              label="Room code"
              value={code}
              onChangeText={setCode}
              autoCapitalize="characters"
              placeholder="R301"
              maxLength={32}
            />
          </View>
          <View style={styles.flex}>
            <FormField
              label="Capacity"
              value={capacity}
              onChangeText={setCapacity}
              keyboardType="number-pad"
              placeholder="24"
            />
          </View>
        </View>
        <FormField
          label="Room name"
          value={name}
          onChangeText={setName}
          placeholder="Innovation Studio"
          maxLength={120}
        />
        <FormField
          label="Location"
          value={location}
          onChangeText={setLocation}
          placeholder="Building B, Floor 3"
          maxLength={160}
        />
        <FormField
          label="Description (optional)"
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={1000}
          placeholder="Describe seating layout, acoustics, or special equipment"
        />
      </View>

      <View style={[styles.card, Shadows.card]}>
        <Text style={styles.sectionTitle}>Facilities</Text>
        {knownFacilityNames.length ? (
          <View style={styles.chips}>
            {knownFacilityNames.map((facilityName) => {
              const selected = selectedFacilities.includes(facilityName);
              return (
                <Pressable
                  key={facilityName}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  onPress={() =>
                    setSelectedFacilities((prev) => {
                      if (selected) {
                        return prev.filter((item) => item !== facilityName);
                      }
                      if (prev.length >= 20) {
                        setFormError("A room can have at most 20 facilities.");
                        return prev;
                      }
                      return [...prev, facilityName];
                    })
                  }
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {facilityName}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <View style={styles.addFacilityRow}>
          <View style={styles.flex}>
            <FormField
              label="Add facility"
              value={customFacility}
              onChangeText={setCustomFacility}
              placeholder="e.g. Smart TV"
              onSubmitEditing={addCustomFacility}
            />
          </View>
          <AppButton
            label="Add"
            variant="secondary"
            size="sm"
            onPress={addCustomFacility}
            style={styles.addBtn}
          />
        </View>
      </View>

      {formError ? <StatusMessage error={new Error(formError)} /> : null}
      {saveMutation.error ? <StatusMessage error={saveMutation.error} /> : null}

      <AppButton
        label={isEditing ? "Save room changes" : "Create room"}
        loading={saveMutation.isPending}
        loadingLabel={isEditing ? "Saving..." : "Creating..."}
        onPress={handleSave}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  denied: { ...Typography.body, color: Colors.textSecondary },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  sectionTitle: { ...Typography.title, color: Colors.text },
  sectionSubtitle: { ...Typography.caption, color: Colors.textMuted },
  previewWrap: {
    height: 180,
    borderRadius: Radius.md,
    overflow: "hidden",
    backgroundColor: Colors.surfaceMuted,
  },
  previewImage: { width: "100%", height: "100%" },
  previewPlaceholder: {
    height: 140,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
  },
  placeholderText: { ...Typography.caption, color: Colors.textMuted },
  row: { flexDirection: "row", gap: Spacing.sm },
  flex: { flex: 1 },
  statusList: { gap: Spacing.sm },
  statusOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  statusOptionSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySurface,
  },
  statusLabel: { ...Typography.bodyStrong, color: Colors.text },
  statusDesc: { ...Typography.caption, color: Colors.textMuted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  chipSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySurface,
  },
  chipText: { ...Typography.caption, color: Colors.textSecondary },
  chipTextSelected: { color: Colors.primary, fontWeight: "600" },
  addFacilityRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.sm,
  },
  addBtn: { minHeight: 46 },
  warningCard: {
    backgroundColor: Colors.warningSurface,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  warningTitle: { ...Typography.title, color: Colors.warning },
  warningBody: { ...Typography.body, color: Colors.textSecondary },
});
