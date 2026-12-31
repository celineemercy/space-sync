import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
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
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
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
  const { colors } = useTheme();
  const authed = isAuthenticated ?? Boolean(accessToken);
  const roomQuery = useRoom(roomId ?? "");

  if (user?.role !== "ADMIN") {
    return (
      <Screen>
        <Text style={[styles.denied, { color: colors.textSecondary }]}>
          Admin access required.
        </Text>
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
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [createdRoomId, setCreatedRoomId] = useState<string | undefined>(
    undefined,
  );
  const effectiveRoomId = roomId ?? createdRoomId;
  const isEditing = Boolean(effectiveRoomId && (loadedRoom || createdRoomId));
  const router = useRouter();
  const navigation = useNavigation?.();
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
  const [requiresApproval, setRequiresApproval] = useState(
    loadedRoom?.requiresApproval ?? true,
  );
  const [autoApproveMaxMinutes, setAutoApproveMaxMinutes] = useState(
    loadedRoom?.autoApproveMaxMinutes != null
      ? String(loadedRoom.autoApproveMaxMinutes)
      : "",
  );
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>(
    loadedRoom?.facilities.map((item) => item.name) ?? [],
  );
  const [customFacility, setCustomFacility] = useState("");

  const [galleryOverride, setGalleryOverride] = useState<{
    base: RoomImage[] | undefined;
    images: RoomImage[];
  } | null>(null);
  const galleryImages =
    galleryOverride && galleryOverride.base === loadedRoom?.images
      ? galleryOverride.images
      : (loadedRoom?.images ?? []);
  const setGalleryImages = (images: RoomImage[]) => {
    setGalleryOverride({ base: loadedRoom?.images, images });
  };
  const [queuedPhotos, setQueuedPhotos] = useState<QueuedPhoto[]>([]);
  const [newPhotoCaption, setNewPhotoCaption] = useState("");
  const [captionDrafts, setCaptionDrafts] = useState<Record<string, string>>(
    {},
  );
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [imageToDelete, setImageToDelete] = useState<RoomImage | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);
  const queuedCounterRef = useRef(0);
  const allowLeaveRef = useRef(false);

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
      showToast("Photo added to gallery.");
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
        showToast("Photo caption saved.");
      } else if (variables.input.isCover) {
        showToast("Cover photo updated.");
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
      showToast("Photo order updated.");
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
      showToast("Photo removed.");
      await syncUpdatedRoomImages(updated);
    },
  });

  const isGalleryBusy =
    uploadImageMutation.isPending ||
    updateImageMutation.isPending ||
    reorderImagesMutation.isPending ||
    deleteImageMutation.isPending;

  const dirtyCaptionEntries = galleryImages
    .map((image) => {
      const draft = captionDrafts[image.id];
      if (draft === undefined) return null;
      const trimmed = draft.trim();
      if (trimmed === (image.caption ?? "")) return null;
      return { imageId: image.id, caption: trimmed || null };
    })
    .filter(
      (entry): entry is { imageId: string; caption: string | null } =>
        entry !== null,
    );

  const initialFacilitiesKey = (
    loadedRoom?.facilities.map((item) => item.name) ?? []
  )
    .slice()
    .sort()
    .join("|");
  const currentFacilitiesKey = selectedFacilities.slice().sort().join("|");

  const hasUnsavedChanges =
    dirtyCaptionEntries.length > 0 ||
    queuedPhotos.length > 0 ||
    code !== (loadedRoom?.code ?? "") ||
    name !== (loadedRoom?.name ?? "") ||
    location !== (loadedRoom?.location ?? "") ||
    capacity !== (loadedRoom ? String(loadedRoom.capacity) : "") ||
    description !== (loadedRoom?.description ?? "") ||
    status !== (loadedRoom?.status ?? "ACTIVE") ||
    statusNote !== (loadedRoom?.statusNote ?? "") ||
    currentFacilitiesKey !== initialFacilitiesKey;

  useEffect(() => {
    const nav = navigation as unknown as
      | {
          addListener?: (
            event: "beforeRemove",
            callback: (event: {
              preventDefault: () => void;
              data: { action: unknown };
            }) => void,
          ) => () => void;
          dispatch?: (action: unknown) => void;
        }
      | undefined;
    if (!nav || typeof nav.addListener !== "function" || !hasUnsavedChanges) {
      return;
    }
    return nav.addListener("beforeRemove", (event) => {
      if (allowLeaveRef.current) return;
      event.preventDefault();
      setDiscardAction(() => () => {
        allowLeaveRef.current = true;
        nav.dispatch?.(event.data.action);
      });
    });
  }, [hasUnsavedChanges, navigation]);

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
        queuedCounterRef.current += 1;
        const localId = `queued-${queuedCounterRef.current}`;
        setQueuedPhotos((prev) => [
          ...prev,
          {
            ...selected,
            localId,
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
      const parsedAutoMax =
        !requiresApproval && autoApproveMaxMinutes.trim()
          ? Number(autoApproveMaxMinutes.trim())
          : null;
      const payload = {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        location: location.trim(),
        capacity: parsedCapacity,
        description: description.trim() || null,
        status,
        statusNote: status === "ACTIVE" ? null : statusNote.trim() || null,
        requiresApproval,
        autoApproveMaxMinutes: parsedAutoMax,
        facilityNames: selectedFacilities,
      };

      let targetRoomId = effectiveRoomId;
      let affected = 0;

      if (isEditing && targetRoomId) {
        const updated = await updateAdminRoom(accessToken, targetRoomId, payload);
        affected = updated.affectedUpcomingReservations ?? 0;

        // Auto-save any edited photo captions that weren't explicitly saved yet.
        for (const entry of dirtyCaptionEntries) {
          const updatedGallery = await updateAdminRoomImage(
            accessToken,
            targetRoomId,
            entry.imageId,
            { caption: entry.caption },
          );
          setGalleryImages(updatedGallery.images ?? []);
          setCaptionDrafts((prev) => {
            const next = { ...prev };
            delete next[entry.imageId];
            return next;
          });
        }
      } else {
        const created = await createAdminRoom(accessToken, payload);
        targetRoomId = created.id;
        setCreatedRoomId(created.id);
      }

      if (targetRoomId && queuedPhotos.length > 0) {
        const total = queuedPhotos.length;
        const remaining = [...queuedPhotos];
        for (let i = 0; i < queuedPhotos.length; i++) {
          const photo = queuedPhotos[i];
          setUploadProgress(`Uploading photo ${i + 1} of ${total}...`);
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
            setUploadProgress(null);
            void Promise.all([
              invalidateRoomQueries(targetRoomId),
              queryClient.invalidateQueries({ queryKey: ["facilities"] }),
            ]);
            throw error;
          }
        }
        setUploadProgress(null);
      }

      return { affected, targetRoomId };
    },
    onSuccess: async ({ affected, targetRoomId }) => {
      allowLeaveRef.current = true;
      await Promise.all([
        invalidateRoomQueries(targetRoomId),
        queryClient.invalidateQueries({ queryKey: ["facilities"] }),
      ]);
      showToast(isEditing ? "Room changes saved." : "Room created.");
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
    if (!requiresApproval && autoApproveMaxMinutes.trim()) {
      const parsedMax = Number(autoApproveMaxMinutes.trim());
      if (!Number.isInteger(parsedMax) || parsedMax < 15 || parsedMax > 480) {
        setFormError("Auto-approval max duration must be between 15 and 480 minutes.");
        return;
      }
    }
    saveMutation.mutate();
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <Screen>
        {effectiveRoomId ? (
          <AppButton label="Temporary room blocks" variant="secondary" onPress={() => router.push({
            pathname: "/(app)/admin-room-blocks", params: { roomId: effectiveRoomId },
          })} />
        ) : null}
        {effectiveRoomId ? (
          <AppButton
            label="Display check-in QR"
            onPress={() => router.push({
              pathname: "/(app)/admin-check-in-qr",
              params: { roomId: effectiveRoomId },
            })}
          />
        ) : null}
        {affectedWarning > 0 ? (
          <View
            style={[
              styles.warningCard,
              {
                backgroundColor: colors.warningSurface,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <Text style={[styles.warningTitle, { color: colors.warning }]}>
              Room saved with active bookings
            </Text>
            <Text
              style={[styles.warningBody, { color: colors.textSecondary }]}
            >
              This room is now marked{" "}
              {status === "MAINTENANCE" ? "under renovation" : "disabled"}.{" "}
              {affectedWarning} upcoming pending or confirmed{" "}
              {affectedWarning === 1 ? "reservation" : "reservations"} still
              exist — review them in the Requests tab.
            </Text>
            <AppButton
              label="Done"
              onPress={() => {
                allowLeaveRef.current = true;
                router.back();
              }}
            />
          </View>
        ) : null}

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.galleryHeader}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Room photo gallery
            </Text>
            <View
              style={[
                styles.countPill,
                { backgroundColor: colors.surfaceMuted },
              ]}
            >
              <Text
                style={[styles.countPillText, { color: colors.textSecondary }]}
              >
                {totalPhotoCount} / {MAX_IMAGES_PER_ROOM}
              </Text>
            </View>
          </View>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
            Upload up to {MAX_IMAGES_PER_ROOM} photos (JPG, PNG, or WebP, max 5
            MB each). Cover appears on room cards.
          </Text>

          {legacyPreviewUri ? (
            <View style={styles.legacyBox}>
              <Image
                source={{ uri: legacyPreviewUri }}
                style={[
                  styles.galleryThumb,
                  { backgroundColor: colors.surfaceMuted },
                ]}
                contentFit="cover"
                transition={200}
              />
              <Text
                style={[styles.sectionSubtitle, { color: colors.textMuted }]}
              >
                Legacy cover photo — add photos below to manage captions and
                order.
              </Text>
            </View>
          ) : null}

          {galleryImages.length === 0 &&
          queuedPhotos.length === 0 &&
          !legacyPreviewUri ? (
            <View
              style={[
                styles.previewPlaceholder,
                {
                  borderColor: colors.borderStrong,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}
            >
              <Ionicons
                name="images-outline"
                size={30}
                color={colors.textMuted}
              />
              <Text
                style={[styles.placeholderText, { color: colors.textMuted }]}
              >
                No room photos yet
              </Text>
            </View>
          ) : null}

          {galleryImages.map((image, index) => {
            const uri = resolvePreviewImageUrl(image.url);
            const draftCaption =
              captionDrafts[image.id] ?? image.caption ?? "";
            const captionDirty =
              draftCaption.trim() !== (image.caption ?? "");

            return (
              <View
                key={image.id}
                style={[
                  styles.photoCard,
                  {
                    borderColor: colors.border,
                    backgroundColor: colors.background,
                  },
                ]}
              >
                <View style={styles.photoTopRow}>
                  {uri ? (
                    <Image
                      source={{ uri }}
                      style={[
                        styles.galleryThumb,
                        { backgroundColor: colors.surfaceMuted },
                      ]}
                      contentFit="cover"
                      transition={200}
                      accessibilityLabel={`Room photo ${index + 1}`}
                    />
                  ) : (
                    <View
                      style={[
                        styles.thumbPlaceholder,
                        { backgroundColor: colors.surfaceMuted },
                      ]}
                    >
                      <Ionicons
                        name="image-outline"
                        size={22}
                        color={colors.textMuted}
                      />
                    </View>
                  )}
                  <View style={styles.photoMeta}>
                    <View style={styles.photoTitleRow}>
                      <Text style={[styles.photoIndex, { color: colors.text }]}>
                        #{index + 1}
                      </Text>
                      {image.isCover ? (
                        <View
                          style={[
                            styles.coverPill,
                            {
                              backgroundColor: colors.primarySurface,
                              borderColor: colors.primary,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.coverPillText,
                              { color: colors.primary },
                            ]}
                          >
                            Cover
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.iconActionRow}>
                      {!image.isCover && effectiveRoomId ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Set photo ${index + 1} as cover`}
                          disabled={isGalleryBusy}
                          onPress={() => {
                            updateImageMutation.reset();
                            updateImageMutation.mutate({
                              targetRoomId: effectiveRoomId,
                              imageId: image.id,
                              input: { isCover: true },
                            });
                          }}
                          style={[
                            styles.iconBtn,
                            {
                              backgroundColor: colors.surface,
                              borderColor: colors.borderStrong,
                            },
                            isGalleryBusy && styles.iconBtnDisabled,
                          ]}
                        >
                          <Ionicons
                            name="star-outline"
                            size={16}
                            color={colors.primary}
                          />
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Move photo ${index + 1} up`}
                        disabled={isGalleryBusy || index === 0}
                        onPress={() => moveGalleryImage(index, -1)}
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.borderStrong,
                          },
                          (isGalleryBusy || index === 0) &&
                            styles.iconBtnDisabled,
                        ]}
                      >
                        <Ionicons
                          name="arrow-up-outline"
                          size={16}
                          color={colors.text}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Move photo ${index + 1} down`}
                        disabled={
                          isGalleryBusy || index === galleryImages.length - 1
                        }
                        onPress={() => moveGalleryImage(index, 1)}
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.borderStrong,
                          },
                          (isGalleryBusy ||
                            index === galleryImages.length - 1) &&
                            styles.iconBtnDisabled,
                        ]}
                      >
                        <Ionicons
                          name="arrow-down-outline"
                          size={16}
                          color={colors.text}
                        />
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove photo ${index + 1}`}
                        disabled={isGalleryBusy}
                        onPress={() => {
                          deleteImageMutation.reset();
                          setImageToDelete(image);
                        }}
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.dangerSurface,
                            borderColor: colors.dangerBorder,
                          },
                          isGalleryBusy && styles.iconBtnDisabled,
                        ]}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={16}
                          color={colors.danger}
                        />
                      </Pressable>
                    </View>
                  </View>
                </View>

                <View style={styles.captionRow}>
                  <View style={styles.flex}>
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
                      placeholder="Optional caption"
                    />
                  </View>
                  {captionDirty && effectiveRoomId ? (
                    <AppButton
                      label="Save"
                      accessibilityLabel={`Save caption for photo ${index + 1}`}
                      size="sm"
                      variant="secondary"
                      disabled={isGalleryBusy}
                      loading={
                        updateImageMutation.isPending &&
                        updateImageMutation.variables?.imageId === image.id &&
                        updateImageMutation.variables.input.caption !==
                          undefined
                      }
                      onPress={() => {
                        updateImageMutation.reset();
                        updateImageMutation.mutate({
                          targetRoomId: effectiveRoomId,
                          imageId: image.id,
                          input: { caption: draftCaption.trim() || null },
                        });
                      }}
                      style={styles.addBtn}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}

          {queuedPhotos.map((photo, index) => (
            <View
              key={photo.localId}
              style={[
                styles.photoCard,
                {
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                },
              ]}
            >
              <View style={styles.photoTopRow}>
                <Image
                  source={{ uri: photo.uri }}
                  style={[
                    styles.galleryThumb,
                    { backgroundColor: colors.surfaceMuted },
                  ]}
                  contentFit="cover"
                  transition={200}
                  accessibilityLabel={`Queued photo ${index + 1}`}
                />
                <View style={styles.photoMeta}>
                  <View style={styles.photoTitleRow}>
                    <Text style={[styles.photoIndex, { color: colors.text }]}>
                      Queued #{index + 1}
                    </Text>
                    {photo.isCover ? (
                      <View
                        style={[
                          styles.coverPill,
                          {
                            backgroundColor: colors.primarySurface,
                            borderColor: colors.primary,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.coverPillText,
                            { color: colors.primary },
                          ]}
                        >
                          Cover
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.iconActionRow}>
                    {!photo.isCover ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Set queued photo ${index + 1} as cover`}
                        onPress={() =>
                          setQueuedPhotos((prev) =>
                            prev.map((item) => ({
                              ...item,
                              isCover: item.localId === photo.localId,
                            })),
                          )
                        }
                        style={[
                          styles.iconBtn,
                          {
                            backgroundColor: colors.surface,
                            borderColor: colors.borderStrong,
                          },
                        ]}
                      >
                        <Ionicons
                          name="star-outline"
                          size={16}
                          color={colors.primary}
                        />
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move queued photo ${index + 1} up`}
                      disabled={index === 0}
                      onPress={() => moveQueuedPhoto(index, -1)}
                      style={[
                        styles.iconBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.borderStrong,
                        },
                        index === 0 && styles.iconBtnDisabled,
                      ]}
                    >
                      <Ionicons
                        name="arrow-up-outline"
                        size={16}
                        color={colors.text}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Move queued photo ${index + 1} down`}
                      disabled={index === queuedPhotos.length - 1}
                      onPress={() => moveQueuedPhoto(index, 1)}
                      style={[
                        styles.iconBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.borderStrong,
                        },
                        index === queuedPhotos.length - 1 &&
                          styles.iconBtnDisabled,
                      ]}
                    >
                      <Ionicons
                        name="arrow-down-outline"
                        size={16}
                        color={colors.text}
                      />
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove queued photo ${index + 1}`}
                      onPress={() => removeQueuedPhoto(photo.localId)}
                      style={[
                        styles.iconBtn,
                        {
                          backgroundColor: colors.dangerSurface,
                          borderColor: colors.dangerBorder,
                        },
                      ]}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={16}
                        color={colors.danger}
                      />
                    </Pressable>
                  </View>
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
            </View>
          ))}

          {totalPhotoCount < MAX_IMAGES_PER_ROOM ? (
            <View
              style={[styles.addPhotoBox, { borderTopColor: colors.border }]}
            >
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
            <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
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

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Availability status
          </Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>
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
                    {
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active
                        ? colors.primarySurface
                        : colors.surface,
                    },
                  ]}
                >
                  <Ionicons
                    name={option.icon}
                    size={20}
                    color={
                      option.value === "ACTIVE"
                        ? colors.success
                        : option.value === "MAINTENANCE"
                          ? colors.warning
                          : colors.danger
                    }
                  />
                  <View style={styles.flex}>
                    <Text style={[styles.statusLabel, { color: colors.text }]}>
                      {option.label}
                    </Text>
                    <Text
                      style={[styles.statusDesc, { color: colors.textMuted }]}
                    >
                      {option.description}
                    </Text>
                  </View>
                  <Ionicons
                    name={active ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={active ? colors.primary : colors.borderStrong}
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

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Booking approval policy
          </Text>
          <View style={styles.statusList}>
            {[
              {
                value: true,
                label: "Require admin approval",
                description:
                  "Students attach a permit document and wait for admin review",
              },
              {
                value: false,
                label: "Instant auto-approval",
                description:
                  "Confirm conflict-free student bookings immediately without a permit",
              },
            ].map((option) => {
              const active = requiresApproval === option.value;
              return (
                <Pressable
                  key={String(option.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => setRequiresApproval(option.value)}
                  style={[
                    styles.statusOption,
                    {
                      backgroundColor: active
                        ? colors.primarySurface
                        : colors.surfaceMuted,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View style={styles.flex}>
                    <Text style={[styles.statusLabel, { color: colors.text }]}>
                      {option.label}
                    </Text>
                    <Text
                      style={[styles.statusDesc, { color: colors.textMuted }]}
                    >
                      {option.description}
                    </Text>
                  </View>
                  <Ionicons
                    name={active ? "radio-button-on" : "radio-button-off"}
                    size={20}
                    color={active ? colors.primary : colors.borderStrong}
                  />
                </Pressable>
              );
            })}
          </View>
          {!requiresApproval ? (
            <FormField
              label="Max auto-approval duration in minutes (optional)"
              value={autoApproveMaxMinutes}
              onChangeText={setAutoApproveMaxMinutes}
              keyboardType="number-pad"
              placeholder="e.g. 120 (blank = any duration)"
            />
          ) : null}
        </View>

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Room details
          </Text>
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

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Facilities
          </Text>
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
                    style={[
                      styles.chip,
                      {
                        borderColor: selected
                          ? colors.primary
                          : colors.borderStrong,
                        backgroundColor: selected
                          ? colors.primarySurface
                          : colors.surface,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: selected
                            ? colors.primary
                            : colors.textSecondary,
                        },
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
          loadingLabel={
            uploadProgress ?? (isEditing ? "Saving..." : "Creating...")
          }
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

      <ConfirmationDialog
        visible={Boolean(discardAction)}
        title="Discard unsaved changes?"
        description="You have unsaved room or photo caption edits. Leaving now will discard them."
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="danger"
        onClose={() => setDiscardAction(null)}
        onConfirm={() => {
          const run = discardAction;
          setDiscardAction(null);
          run?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  denied: { ...Typography.body },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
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
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  countPillText: { ...Typography.caption },
  sectionTitle: { ...Typography.title },
  sectionSubtitle: { ...Typography.caption },
  legacyBox: { gap: Spacing.xs },
  previewPlaceholder: {
    height: 112,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.xs,
  },
  placeholderText: { ...Typography.caption },
  photoCard: {
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  photoTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.md,
  },
  galleryThumb: {
    width: 84,
    height: 60,
    borderRadius: Radius.sm,
  },
  thumbPlaceholder: {
    width: 84,
    height: 60,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  photoMeta: {
    flex: 1,
    gap: Spacing.xs,
  },
  photoTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  photoIndex: { ...Typography.bodyStrong },
  coverPill: {
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  coverPillText: { ...Typography.overline },
  iconActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnDisabled: { opacity: 0.4 },
  captionRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.sm,
  },
  addPhotoBox: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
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
  },
  statusLabel: { ...Typography.bodyStrong },
  statusDesc: { ...Typography.caption },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  chipText: { ...Typography.caption },
  addFacilityRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: Spacing.sm,
  },
  addBtn: { minHeight: 46 },
  warningCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  warningTitle: { ...Typography.title },
  warningBody: { ...Typography.body },
});
