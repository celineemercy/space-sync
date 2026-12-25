import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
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
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { Alternatives } from "@/features/booking-tools/alternatives";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest, ApiClientError } from "@/lib/api";
import { useWaitlist } from "@/features/room-workflows/queries";
import { reservationDocumentMime } from "@/features/reservations/document";
import { useCreateReservation } from "@/features/reservations/queries";
import { resolvePreviewImageUrl } from "@/features/rooms/model";
import { useRoom } from "@/features/rooms/queries";
import { RoomScheduleSection } from "@/features/rooms/room-schedule";
import {
  useSavedRooms,
  useSaveRoom,
} from "@/features/saved-rooms/queries";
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
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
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

type GalleryPhotoItem = RoomImage & { resolvedUrl: string };

export default function RoomDetailScreen() {
  const params = useLocalSearchParams<{
    id: string;
    startsAt?: string;
    endsAt?: string;
    offerId?: string;
  }>();
  const router = useRouter();
  const { user, accessToken } = useAuth();
  const client = useQueryClient();
  const waitlist = useWaitlist();
  const offerId = first(params.offerId);
  const join = useMutation({
    mutationFn: (slot: { roomId: string; startsAt: string; endsAt: string }) => apiRequest(
      `/rooms/${encodeURIComponent(slot.roomId)}/waitlist`,
      { method: "POST", body: JSON.stringify({ startsAt: slot.startsAt, endsAt: slot.endsAt }) }, accessToken,
    ),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["waitlist"] });
      router.push("/(app)/waitlist");
    },
  });
  const { colors } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();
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
  const [editingTime, setEditingTime] = useState(!offerId);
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
  const [expectedAttendees, setExpectedAttendees] = useState("");
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [carouselWidth, setCarouselWidth] = useState(340);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [lightboxVisible, setLightboxVisible] = useState(false);
  const carouselRef = useRef<FlatList<GalleryPhotoItem>>(null);

  const loadedGalleryCount =
    roomQuery.data?.room.images?.length ??
    (roomQuery.data?.room.previewImageUrl ? 1 : 0);

  useEffect(() => {
    if (loadedGalleryCount <= 1 || activePhotoIndex <= 0) return;
    const clamped = Math.min(activePhotoIndex, loadedGalleryCount - 1);
    try {
      carouselRef.current?.scrollToIndex({
        index: clamped,
        animated: false,
      });
    } catch {
      // Ignore layout races before FlatList finishes measuring.
    }
  }, [activePhotoIndex, carouselWidth, loadedGalleryCount]);

  const computedStart =
    offerId && hasValidPresetWindow
      ? new Date(paramStartsAt)
      : toCampusInstant(combineDateAndTime(date, startTime));
  const computedEnd =
    offerId && hasValidPresetWindow
      ? new Date(paramEndsAt)
      : toCampusInstant(combineDateAndTime(date, endTime));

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
        if (!selected)
          throw new Error("Choose one PDF, JPG, or PNG up to 10 MB.");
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
        ...(offerId ? { offerId } : {}),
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
      setEditingTime(false);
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
  const galleryPhotos: GalleryPhotoItem[] = rawGallery
    .map((photo) => {
      const resolvedUrl = resolvePreviewImageUrl(photo.url);
      return resolvedUrl ? { ...photo, resolvedUrl } : null;
    })
    .filter((item): item is GalleryPhotoItem => item !== null);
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
      Math.max(0, Math.min(galleryPhotos.length - 1, index)),
    );
  };

  const jumpToPhoto = (index: number) => {
    const clamped = Math.max(0, Math.min(galleryPhotos.length - 1, index));
    setActivePhotoIndex(clamped);
    try {
      carouselRef.current?.scrollToIndex({
        index: clamped,
        animated: true,
      });
    } catch {
      // Ignore if FlatList is not mounted in current view.
    }
  };

  const saveLocally = async () => {
    if (isSaved) {
      router.push("/(app)/(tabs)/saved");
      return;
    }
    try {
      await saveRoom.mutateAsync({ room });
      showToast(`${room.code} saved to your shortlist.`);
    } catch {
      logRuntime("warn", "saved_room_write_failed");
    }
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <Screen
        refreshing={roomQuery.isFetching && !roomQuery.isLoading}
        onRefresh={() => void roomQuery.refetch()}
      >
        {roomQuery.data.stale ? (
          <OfflineBanner updatedAt={roomQuery.data.updatedAt} />
        ) : null}

        <View
          style={[
            styles.heroCard,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {galleryPhotos.length > 0 ? (
            <View
              style={[
                styles.heroMediaWrap,
                { backgroundColor: colors.surfaceMuted },
              ]}
              onLayout={(event) => {
                const width = event.nativeEvent.layout.width;
                if (width > 0 && Math.abs(width - carouselWidth) > 1) {
                  setCarouselWidth(width);
                }
              }}
            >
              <FlatList
                ref={carouselRef}
                data={galleryPhotos}
                keyExtractor={(item) => item.id}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                initialNumToRender={1}
                maxToRenderPerBatch={2}
                windowSize={3}
                getItemLayout={(_data, index) => ({
                  length: carouselWidth,
                  offset: carouselWidth * index,
                  index,
                })}
                onMomentumScrollEnd={handleCarouselScrollEnd}
                renderItem={({ item: photo, index }) => (
                  <Pressable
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
                )}
              />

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
              <View style={styles.heroBadgesLeft}>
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
                <RoomStatusBadge status={roomStatus} />
              </View>
              {!isAdmin ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    isSaved ? "Saved room bookmark" : "Bookmark room"
                  }
                  disabled={savedRooms.isLoading || saveRoom.isPending}
                  onPress={() => void saveLocally()}
                  style={[
                    styles.bookmarkBtn,
                    {
                      backgroundColor: isSaved
                        ? colors.primarySurface
                        : colors.surfaceMuted,
                      borderColor: isSaved
                        ? colors.primaryBorder
                        : colors.border,
                    },
                  ]}
                >
                  <Ionicons
                    name={isSaved ? "bookmark" : "bookmark-outline"}
                    size={18}
                    color={isSaved ? colors.primary : colors.textSecondary}
                  />
                </Pressable>
              ) : null}
            </View>
            <Text style={[styles.title, { color: colors.text }]}>
              {room.name}
            </Text>
            <View style={styles.metaRow}>
              <Ionicons
                name="location-outline"
                size={16}
                color={colors.textMuted}
              />
              <Text style={[styles.location, { color: colors.textSecondary }]}>
                {room.location}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Ionicons
                name="people-outline"
                size={16}
                color={colors.textMuted}
              />
              <Text style={[styles.location, { color: colors.textSecondary }]}>
                {room.capacity} seats
              </Text>
            </View>
          </View>
        </View>

        <RoomScheduleSection
          roomId={roomId}
          focusedDate={
            hasValidPresetWindow && startsAtIso
              ? new Date(Date.parse(startsAtIso) + 7 * 3_600_000)
                  .toISOString()
                  .slice(0, 10)
              : undefined
          }
          focusedTimeRange={
            hasValidPresetWindow && startsAtIso && endsAtIso
              ? `${new Date(Date.parse(startsAtIso) + 7 * 3_600_000).toISOString().slice(11, 16)}–${new Date(Date.parse(endsAtIso) + 7 * 3_600_000).toISOString().slice(11, 16)} WIB`
              : undefined
          }
          onJoinWaitlist={!isAdmin && waitlist.data?.enabled && !offerId
            ? (startsAt, endsAt) => join.mutate({ roomId, startsAt, endsAt }) : undefined}
          joiningWaitlist={join.isPending}
        />
        {join.error ? <StatusMessage error={join.error} /> : null}

        {isAdmin ? (
          <View
            style={[
              styles.card,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Admin preview
            </Text>
            <Text
              style={[styles.description, { color: colors.textSecondary }]}
            >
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
              {
                backgroundColor:
                  roomStatus === "DISABLED"
                    ? colors.dangerSurface
                    : colors.warningSurface,
                borderColor:
                  roomStatus === "DISABLED"
                    ? colors.dangerBorder
                    : colors.warningBorder,
              },
            ]}
          >
            <View style={styles.unavailableHeader}>
              <Ionicons
                name={
                  roomStatus === "MAINTENANCE"
                    ? "construct-outline"
                    : "ban-outline"
                }
                size={20}
                color={
                  roomStatus === "DISABLED" ? colors.danger : colors.warning
                }
              />
              <Text
                style={[
                  styles.unavailableTitle,
                  {
                    color:
                      roomStatus === "DISABLED"
                        ? colors.danger
                        : colors.warning,
                  },
                ]}
              >
                {roomStatus === "MAINTENANCE"
                  ? "Room under renovation"
                  : "Room temporarily disabled"}
              </Text>
            </View>
            <Text
              style={[styles.unavailableBody, { color: colors.textSecondary }]}
            >
              {room.statusNote?.trim() ||
                "This room cannot be requested right now. Check back later or choose another campus room."}
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.bookingCard,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.bookingHeader}>
              <Text style={[styles.bookingTitle, { color: colors.text }]}>
                {t("requestRoomTitle")}
              </Text>
              {!editingTime && !offerId ? (
                <AppButton
                  label={t("changeTime")}
                  variant="secondary"
                  size="sm"
                  onPress={() => setEditingTime(true)}
                />
              ) : null}
            </View>
            <Text style={[styles.helperText, { color: colors.textMuted }]}>
              {t("requestRoomHelper")}
            </Text>

            <Text style={[styles.stepLabel, { color: colors.primary }]}>
              1 · Booking time
            </Text>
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
              <View
                style={[
                  styles.timeSummary,
                  {
                    backgroundColor: colors.primarySurface,
                    borderWidth: 1,
                    borderColor: colors.primaryBorder,
                  },
                ]}
              >
                <Text style={[styles.timeValue, { color: colors.text }]}>
                  {toCampusLabel(startsAtIso)}
                </Text>
                <Text style={[styles.to, { color: colors.textSecondary }]}>
                  to {toCampusLabel(endsAtIso)}
                </Text>
              </View>
            )}
            {timeError ? <StatusMessage error={new Error(timeError)} /> : null}

            <Text style={[styles.stepLabel, { color: colors.primary }]}>
              2 · Booking details
            </Text>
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

            <Text style={[styles.stepLabel, { color: colors.primary }]}>
              3 · Permission document (required)
            </Text>
            <AppButton
              label={document ? t("changeDocument") : t("attachDocument")}
              variant="secondary"
              size="sm"
              onPress={() => void chooseDocument()}
            />
            {document ? (
              <View
                style={[
                  styles.fileChip,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Ionicons
                  name="document-text-outline"
                  size={16}
                  color={colors.primary}
                />
                <Text
                  numberOfLines={1}
                  style={[styles.fileName, { color: colors.text }]}
                >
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
            {!offerId && waitlist.data?.enabled && reservation.error instanceof ApiClientError &&
              reservation.error.code === "RESERVATION_CONFLICT" ? (
                <AppButton label="Join waitlist" variant="secondary" loading={join.isPending}
                  onPress={() => join.mutate({ roomId, startsAt: startsAtIso, endsAt: endsAtIso })} />
              ) : null}
            {reservation.error ? (
              <StatusMessage error={reservation.error} />
            ) : null}

            <AppButton
              label={t("reviewRequest")}
              disabled={
                !document || purpose.trim().length < 3 || !expectedAttendees
              }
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
            {(!document || purpose.trim().length < 3 || !expectedAttendees) ? (
              <Text style={[styles.helperText, { color: colors.textMuted }]}>
                {t("completeBeforeSubmit", {
                  missing: [
                    purpose.trim().length < 3 ? t("missingPurpose") : null,
                    !expectedAttendees ? t("missingAttendees") : null,
                    !document ? t("missingDocument") : null,
                  ]
                    .filter(Boolean)
                    .join(", "),
                })}
              </Text>
            ) : null}
            {reservation.error && startsAtIso && endsAtIso ? (
              <Alternatives
                input={{
                  roomId: room.id,
                  startsAt: startsAtIso,
                  endsAt: endsAtIso,
                  minCapacity: room.capacity,
                }}
                onSelect={(suggestion) =>
                  router.push({
                    pathname: "/(app)/room/[id]",
                    params: {
                      id: suggestion.room.id,
                      startsAt: suggestion.startsAt,
                      endsAt: suggestion.endsAt,
                    },
                  })
                }
              />
            ) : null}
          </View>
        )}

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {t("aboutRoom")}
          </Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            {room.description ?? "No description is available."}
          </Text>
          <Text style={[styles.label, { color: colors.textMuted }]}>
            {t("facilities")}
          </Text>
          <View
            style={styles.chips}
            accessible
            accessibilityLabel={`Facilities: ${room.facilities.map((facility) => facility.name).join(", ") || "none"}`}
          >
            {room.facilities.length ? (
              room.facilities.map((facility) => (
                <Text
                  key={facility.id}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: colors.surfaceMuted,
                      color: colors.textSecondary,
                    },
                  ]}
                >
                  {facility.name}
                </Text>
              ))
            ) : (
              <Text style={[styles.helperText, { color: colors.textMuted }]}>
                No facilities listed.
              </Text>
            )}
          </View>
          <View style={[styles.saveRow, { borderTopColor: colors.border }]}>
            {savedRooms.error ? (
              <StatusMessage error={savedRooms.error} />
            ) : null}
            {saveRoom.error ? <StatusMessage error={saveRoom.error} /> : null}
            <AppButton
              disabled={savedRooms.isLoading}
              label={isSaved ? t("viewSavedRooms") : t("saveRoom")}
              loading={saveRoom.isPending}
              onPress={() => void saveLocally()}
              variant="secondary"
              size="sm"
            />
            {!isAdmin ? (
              <AppButton
                label={t("reportIssue")}
                onPress={() =>
                  router.push({
                    pathname: "/(app)/facility-issues",
                    params: { roomId: room.id, roomName: room.name },
                  })
                }
                variant="secondary"
                size="sm"
              />
            ) : null}
          </View>
        </View>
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
  page: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  heroCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: "hidden",
  },
  heroMediaWrap: {
    height: 216,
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
    gap: Spacing.sm,
    marginBottom: 4,
  },
  heroBadgesLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    flexWrap: "wrap",
    flex: 1,
  },
  bookmarkBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  codeBadge: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.sm,
  },
  code: { ...Typography.overline },
  title: { ...Typography.headline },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 },
  location: { ...Typography.body },
  unavailableCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  unavailableHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  unavailableTitle: { ...Typography.title },
  unavailableBody: { ...Typography.body },
  bookingCard: {
    borderWidth: 1,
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
  bookingTitle: { ...Typography.title },
  helperText: { ...Typography.caption },
  stepLabel: { ...Typography.label },
  timeSummary: {
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: 2,
  },
  timeValue: { ...Typography.bodyStrong },
  to: { ...Typography.body },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radius.sm,
  },
  fileName: { flex: 1, ...Typography.caption },
  card: {
    borderWidth: 1,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    gap: Spacing.sm,
  },
  sectionTitle: { ...Typography.title },
  label: { ...Typography.label, marginTop: Spacing.xs },
  description: { ...Typography.body },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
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
    gap: Spacing.sm,
  },
});
