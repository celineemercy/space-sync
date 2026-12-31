import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { DateTimeControls } from "@/components/date-time-controls";
import { RoomCard } from "@/components/room-card";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { FormField } from "@/components/ui/form-field";
import { RoomCardSkeletonList } from "@/components/ui/skeleton";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { Alternatives } from "@/features/booking-tools/alternatives";
import { bookingError } from "@/features/reservations/booking-error";
import { useBookingContext } from "@/features/rooms/booking-context";
import { useAvailabilitySearch, useRooms } from "@/features/rooms/queries";
import {
  defaultSearchRange,
  isFutureStart,
  isValidRange,
  toCampusInstant,
} from "@/lib/date-time";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import type { AvailabilityInput, Room } from "@/types/domain";

export default function SearchScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useI18n();
  const bookingContext = useBookingContext();
  const timeZone = bookingContext.data;
  const initial = useMemo(() => defaultSearchRange(new Date(), timeZone), [timeZone]);
  const [dateInput, setDate] = useState<Date>();
  const [startInput, setStartsAt] = useState<Date>();
  const [endInput, setEndsAt] = useState<Date>();
  const date = dateInput ?? initial.date;
  const startsAt = startInput ?? initial.startsAt;
  const endsAt = endInput ?? initial.endsAt;
  const [queryText, setQueryText] = useState("");
  const [capacity, setCapacity] = useState("");
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [searchedInput, setSearchedInput] = useState<AvailabilityInput | null>(
    null,
  );
  const roomsQuery = useRooms();
  const availability = useAvailabilitySearch();

  const clearSearch = () => {
    setSearchedInput(null);
    setValidationError(null);
    availability.reset();
  };

  const allRooms = useMemo(
    () => roomsQuery.data?.rooms ?? [],
    [roomsQuery.data?.rooms],
  );
  const facilities = useMemo(() => {
    const values = new Map<string, string>();
    for (const room of allRooms) {
      for (const facility of room.facilities)
        values.set(facility.id, facility.name);
    }
    return [...values]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allRooms]);

  const applyDate = (nextDate: Date) => {
    clearSearch();
    setDate(nextDate);
  };

  const search = () => {
    if (!timeZone) return;
    const start = toCampusInstant(date, timeZone, startsAt);
    const end = toCampusInstant(date, timeZone, endsAt);
    if (!Number.isFinite(+start) || !Number.isFinite(+end)) {
      setValidationError(t("clockChange"));
      return;
    }
    if (!isValidRange(start, end)) {
      setValidationError(t("invalidTimeOrder"));
      return;
    }
    if (!isFutureStart(start)) {
      setValidationError(t("futureStart"));
      return;
    }
    if (start.getTime() > Date.now() + 30 * 86_400_000) {
      setValidationError(t("bookingHorizon"));
      return;
    }
    if (end.getTime() - start.getTime() > 8 * 3_600_000) {
      setValidationError(t("searchDuration"));
      return;
    }
    const parsedCapacity = capacity ? Number(capacity) : undefined;
    if (
      parsedCapacity !== undefined &&
      (!Number.isInteger(parsedCapacity) ||
        parsedCapacity < 1 ||
        parsedCapacity > 10_000)
    ) {
      setValidationError(
        t("invalidCapacity"),
      );
      return;
    }
    setValidationError(null);
    const input: AvailabilityInput = {
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      minCapacity: parsedCapacity,
      facilityIds: selectedFacilities,
    };
    setSearchedInput(input);
    availability.mutate(input);
  };

  const searchNextHour = () => {
    if (!timeZone) return;
    const now = Date.now();
    const roundedStartMs = Math.ceil((now + 5 * 60_000) / (15 * 60_000)) * (15 * 60_000);
    const start = new Date(roundedStartMs);
    const end = new Date(roundedStartMs + 60 * 60_000);
    setDate(start);
    setStartsAt(start);
    setEndsAt(end);
    setValidationError(null);
    const parsedCapacity = capacity ? Number(capacity) : undefined;
    const input: AvailabilityInput = {
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      minCapacity:
        parsedCapacity && Number.isInteger(parsedCapacity) && parsedCapacity > 0
          ? parsedCapacity
          : undefined,
      facilityIds: selectedFacilities,
    };
    setSearchedInput(input);
    availability.mutate(input);
  };

  const openRoom = (room: Room) => {
    const params: Record<string, string> = { id: room.id };
    if (searchedInput && availability.data && !availability.data.stale) {
      params.startsAt = searchedInput.startsAt;
      params.endsAt = searchedInput.endsAt;
    }
    router.push({ pathname: "/(app)/room/[id]", params });
  };

  const handleRefresh = () => {
    void roomsQuery.refetch();
    void bookingContext.refetch();
    if (searchedInput) {
      availability.mutate(searchedInput);
    }
  };

  const searchResult =
    searchedInput && !availability.isPending && !availability.error
      ? availability.data
      : null;
  const baseRooms = searchedInput ? (searchResult?.rooms ?? []) : allRooms;
  const normalizedQuery = queryText.trim().toLowerCase();
  const visibleRooms = normalizedQuery
    ? baseRooms.filter((room) =>
        [room.code, room.name, room.location].some((field) =>
          field.toLowerCase().includes(normalizedQuery),
        ),
      )
    : baseRooms;
  const filterCount = Number(Boolean(capacity)) + selectedFacilities.length;

  const isRefreshing =
    (roomsQuery.isFetching && !roomsQuery.isLoading) ||
    availability.isPending;
  const showRoomList =
    !(!searchedInput && roomsQuery.isLoading) &&
    !(!searchedInput && roomsQuery.error && !roomsQuery.data) &&
    !(searchedInput && availability.isPending) &&
    !(searchedInput && availability.error);
  const slotInterval =
    searchedInput && searchResult
      ? `${String(startsAt.getHours()).padStart(2, "0")}:${String(startsAt.getMinutes()).padStart(2, "0")}–${String(endsAt.getHours()).padStart(2, "0")}:${String(endsAt.getMinutes()).padStart(2, "0")}`
      : undefined;

  const listHeader = (
    <View style={styles.headerContent}>
        {roomsQuery.data?.stale ? (
          <OfflineBanner updatedAt={roomsQuery.data.updatedAt} />
        ) : null}
        {searchResult?.stale ? (
          <>
            <OfflineBanner updatedAt={searchResult.updatedAt} />
            <Text style={[styles.offlineNotice, { color: colors.warning }]}>
              {t("staleAvailability")}
            </Text>
          </>
        ) : null}

        <View
          style={[
            styles.searchBar,
            Shadows.subtle,
            {
              backgroundColor: colors.surface,
              borderColor: colors.borderStrong,
            },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            accessibilityLabel={t("roomSearchLabel")}
            placeholder={t("searchPlaceholder")}
            placeholderTextColor={colors.textMuted}
            value={queryText}
            onChangeText={setQueryText}
            style={[styles.searchInput, { color: colors.text }]}
          />
          {queryText ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("clearRoomSearch")}
              onPress={() => setQueryText("")}
              style={styles.clearBtn}
            >
              <Ionicons
                name="close-circle"
                size={18}
                color={colors.textMuted}
              />
            </Pressable>
          ) : null}
        </View>

        <View
          style={[
            styles.panel,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {timeZone ? <DateTimeControls
            timeZone={timeZone}
            date={date}
            startsAt={startsAt}
            endsAt={endsAt}
            onDateChange={applyDate}
            onStartChange={(value) => {
              clearSearch();
              setStartsAt(value);
            }}
            onEndChange={(value) => {
              clearSearch();
              setEndsAt(value);
            }}
          /> : bookingContext.error ? (
            <ErrorState error={new Error(t("campusTimeUnavailable"))} retrying={bookingContext.isFetching} onRetry={() => void bookingContext.refetch()} />
          ) : <LoadingState label={t("loadingCampusTime")} />}
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {t("searchWindowHint")}
          </Text>
          {timeZone ? (
            <Pressable
              accessibilityRole="button"
              onPress={searchNextHour}
              style={[
                styles.quickChip,
                {
                  backgroundColor: colors.primarySurface,
                  borderColor: colors.primary,
                },
              ]}
            >
              <Ionicons name="flash-outline" size={14} color={colors.primary} />
              <Text style={[styles.quickChipText, { color: colors.primary }]}>
                Available next hour
              </Text>
            </Pressable>
          ) : null}

          {showFilters ? (
            <View
              style={[styles.filtersBox, { borderTopColor: colors.border }]}
            >
              <FormField
                label={t("minCapacityLabel")}
                value={capacity}
                onChangeText={(value) => {
                  clearSearch();
                  setCapacity(value);
                }}
                keyboardType="number-pad"
                placeholder={t("minCapacityPlaceholder")}
              />
              {facilities.length ? (
                <View style={styles.filterGroup}>
                  <Text
                    style={[
                      styles.filterLabel,
                      { color: colors.textSecondary },
                    ]}
                  >
                    {t("facilitiesOptional")}
                  </Text>
                  <View style={styles.chips}>
                    {facilities.map((facility) => {
                      const selected = selectedFacilities.includes(facility.id);
                      return (
                        <Pressable
                          key={facility.id}
                          accessibilityRole="checkbox"
                          accessibilityLabel={facility.name}
                          accessibilityState={{ checked: selected }}
                          onPress={() => {
                            clearSearch();
                            setSelectedFacilities((current) =>
                              selected
                                ? current.filter((id) => id !== facility.id)
                                : [...current, facility.id],
                            );
                          }}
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
                            {facility.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {validationError ? (
            <StatusMessage error={new Error(validationError)} />
          ) : null}

          <View style={styles.actionRow}>
            <AppButton
              label={
                showFilters
                  ? t("hideFiltersButton")
                  : filterCount
                    ? t("filtersCountButton", { count: filterCount })
                    : t("filtersButton")
              }
              accessibilityLabel={t("roomFiltersLabel")}
              variant="secondary"
              size="sm"
              onPress={() => setShowFilters((current) => !current)}
            />
            <AppButton
              label={t("searchAvailability")}
              disabled={!timeZone}
              loading={availability.isPending}
              loadingLabel={t("searchingRooms")}
              onPress={search}
              style={styles.searchBtn}
            />
          </View>
        </View>

        {capacity || selectedFacilities.length ? (
          <View style={styles.appliedFilters}>
            <Text style={[styles.filterLabel, { color: colors.textSecondary }]}>
              {t("appliedFilters")}
            </Text>
            <View style={styles.chips}>
              {capacity ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("removeCapacityFilter", { count: capacity })}
                  onPress={() => {
                    clearSearch();
                    setCapacity("");
                  }}
                  style={[
                    styles.chip,
                    {
                      borderColor: colors.primary,
                      backgroundColor: colors.primarySurface,
                    },
                  ]}
                >
                  <Text style={[styles.chipText, { color: colors.primary }]}>
                    {capacity}+ seats ×
                  </Text>
                </Pressable>
              ) : null}
              {selectedFacilities.map((id) => {
                const facility = facilities.find((item) => item.id === id);
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityLabel={t("removeFacilityFilter", { facility: facility?.name ?? id })}
                    onPress={() => {
                      clearSearch();
                      setSelectedFacilities((current) =>
                        current.filter((value) => value !== id),
                      );
                    }}
                    style={[
                      styles.chip,
                      {
                        borderColor: colors.primary,
                        backgroundColor: colors.primarySurface,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: colors.primary }]}>
                      {facility?.name ?? id} ×
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.resultsHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {searchedInput ? t("availableRooms") : t("campusRooms")}
          </Text>
          <View
            style={[
              styles.countBadge,
              { backgroundColor: colors.primarySurface },
            ]}
          >
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.count, { color: colors.primary }]}
            >
              {roomsQuery.isLoading || availability.isPending
                ? "…"
                : visibleRooms.length}
            </Text>
          </View>
        </View>
    </View>
  );

  const listEmpty = !searchedInput && roomsQuery.isLoading ? (
    <RoomCardSkeletonList label={t("roomSearchLoading")} />
  ) : !searchedInput && roomsQuery.error && !roomsQuery.data ? (
    <ErrorState
      error={bookingError(roomsQuery.error, t)}
      retrying={roomsQuery.isFetching}
      onRetry={() => void roomsQuery.refetch()}
    />
  ) : searchedInput && availability.isPending ? (
    <RoomCardSkeletonList label={t("availabilitySearchLoading")} />
  ) : searchedInput && availability.error ? (
    <ErrorState
      error={bookingError(availability.error, t)}
      retrying={availability.isPending}
      onRetry={() => availability.mutate(searchedInput)}
    />
  ) : (
    <View
      style={[
        styles.empty,
        Shadows.subtle,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.emptyTitle, { color: colors.text }]}>
        {t("noRoomsFound")}
      </Text>
      <Text style={[styles.emptyText, { color: colors.textMuted }]}>
        {t("noRoomsHint")}
      </Text>
      {searchedInput ? (
        <View style={{ marginTop: Spacing.sm, width: "100%" }}>
          <Alternatives
            timeZone={timeZone}
            input={searchedInput}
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
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <AppHeader
        title={t("searchTitle")}
        description={t("searchDescription")}
        actionLabel={t("scanQr")}
        actionIcon="qr-code-outline"
        onAction={() => router.push("/(app)/scan")}
      />
      <FlatList
        data={showRoomList ? visibleRooms : []}
        keyExtractor={(room) => room.id}
        renderItem={({ item: room }) => (
          <RoomCard
            room={room}
            interval={slotInterval}
            onPress={() => openRoom(room)}
          />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  offlineNotice: { ...Typography.caption },
  page: { flex: 1 },
  content: { paddingTop: Spacing.md },
  headerContent: { gap: Spacing.md, marginBottom: Spacing.md },
  listContent: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  separator: { height: Spacing.md },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 46,
  },
  searchInput: { flex: 1, ...Typography.body },
  clearBtn: { padding: 4 },
  panel: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  filtersBox: {
    gap: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  searchBtn: { flex: 1 },
  sectionTitle: { ...Typography.title },
  appliedFilters: { gap: Spacing.sm },
  filterGroup: { gap: Spacing.sm },
  filterLabel: { ...Typography.label },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  chipText: { ...Typography.caption },
  resultsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  countBadge: {
    minWidth: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  count: { ...Typography.label },
  empty: {
    borderWidth: 1,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    gap: Spacing.sm,
  },
  emptyTitle: {
    textAlign: "center",
    ...Typography.title,
  },
  emptyText: {
    textAlign: "center",
    ...Typography.body,
  },
  hint: { ...Typography.caption },
  quickChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  quickChipText: { ...Typography.caption },
});
