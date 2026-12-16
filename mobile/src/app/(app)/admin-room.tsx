import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import {
  createAdminRoom,
  deleteAdminRoomImage,
  listFacilities,
  reorderAdminRoomImages,
  updateAdminRoom,
  updateAdminRoomImage,
  uploadAdminRoomImage,
} from "@/features/admin/repository";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import { useRoom } from "@/features/rooms/queries";
import { useAuth } from "@/providers/auth-provider";
import type { Room, RoomImage, RoomStatus } from "@/types/domain";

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

const MAX_IMAGES_PER_ROOM = 8;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

type SelectedImage = {
  uri: string;
  name: string;
  mimeType: string;
  file?: File;
};

type QueuedPhoto = SelectedImage & {
  localId: string;
  caption: string;
  isCover: boolean;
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
  const [createdRoomId, setCreatedRoomId] = useState<string | undefined>(
    undefined,
  );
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
  const [status, setStatus] = useState<RoomStatus>(
    loadedRoom?.status ?? "ACTIVE",
  );
  const [statusNote, setStatusNote] = useState(loadedRoom?.statusNote ?? "");
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>(
    loadedRoom?.facilities.map((item) => item.name) ?? [],
  );
  const [customFacility, setCustomFacility] = useState("");

  const [galleryImages, setGalleryImages] = useState<RoomImage[]>(
    loadedRoom?.images ?? [],
  );
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [newPhotoCaption, setNewPhotoCaption] = useState("");
  const [captionDrafts, setCaptionDrafts] = useState<Record<string, string>>(
    {},
  );
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [imageToDelete, setImageToDelete] = useState<RoomImage | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [affectedWarning, setAffectedWarning] = useState<number>(0);

  const legacyPreviewUri =
    galleryImages.length === 0
      ? resolvePreviewImageUrl(loadedRoom?.previewImageUrl)
      : null;

  const knownFacilityNames = Array.from(
    new Set([
      ...(facilitiesQuery.data?.map((item) => item.name) ?? []),
      ...selectedFacilities,
    ]),
  ).sort((a, b) => a.localeCompare(b));

  const invalidateRoomQueries = async (targetRoomId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["rooms"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-rooms"] }),
      ...(targetRoomId
        ? [queryClient.invalidateQueries({ queryKey: ["room", targetRoomId] })]
        : []),
    ]);
  };

  const syncUpdatedRoomImages = async (updated: Room) => {
    setGalleryImages(updated.images ?? []);
    setGalleryError(null);
    await invalidateRoomQueries(updated.id);
  };

  const uploadImageMutation = useMutation({
    mutationFn: ({
      targetRoomId,
      image,
      caption,
    }: {
      targetRoomId: string;
      image: SelectedImage;
      caption?: string;
    }) =>
      uploadAdminRoomImage(accessToken, targetRoomId, image, {
        caption,
        isCover: galleryImages.length === 0,
      }),
    onSuccess: async (updated) => {
      setNewPhotoCaption("");
      await syncUpdatedRoomImages(updated);
    },
  });

  const updateImageMutation = useMutation({
    mutationFn: ({
      targetRoomId,
      imageId,
      input,
    }: {
      targetRoomId: string;
      imageId: string;
      input: { caption?: string | null; isCover?: boolean };
    }) => updateAdminRoomImage(accessToken, targetRoomId, imageId, input),
    onSuccess: async (updated, variables) => {
      if (variables.input.caption !== undefined) {
        setCaptionDrafts((prev) => {
          const next = { ...prev };
          delete next[variables.imageId];
          return next;
        });
      }
      await syncUpdatedRoomImages(updated);
    },
  });

  const reorderImagesMutation = useMutation({
    mutationFn: ({
      targetRoomId,
      imageIds,
    }: {
      targetRoomId: string;
      imageIds: string[];
    }) => reorderAdminRoomImages(accessToken, targetRoomId, imageIds),
    onSuccess: async (updated) => {
      await syncUpdatedRoomImages(updated);
    },
  });

  const deleteImageMutation = useMutation({
    mutationFn: ({
      targetRoomId,
      imageId,
    }: {
      targetRoomId: string;
      imageId: string;
    }) => deleteAdminRoomImage(accessToken, targetRoomId, imageId),
    onSuccess: async (updated) => {
      setImageToDelete(null);
      await syncUpdatedRoomImages(updated);
    },
  });

  const isGalleryBusy =
    uploadImageMutation.isPending ||
    updateImageMutation.isPending ||
    reorderImagesMutation.isPending ||
    deleteImageMutation.isPending;

  const totalPhotoCount = isEditing
    ? galleryImages.length + queuedPhotos.length
    : queuedPhotos.length;

  const pickGalleryImage = async () => {
    setGalleryError(null);
    if (totalPhotoCount >= MAX_IMAGES_PER_ROOM) {
      setGalleryError(
        `A room can have at most ${MAX_IMAGES_PER_ROOM} photos.`,
      );
      return;
    }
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
        setGalleryError("Choose a JPG, PNG, or WebP photo up to 5 MB.");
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
      const mimeType =
        asset.mimeType?.split(";")[0].trim().toLowerCase() || guessedMime;
      if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
        setGalleryError("Choose a JPG, PNG, or WebP photo up to 5 MB.");
        return;
      }
      const selected: SelectedImage = {
        uri: asset.uri,
        name: asset.name,
        mimeType: mimeType === "image/jpg" ? "image/jpeg" : mimeType,
        file: asset.file,
      };
      const caption = newPhotoCaption.trim();

      if (isEditing && effectiveRoomId) {
        uploadImageMutation.reset();
        uploadImageMutation.mutate({
          targetRoomId: effectiveRoomId,
          image: selected,
          caption: caption || undefined,
        });
      } else {
        setQueuedPhotos((prev) => [
          ...prev,
          {
            ...selected,
            localId: `${Date.now()}-${prev.length}`,
            caption,
            isCover: prev.length === 0,
          },
        ]);
        setNewPhotoCaption("");
      }
    } catch {
      setGalleryError("Unable to open image picker. Try again.");
    }
  };

  const moveGalleryImage = (index: number, direction: -1 | 1) => {
    if (!effectiveRoomId) return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= galleryImages.length) return;
    const nextIds = galleryImages.map((item) => item.id);
    const [moved] = nextIds.splice(index, 1);
    nextIds.splice(nextIndex, 0, moved);
    reorderImagesMutation.reset();
    reorderImagesMutation.mutate({
      targetRoomId: effectiveRoomId,
      imageIds: nextIds,
    });
  };

  const moveQueuedPhoto = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= queuedPhotos.length) return;
    setQueuedPhotos((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const removeQueuedPhoto = (localId: string) => {
    setQueuedPhotos((prev) => {
      const remaining = prev.filter((item) => item.localId !== localId);
      if (remaining.length > 0 && !remaining.some((item) => item.isCover)) {
        remaining[0] = { ...remaining[0], isCover: true };
      }
      return remaining;
    });
  };

  const addCustomFacility = () => {
    const trimmed = customFacility.trim();
    if (!trimmed) return;
    if (
      !selectedFacilities.some(
        (item) => item.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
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

      if (targetRoomId && queuedPhotos.length > 0) {
        const remaining = [...queuedPhotos];
        for (const photo of queuedPhotos) {
          try {
            const updatedRoom = await uploadAdminRoomImage(
              accessToken,
              targetRoomId,
              photo,
              {
                caption: photo.caption.trim() || undefined,
                isCover: photo.isCover,
              },
            );
            remaining.shift();
            setGalleryImages(updatedRoom.images ?? []);
            setQueuedPhotos([...remaining]);
          } catch (error) {
            void Promise.all([
              invalidateRoomQueries(targetRoomId),
              queryClient.invalidateQueries({ queryKey: ["facilities"] }),
            ]);
            throw error;
          }
        }
      }

      return { affected, targetRoomId };
    },
    onSuccess: async ({ affected, targetRoomId }) => {
      await Promise.all([
        invalidateRoomQueries(targetRoomId),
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
    if (
      !Number.isInteger(parsedCapacity) ||
      parsedCapacity < 1 ||
      parsedCapacity > 10000
    ) {
      setFormError("Enter a valid seat capacity (1 to 10,000).");
      return;
    }
    saveMutation.mutate();
  };

  return (
    <View style={styles.page}>
      <Screen>
        {affectedWarning > 0 ? (
          <View style={styles.warningCard}>
            <Text style={styles.warningTitle}>
              Room saved with active bookings
            </Text>
            <Text style={styles.warningBody}>
              This room is now marked{" "}
              {status === "MAINTENANCE" ? "under renovation" : "disabled"}.{" "}
              {affectedWarning} upcoming pending or confirmed{" "}
              {affectedWarning === 1 ? "reservation" : "reservations"} still
              exist — review them in the Requests tab.
            </Text>
            <AppButton label="Done" onPress={() => router.back()} />
          </View>
        ) : null}

        <View style={[styles.card, Shadows.card]}>
          <View style={styles.galleryHeader}>
            <Text style={styles.sectionTitle}>Room photo gallery</Text>
            <View style={styles.countPill}>
              <Text style={styles.countPillText}>
                {totalPhotoCount} / {MAX_IMAGES_PER_ROOM}
              </Text>
            </View>
          </View>
          <Text style={styles.sectionSubtitle}>
            Upload up to {MAX_IMAGES_PER_ROOM} photos (JPG, PNG, or WebP, max 5
            MB each). The Cover photo appears on room cards.
          </Text>

          {legacyPreviewUri ? (
            <View style={styles.legacyBox}>
              <Image
                source={{ uri: legacyPreviewUri }}
                style={styles.galleryThumb}
                contentFit="cover"
                transition={200}
              />
              <Text style={styles.sectionSubtitle}>
                Legacy cover photo — add photos below to manage captions and
                order.
              </Text>
            </View>
          ) : null}

          {galleryImages.length === 0 &&
          queuedPhotos.length === 0 &&
          !legacyPreviewUri ? (
            <View style={styles.previewPlaceholder}>
              <Ionicons
                name="images-outline"
                size={32}
                color={Colors.textMuted}
              />
              <Text style={styles.placeholderText}>No room photos yet</Text>
            </View>
          ) : null}

          {galleryImages.map((image, index) => {
            const uri = resolvePreviewImageUrl(image.url);
            const draftCaption =
              captionDrafts[image.id] ?? image.caption ?? "";
            const captionDirty =
              draftCaption.trim() !== (image.caption ?? "");

            return (
              <View key={image.id} style={styles.photoCard}>
                <View style={styles.photoTopRow}>
                  {uri ? (
                    <Image
                      source={{ uri }}
                      style={styles.galleryThumb}
                      contentFit="cover"
                      transition={200}
                      accessibilityLabel={`Room photo ${index + 1}`}
                    />
                  ) : (
                    <View style={styles.thumbPlaceholder}>
                      <Ionicons
                        name="image-outline"
                        size={24}
                        color={Colors.textMuted}
                      />
                    </View>
                  )}
                  <View style={styles.photoBadges}>
                    <Text style={styles.photoIndex}>Photo #{index + 1}</Text>
                    {image.isCover ? (
                      <View style={styles.coverPill}>
                        <Text style={styles.coverPillText}>Cover</Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <FormField
                  label={`Photo ${index + 1} caption`}
                  value={draftCaption}
                  onChangeText={(value) =>
                    setCaptionDrafts((prev) => ({
                      ...prev,
                      [image.id]: value,
                    }))
                  }
                  maxLength={120}
                  placeholder="Optional caption (e.g. Front projector view)"
                />

                {captionDirty && effectiveRoomId ? (
                  <AppButton
                    label="Save caption"
                    accessibilityLabel={`Save caption for photo ${index + 1}`}
                    size="sm"
                    variant="secondary"
                    disabled={isGalleryBusy}
                    loading={
                      updateImageMutation.isPending &&
                      updateImageMutation.variables?.imageId === image.id &&
                      updateImageMutation.variables.input.caption !== undefined
                    }
                    onPress={() => {
                      updateImageMutation.reset();
                      updateImageMutation.mutate({
                        targetRoomId: effectiveRoomId,
                        imageId: image.id,
                        input: { caption: draftCaption.trim() || null },
                      });
                    }}
                  />
                ) : null}

                <View style={styles.photoActions}>
                  {!image.isCover && effectiveRoomId ? (
                    <AppButton
                      label="Set cover"
                      accessibilityLabel={`Set photo ${index + 1} as cover`}
                      variant="secondary"
                      size="sm"
                      disabled={isGalleryBusy}
                      onPress={() => {
                        updateImageMutation.reset();
                        updateImageMutation.mutate({
                          targetRoomId: effectiveRoomId,
                          imageId: image.id,
                          input: { isCover: true },
                        });
                      }}
                      style={styles.actionItem}
                    />
                  ) : null}
                  <AppButton
                    label="Move up"
                    accessibilityLabel={`Move photo ${index + 1} up`}
                    variant="secondary"
                    size="sm"
                    disabled={isGalleryBusy || index === 0}
                    onPress={() => moveGalleryImage(index, -1)}
                    style={styles.actionItem}
                  />
                  <AppButton
                    label="Move down"
                    accessibilityLabel={`Move photo ${index + 1} down`}
                    variant="secondary"
                    size="sm"
                    disabled={
                      isGalleryBusy || index === galleryImages.length - 1
                    }
                    onPress={() => moveGalleryImage(index, 1)}
                    style={styles.actionItem}
                  />
                  <AppButton
                    label="Remove"
                    accessibilityLabel={`Remove photo ${index + 1}`}
                    variant="danger"
                    size="sm"
                    disabled={isGalleryBusy}
                    onPress={() => {
                      deleteImageMutation.reset();
                      setImageToDelete(image);
                    }}
                    style={styles.actionItem}
                  />
                </View>
              </View>
            );
          })}

          {queuedPhotos.map((photo, index) => (
            <View key={photo.localId} style={styles.photoCard}>
              <View style={styles.photoTopRow}>
                <Image
                  source={{ uri: photo.uri }}
                  style={styles.galleryThumb}
                  contentFit="cover"
                  transition={200}
                  accessibilityLabel={`Queued photo ${index + 1}`}
                />
                <View style={styles.photoBadges}>
                  <Text style={styles.photoIndex}>
                    Queued #{index + 1}
                  </Text>
                  {photo.isCover ? (
                    <View style={styles.coverPill}>
                      <Text style={styles.coverPillText}>Cover</Text>
                    </View>
                  ) : null}
                </View>
              </View>

              <FormField
                label={`Queued photo ${index + 1} caption`}
                value={photo.caption}
                onChangeText={(value) =>
                  setQueuedPhotos((prev) =>
                    prev.map((item) =>
                      item.localId === photo.localId
                        ? { ...item, caption: value }
                        : item,
                    ),
                  )
                }
                maxLength={120}
                placeholder="Optional caption"
              />

              <View style={styles.photoActions}>
                {!photo.isCover ? (
                  <AppButton
                    label="Set cover"
                    variant="secondary"
                    size="sm"
                    onPress={() =>
                      setQueuedPhotos((prev) =>
                        prev.map((item) => ({
                          ...item,
                          isCover: item.localId === photo.localId,
                        })),
                      )
                    }
                    style={styles.actionItem}
                  />
                ) : null}
                <AppButton
                  label="Move up"
                  variant="secondary"
                  size="sm"
                  disabled={index === 0}
                  onPress={() => moveQueuedPhoto(index, -1)}
                  style={styles.actionItem}
                />
                <AppButton
                  label="Move down"
                  variant="secondary"
                  size="sm"
                  disabled={index === queuedPhotos.length - 1}
                  onPress={() => moveQueuedPhoto(index, 1)}
                  style={styles.actionItem}
                />
                <AppButton
                  label="Remove"
                  variant="danger"
                  size="sm"
                  onPress={() => removeQueuedPhoto(photo.localId)}
                  style={styles.actionItem}
                />
              </View>
            </View>
          ))}

          {totalPhotoCount < MAX_IMAGES_PER_ROOM ? (
            <View style={styles.addPhotoBox}>
              <FormField
                label="New photo caption (optional)"
                value={newPhotoCaption}
                onChangeText={setNewPhotoCaption}
                maxLength={120}
                placeholder="e.g. Whiteboard wall"
              />
              <AppButton
                label="+ Add photo"
                variant="secondary"
                size="sm"
                loading={uploadImageMutation.isPending}
                loadingLabel="Uploading photo..."
                disabled={isGalleryBusy || saveMutation.isPending}
                onPress={() => void pickGalleryImage()}
              />
            </View>
          ) : (
            <Text style={styles.sectionSubtitle}>
              Maximum of {MAX_IMAGES_PER_ROOM} photos reached. Remove a photo to
              upload another.
            </Text>
          )}

          {galleryError ? (
            <StatusMessage error={new Error(galleryError)} />
          ) : null}
          {uploadImageMutation.error ? (
            <StatusMessage error={uploadImageMutation.error} />
          ) : null}
          {updateImageMutation.error ? (
            <StatusMessage error={updateImageMutation.error} />
          ) : null}
          {reorderImagesMutation.error ? (
            <StatusMessage error={reorderImagesMutation.error} />
          ) : null}
        </View>

        <View style={[styles.card, Shadows.card]}>
          <Text style={styles.sectionTitle}>Availability status</Text>
          <Text style={styles.sectionSubtitle}>
            Disable or mark a room under renovation to prevent new student
            bookings.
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
                          setFormError(
                            "A room can have at most 20 facilities.",
                          );
                          return prev;
                        }
                        return [...prev, facilityName];
                      })
                    }
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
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
        {saveMutation.error ? (
          <StatusMessage error={saveMutation.error} />
        ) : null}

        <AppButton
          label={isEditing ? "Save room changes" : "Create room"}
          loading={saveMutation.isPending}
          loadingLabel={isEditing ? "Saving..." : "Creating..."}
          disabled={isGalleryBusy}
          onPress={handleSave}
        />
      </Screen>

      <ConfirmationDialog
        visible={Boolean(imageToDelete)}
        title="Remove room photo?"
        description={
          imageToDelete?.isCover
            ? "This is the current cover photo. Another photo will automatically become the cover."
            : "This photo will be permanently removed from the room gallery."
        }
        confirmLabel="Remove photo"
        cancelLabel="Keep photo"
        tone="danger"
        loading={deleteImageMutation.isPending}
        error={deleteImageMutation.error}
        onClose={() => setImageToDelete(null)}
        onConfirm={() => {
          if (imageToDelete && effectiveRoomId) {
            deleteImageMutation.mutate({
              targetRoomId: effectiveRoomId,
              imageId: imageToDelete.id,
            });
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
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
  galleryHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  countPill: {
    backgroundColor: Colors.surfaceMuted,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  countPillText: { ...Typography.caption, color: Colors.textSecondary },
  sectionTitle: { ...Typography.title, color: Colors.text },
  sectionSubtitle: { ...Typography.caption, color: Colors.textMuted },
  legacyBox: { gap: Spacing.xs },
  previewPlaceholder: {
    height: 128,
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
  photoCard: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    backgroundColor: Colors.background,
  },
  photoTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  galleryThumb: {
    width: 96,
    height: 68,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceMuted,
  },
  thumbPlaceholder: {
    width: 96,
    height: 68,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surfaceMuted,
    alignItems: "center",
    justifyContent: "center",
  },
  photoBadges: {
    flex: 1,
    gap: 6,
    alignItems: "flex-start",
  },
  photoIndex: { ...Typography.bodyStrong, color: Colors.text },
  coverPill: {
    backgroundColor: Colors.primarySurface,
    borderWidth: 1,
    borderColor: Colors.primary,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  coverPillText: { ...Typography.overline, color: Colors.primary },
  photoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.xs,
  },
  actionItem: { flexGrow: 1, minWidth: 92 },
  addPhotoBox: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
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
