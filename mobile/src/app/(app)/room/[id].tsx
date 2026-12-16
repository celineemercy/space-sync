import { Alternatives } from "@/features/booking-tools/alternatives";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { DateTimeControls } from "@/components/date-time-controls";
import { RoomStatusBadge } from "@/components/room-status-badge";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography,
} from "@/constants/theme";
import { reservationDocumentMime } from "@/features/reservations/document";
import { useCreateReservation } from "@/features/reservations/queries";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import { useRoom } from "@/features/rooms/queries";
import { RoomScheduleSection } from "@/features/rooms/room-schedule";
import {
  useSavedRooms,
  useSaveRoom } from "@/features/saved-rooms/queries";
import {
  combineDateAndTime,
  defaultSearchRange,
  fromCampusInstant,
  isFutureStart,
  isValidRange,
  toCampusInstant,
  toCampusLabel,
} from "@/lib/date-time";
import { logRuntime } from "@/lib/runtime-log";
import { useAuth } from "@/providers/auth-provider";
import type { RoomImage } from "@/types/domain";

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

function getBookingWindowError(start: Date, end: Date): string | null {
  if (!isValidRange(start, end)) {
    return "End time must be later than start time.";
  }
  if (!isFutureStart(start)) {
    return "Choose a start time in the future.";
  }
  if (start.getTime() > Date.now() + 30 * 86_400_000) {
    return "Choose a date within the next 30 days.";
  }
  if (end.getTime() - start.getTime() < 15 * 60_000) {
    return "A reservation must last at least 15 minutes.";
  }
  if (end.getTime() - start.getTime() > 8 * 3_600_000) {
    return "A reservation can last up to eight hours.";
  }
  return null;
}

export default function RoomDetailScreen() {
  const params = useLocalSearchParams<{
    id: string;
    startsAt?: string;
    endsAt?: string;
    minCapacity?: string;
    facilityIds?: string;
  }>();
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN";
  const roomId = first(params.id);
  const paramStartsAt = first(params.startsAt);
  const paramEndsAt = first(params.endsAt);
  const parsedPresetStart = paramStartsAt ? new Date(paramStartsAt) : null;
  const parsedPresetEnd = paramEndsAt ? new Date(paramEndsAt) : null;
  const hasValidPresetWindow = Boolean(
    parsedPresetStart &&
      parsedPresetEnd &&
      Number.isFinite(parsedPresetStart.getTime()) &&
      Number.isFinite(parsedPresetEnd.getTime()),
  );

  const [initial] = useState(() => {
    if (hasValidPresetWindow && parsedPresetStart && parsedPresetEnd) {
      const wallStart = fromCampusInstant(parsedPresetStart);
      const wallEnd = fromCampusInstant(parsedPresetEnd);
      return { date: wallStart, startsAt: wallStart, endsAt: wallEnd };
    }
    return defaultSearchRange();
  });
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.startsAt);
  const [endTime, setEndTime] = useState(initial.endsAt);
  const [editingTime, setEditingTime] = useState(!hasValidPresetWindow);
  const [timeError, setTimeError] = useState<string | null>(null);

  const roomQuery = useRoom(roomId);
  const reservation = useCreateReservation();
  const savedRooms = useSavedRooms();
  const saveRoom = useSaveRoom();
  const [dialog, setDialog] = useState<"confirm" | "success" | null>(null);
  const [document, setDocument] =
    useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [purpose, setPurpose] = useState("");
  const [organization, setOrganization] = useState("");
  const [expectedAttendees, setExpectedAttendees] = useState(
    first(params.minCapacity),
  );
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [carouselWidth, setCarouselWidth] = useState(340);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxVisible, setLightboxVisible] = useState(false);
  const carouselRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const computedStart = editingTime
    ? toCampusInstant(combineDateAndTime(date, startTime))
    : new Date(paramStartsAt);
  const computedEnd = editingTime
    ? toCampusInstant(combineDateAndTime(date, endTime))
    : new Date(paramEndsAt);

  const startsAtIso = Number.isFinite(computedStart.getTime())
    ? computedStart.toISOString()
    : "";
  const endsAtIso = Number.isFinite(computedEnd.getTime())
    ? computedEnd.toISOString()
    : "";

  const applyDate = (nextDate: Date) => {
    setTimeError(null);
    setDate(nextDate);
    setStartTime(combineDateAndTime(nextDate, startTime));
    setEndTime(combineDateAndTime(nextDate, endTime));
  };

  const validateSelectedTime = (): boolean => {
    const error = getBookingWindowError(computedStart, computedEnd);
    setTimeError(error);
    return error === null;
  };

  const chooseDocument = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const selected = result.assets[0];
      try {
        if (!selected) throw new Error("Choose one PDF, JPG, or PNG up to 10 MB.");
        const mimeType = reservationDocumentMime(selected);
        setDocument({ ...selected, mimeType });
        setDocumentError(null);
      } catch (error) {
        setDocument(null);
        setDocumentError(
          error instanceof Error ? error.message : "Choose a PDF, JPG, or PNG.",
        );
      }
    } catch {
      logRuntime("warn", "document_picker_failed");
      setDocumentError("Unable to open your files. Try again.");
    }
  };

  const reserve = async () => {
    if (!startsAtIso || !endsAtIso || !document) return;
    if (!validateSelectedTime()) {
      setDialog(null);
      return;
    }
    try {
      reservationDocumentMime(document);
    } catch (error) {
      setDocumentError((error as Error).message);
      setDialog(null);
      return;
    }
    const trimmedPurpose = purpose.trim();
    const parsedAttendees = Number(expectedAttendees);
    if (trimmedPurpose.length < 3) {
      setDetailsError("Enter a brief purpose (at least 3 characters).");
      setDialog(null);
      return;
    }
    if (
      !Number.isInteger(parsedAttendees) ||
      parsedAttendees < 1 ||
      (roomQuery.data?.room && parsedAttendees > roomQuery.data.room.capacity)
    ) {
      setDetailsError(
        `Enter expected attendees between 1 and ${roomQuery.data?.room?.capacity ?? 1000}.`,
      );
      setDialog(null);
      return;
    }
    setDetailsError(null);
    try {
      await reservation.mutateAsync({
        roomId,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        purpose: trimmedPurpose,
        organization: organization.trim() || undefined,
        expectedAttendees: parsedAttendees,
        document: {
          uri: document.uri,
          name: document.name,
          mimeType: document.mimeType ?? "application/octet-stream",
          size: document.size,
          file: document.file,
        },
      });
      setDocument(null);
      setPurpose("");
      setOrganization("");
      setExpectedAttendees("");
      setDocumentError(null);
      setDetailsError(null);
      setDialog("success");
    } catch {
      logRuntime("warn", "booking_failed");
    }
  };

  if (roomQuery.isLoading) {
    return (
      <Screen scroll={false} style={styles.center}>
        <LoadingState label="Loading room details..." />
      </Screen>
    );
  }
  if (roomQuery.error || !roomQuery.data) {
    return (
      <Screen>
        {roomQuery.error ? (
          <ErrorState
            error={roomQuery.error}
            retrying={roomQuery.isFetching}
            onRetry={() => void roomQuery.refetch()}
          />
        ) : null}
      </Screen>
    );
  }

  const room = roomQuery.data.room;
  const roomStatus = room.status ?? "ACTIVE";
  const isUnavailable = roomStatus !== "ACTIVE";
  const rawGallery: RoomImage[] = room.images?.length
    ? room.images
    : room.previewImageUrl
      ? [
          {
            id: "cover",
            url: room.previewImageUrl,
            caption: null,
            sortOrder: 0,
            isCover: true,
          },
        ]
      : [];
  const galleryPhotos = rawGallery
    .map((photo) => {
      const resolvedUrl = resolvePreviewImageUrl(photo.url);
      return resolvedUrl ? { ...photo, resolvedUrl } : null;
    })
    .filter(
      (item): item is RoomImage & { resolvedUrl: string } => item !== null,
    );
  const safePhotoIndex =
    galleryPhotos.length > 0
      ? Math.min(activePhotoIndex, galleryPhotos.length - 1)
      : 0;
  const activePhoto = galleryPhotos[safePhotoIndex] ?? null;
  const isSaved = savedRooms.data?.some((item) => item.roomId === room.id);

  const handleCarouselScrollEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const width = event.nativeEvent.layoutMeasurement.width || carouselWidth;
    if (width <= 0) return;
    const index = Math.round(event.nativeEvent.contentOffset.x / width);
    setActivePhotoIndex(
      Math.max(0, Math.min(galleryPhotos.length - 1, index)));
  };

  const jumpToPhoto = (index: number) => {
    const clamped = Math.max(0, Math.min(galleryPhotos.length - 1, index));
    setActivePhotoIndex(clamped);
    carouselRef.current?.scrollTo({
      x: clamped * carouselWidth,
      animated: true,
    });
  };

  const saveLocally = async () => {
    if (isSaved) {
      router.push("/(app)/(tabs)/saved");
      return;
    }
    try {
      await saveRoom.mutateAsync({ room });
    } catch {
      logRuntime("warn", "saved_room_write_failed");
    }
  };

  return (
    <View style={styles.page}>
      <Screen>
        {roomQuery.data.stale ? (
          <OfflineBanner updatedAt={roomQuery.data.updatedAt} />
        ) : null}

        <View style={[styles.heroCard, Shadows.card]}>
          {galleryPhotos.length > 0 ? (
            <View
              style={styles.heroMediaWrap}
              onLayout={(event) => {
                const width = event.nativeEvent.layout.width;
                if (width > 0 && Math.abs(width - carouselWidth) > 1) {
                  setCarouselWidth(width);
                }
              }}
            >
              <ScrollView
                ref={carouselRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={handleCarouselScrollEnd}
              >
                {galleryPhotos.map((photo, index) => (
                  <Pressable
                    key={photo.id}
                    accessibilityRole="button"
                    accessibilityLabel={
                      index === 0
                        ? `Preview photo of ${room.name}`
                        : `Photo ${index + 1} of ${room.name}`
                    }
                    onPress={() => {
                      setActivePhotoIndex(index);
                      setLightboxVisible(true);
                    }}
                    style={[styles.heroSlide, { width: carouselWidth }]}
                  >
                    <Image
                      source={{ uri: photo.resolvedUrl }}
                      style={styles.heroMedia}
                      contentFit="cover"
                      transition={200}
                    />
                  </Pressable>
                ))}
              </ScrollView>

              {galleryPhotos.length > 1 ? (
                <View style={styles.photoCounter}>
                  <Text style={styles.photoCounterText}>
                    {safePhotoIndex + 1} / {galleryPhotos.length}
                  </Text>
                </View>
              ) : null}

              {activePhoto?.caption ? (
                <View style={styles.captionBar}>
                  <Text numberOfLines={2} style={styles.captionBarText}>
                    {activePhoto.caption}
                  </Text>
                </View>
              ) : null}

              {galleryPhotos.length > 1 ? (
                <View style={styles.dotsRow}>
                  {galleryPhotos.map((photo, index) => (
                    <Pressable
                      key={photo.id}
                      accessibilityRole="button"
                      accessibilityLabel={`View photo ${index + 1}`}
                      onPress={() => jumpToPhoto(index)}
                      style={[
                        styles.dot,
                        index === safePhotoIndex && styles.dotActive,
                      ]}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={styles.heroBody}>
            <View style={styles.heroTopRow}>
              <View style={styles.codeBadge}>
                <Text style={styles.code}>{room.code}</Text>
              </View>
              <RoomStatusBadge status={roomStatus} />
            </View>
            <Text style={styles.title}>{room.name}</Text>
            {!isAdmin ? (
              <AppButton
                label="Laporkan masalah fasilitas"
                variant="secondary"
                onPress={() =>
                  router.push({
                    pathname: "/(app)/facility-issues",
                    params: { roomId: room.id, roomName: room.name },
                  })
                }
              />
            ) : null}
            <View style={styles.metaRow}>
              <Ionicons name="location-outline" size={16} color={Colors.textMuted} />
              <Text style={styles.location}>{room.location}</Text>
            </View>
            <View style={styles.metaRow}>
              <Ionicons name="people-outline" size={16} color={Colors.textMuted} />
              <Text style={styles.location}>{room.capacity} seats</Text>
            </View>
          </View>
        </View>

        {isAdmin ? (
          <View style={[styles.card, Shadows.card]}>
            <Text style={styles.sectionTitle}>Admin preview</Text>
            <Text style={styles.description}>
              Administrators manage rooms and requests from the Admin console.
            </Text>
            <AppButton
              label="Edit room settings"
              variant="secondary"
              size="sm"
              onPress={() =>
                router.push({
                  pathname: "/(app)/admin-room",
                  params: { id: room.id },
                })
              }
            />
          </View>
        ) : isUnavailable ? (
          <View
            style={[
              styles.unavailableCard,
              roomStatus === "DISABLED" && styles.disabledCard,
            ]}
          >
            <View style={styles.unavailableHeader}>
              <Ionicons
                name={roomStatus === "MAINTENANCE" ? "construct-outline" : "ban-outline"}
                size={20}
                color={roomStatus === "DISABLED" ? Colors.danger : Colors.warning}
              />
              <Text
                style={[
                  styles.unavailableTitle,
                  roomStatus === "DISABLED" && styles.disabledTitle,
                ]}
              >
                {roomStatus === "MAINTENANCE"
                  ? "Room under renovation"
                  : "Room temporarily disabled"}
              </Text>
            </View>
            <Text style={styles.unavailableBody}>
              {room.statusNote?.trim() ||
                "This room cannot be requested right now. Check back later or choose another campus room."}
            </Text>
          </View>
        ) : (
          <View style={[styles.bookingCard, Shadows.card]}>
            <View style={styles.bookingHeader}>
              <Text style={styles.bookingTitle}>Request this room</Text>
              {hasValidPresetWindow && !editingTime ? (
                <AppButton
                  label="Change time"
                  variant="secondary"
                  size="sm"
                  onPress={() => setEditingTime(true)}
                />
              ) : null}
            </View>
            <Text style={styles.helperText}>
              Choose a time slot (up to 30 days ahead, max 8 hours) and attach your permission document.
            </Text>

            <Text style={styles.stepLabel}>1 · Booking time</Text>
            {editingTime ? (
              <DateTimeControls
                date={date}
                startsAt={startTime}
                endsAt={endTime}
                onDateChange={applyDate}
                onStartChange={(value) => {
                  setTimeError(null);
                  setStartTime(value);
                }}
                onEndChange={(value) => {
                  setTimeError(null);
                  setEndTime(value);
                }}
              />
            ) : (
              <View style={styles.timeSummary}>
                <Text style={styles.timeValue}>{toCampusLabel(startsAtIso)}</Text>
                <Text style={styles.to}>to {toCampusLabel(endsAtIso)}</Text>
              </View>
            )}
            {timeError ? <StatusMessage error={new Error(timeError)} /> : null}

            <Text style={styles.stepLabel}>2 · Booking details</Text>
            <FormField
              label="Purpose *"
              placeholder="e.g., Robotics club weekly workshop"
              value={purpose}
              onChangeText={(value) => {
                setDetailsError(null);
                setPurpose(value);
              }}
              maxLength={200}
            />
            <FormField
              label="Organization / Group (optional)"
              placeholder="e.g., Informatics Student Association"
              value={organization}
              onChangeText={setOrganization}
              maxLength={120}
            />
            <FormField
              label={`Expected attendees * (max ${room.capacity})`}
              placeholder={`1–${room.capacity}`}
              keyboardType="number-pad"
              value={expectedAttendees}
              onChangeText={(value) => {
                setDetailsError(null);
                setExpectedAttendees(value.replace(/[^0-9]/g, ""));
              }}
            />
            {detailsError ? (
              <StatusMessage error={new Error(detailsError)} />
            ) : null}

            <Text style={styles.stepLabel}>3 · Permission document (required)</Text>
            <AppButton
              label={document ? "Change document" : "Choose PDF or image"}
              variant="secondary"
              size="sm"
              onPress={() => void chooseDocument()}
            />
            {document ? (
              <View style={styles.fileChip}>
                <Ionicons name="document-text-outline" size={16} color={Colors.primary} />
                <Text numberOfLines={1} style={styles.fileName}>
                  {document.name}
                  {document.size
                    ? ` · ${(document.size / 1024 / 1024).toFixed(1)} MB`
                    : ""}
                </Text>
              </View>
            ) : null}
            {documentError ? (
              <StatusMessage error={new Error(documentError)} />
            ) : null}
            {reservation.error ? (
              <>
                <StatusMessage error={reservation.error} />
                <Alternatives
                  key={`${roomId}:${startsAtIso}:${endsAtIso}`}
                  input={{
                    roomId,
                    startsAt: startsAtIso,
                    endsAt: endsAtIso,
                    minCapacity: Number(expectedAttendees) || 1,
                    facilityIds: first(params.facilityIds)
                      .split(",")
                      .filter(Boolean),
                  }}
                  onSelect={(s) => {
                    if (s.room.id === roomId) {
                      const value = fromCampusInstant(new Date(s.startsAt));
                      setDate(value);
                      setStartTime(value);
                      setEndTime(fromCampusInstant(new Date(s.endsAt)));
                      setEditingTime(true);
                      reservation.reset();
                    } else {
                      router.setParams({ id: s.room.id });
                      const value = fromCampusInstant(new Date(s.startsAt));
                      setDate(value);
                      setStartTime(value);
                      setEndTime(fromCampusInstant(new Date(s.endsAt)));
                      setEditingTime(true);
                      reservation.reset();
                    }
                  }}
                />
              </>
            ) : null}

            <AppButton
              label="Review request"
              disabled={!document || purpose.trim().length < 3 || !expectedAttendees}
              loading={reservation.isPending}
              onPress={() => {
                if (!validateSelectedTime()) return;
                const parsedAttendees = Number(expectedAttendees);
                if (
                  !Number.isInteger(parsedAttendees) ||
                  parsedAttendees < 1 ||
                  parsedAttendees > room.capacity
                ) {
                  setDetailsError(
                    `Enter expected attendees between 1 and ${room.capacity}.`,
                  );
                  return;
                }
                setDetailsError(null);
                reservation.reset();
                setDialog("confirm");
              }}
            />
          </View>
        )}

        <View style={[styles.card, Shadows.card]}>
          <Text style={styles.sectionTitle}>About this room</Text>
          <Text style={styles.description}>
            {room.description ?? "No description is available."}
          </Text>
          <Text style={styles.label}>Facilities</Text>
          <View
            style={styles.chips}
            accessible
            accessibilityLabel={`Facilities: ${room.facilities.map((facility) => facility.name).join(", ") || "none"}`}
          >
            {room.facilities.length ? (
              room.facilities.map((facility) => (
                <Text key={facility.id} style={styles.chip}>
                  {facility.name}
                </Text>
              ))
            ) : (
              <Text style={styles.helperText}>No facilities listed.</Text>
            )}
          </View>
          <View style={styles.saveRow}>
            {savedRooms.error ? (
              <StatusMessage error={savedRooms.error} />
            ) : null}
            {saveRoom.error ? <StatusMessage error={saveRoom.error} /> : null}
            <AppButton
              disabled={savedRooms.isLoading}
              label={isSaved ? "View saved rooms" : "Save room locally"}
              loading={saveRoom.isPending}
              onPress={saveLocally}
              variant="secondary"
              size="sm"
            />
          </View>
        </View>

        <RoomScheduleSection roomId={roomId} />
      </Screen>

      <ConfirmationDialog
        visible={dialog !== null}
        title={dialog === "success" ? "Request submitted" : "Request this room?"}
        description={
          dialog === "success"
            ? `${room.name} is waiting for admin approval. The time slot is held while your request is pending.`
            : startsAtIso && endsAtIso
              ? `${room.name} will be reserved from ${toCampusLabel(startsAtIso)} until ${toCampusLabel(endsAtIso)}.`
              : "Choose a valid time before reserving."
        }
        confirmLabel={
          dialog === "success" ? "View requests" : "Submit request"
        }
        cancelLabel={dialog === "success" ? "Stay here" : "Review details"}
        loading={reservation.isPending}
        error={dialog === "success" ? null : reservation.error}
        onClose={() => {
          setDialog(null);
          reservation.reset();
        }}
        onConfirm={
          dialog === "success"
            ? () => {
                setDialog(null);
                router.replace("/(app)/(tabs)/reservations");
              }
            : reserve
        }
      />

      <Modal
        animationType="fade"
        transparent
        visible={lightboxVisible && galleryPhotos.length > 0}
        onRequestClose={() => setLightboxVisible(false)}
      >
        <View style={styles.lightboxBackdrop}>
          <View style={styles.lightboxHeader}>
            <Text style={styles.lightboxCounter}>
              {safePhotoIndex + 1} / {galleryPhotos.length}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo preview"
              onPress={() => setLightboxVisible(false)}
              style={styles.lightboxClose}
            >
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
          {activePhoto ? (
            <Image
              source={{ uri: activePhoto.resolvedUrl }}
              style={styles.lightboxImage}
              contentFit="contain"
            />
          ) : null}
          {activePhoto?.caption ? (
            <Text style={styles.lightboxCaption}>{activePhoto.caption}</Text>
          ) : null}
          {galleryPhotos.length > 1 ? (
            <View style={styles.lightboxControls}>
              <AppButton
                label="Previous"
                accessibilityLabel="Previous photo"
                variant="secondary"
                size="sm"
                disabled={safePhotoIndex === 0}
                onPress={() => jumpToPhoto(safePhotoIndex - 1)}
                style={styles.lightboxBtn}
              />
              <AppButton
                label="Next"
                accessibilityLabel="Next photo"
                variant="secondary"
                size="sm"
                disabled={safePhotoIndex >= galleryPhotos.length - 1}
                onPress={() => jumpToPhoto(safePhotoIndex + 1)}
                style={styles.lightboxBtn}
              />
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  center: { alignItems: "center", justifyContent: "center" },
  heroCard: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  heroMediaWrap: {
    height: 216,
    backgroundColor: Colors.surfaceMuted,
    position: "relative",
  },
  heroSlide: { height: 216 },
  heroMedia: { width: "100%", height: "100%" },
  photoCounter: {
    position: "absolute",
    top: Spacing.sm,
    right: Spacing.sm,
    backgroundColor: "rgba(12, 24, 17, 0.72)",
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  photoCounterText: { ...Typography.caption, color: "#FFFFFF" },
  captionBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 24,
    backgroundColor: "rgba(12, 24, 17, 0.65)",
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
  },
  captionBarText: { ...Typography.caption, color: "#FFFFFF" },
  dotsRow: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 8,
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "rgba(255, 255, 255, 0.5)",
  },
  dotActive: {
    backgroundColor: "#FFFFFF",
    width: 18,
  },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: "rgba(9, 16, 12, 0.94)",
    padding: Spacing.lg,
    justifyContent: "space-between",
  },
  lightboxHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: Spacing.lg,
  },
  lightboxCounter: { ...Typography.bodyStrong, color: "#FFFFFF" },
  lightboxClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255, 255, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  lightboxImage: {
    flex: 1,
    width: "100%",
    marginVertical: Spacing.md,
  },
  lightboxCaption: {
    ...Typography.body,
    color: "#FFFFFF",
    textAlign: "center",
    marginBottom: Spacing.sm,
  },
  lightboxControls: {
    flexDirection: "row",
    gap: Spacing.md,
    paddingBottom: Spacing.md,
  },
  lightboxBtn: { flex: 1 },
  heroBody: {
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  codeBadge: {
    backgroundColor: Colors.primarySurface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  code: { ...Typography.overline, color: Colors.primary },
  title: { ...Typography.headline, color: Colors.text },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  location: { ...Typography.body, color: Colors.textSecondary },
  unavailableCard: {
    backgroundColor: Colors.warningSurface,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  disabledCard: {
    backgroundColor: Colors.dangerSurface,
    borderColor: Colors.dangerBorder,
  },
  unavailableHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.sm,
  },
  unavailableTitle: { ...Typography.title, color: Colors.warning },
  disabledTitle: { color: Colors.danger },
  unavailableBody: { ...Typography.body, color: Colors.textSecondary },
  bookingCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    gap: Spacing.md,
  },
  bookingHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  bookingTitle: { color: Colors.text, ...Typography.title },
  helperText: { ...Typography.caption, color: Colors.textMuted },
  stepLabel: { ...Typography.label, color: Colors.primary },
  timeSummary: {
    backgroundColor: Colors.primarySurface,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 2,
  },
  timeValue: { ...Typography.bodyStrong, color: Colors.text },
  to: { ...Typography.body, color: Colors.textSecondary },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.surfaceMuted,
    padding: Spacing.sm,
    borderRadius: Radius.sm,
  },
  fileName: { flex: 1, ...Typography.caption, color: Colors.text },
  card: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    gap: Spacing.sm,
  },
  sectionTitle: { ...Typography.title, color: Colors.text },
  label: { color: Colors.textMuted, ...Typography.label, marginTop: Spacing.xs,
  },
  description: { ...Typography.body, color: Colors.textSecondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    backgroundColor: Colors.surfaceMuted,
    color: Colors.textSecondary,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 5,
    borderRadius: Radius.sm,
    overflow: "hidden",
    ...Typography.caption,
  },
  saveRow: {
    marginTop: Spacing.sm,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    gap: Spacing.sm,
  },
});
