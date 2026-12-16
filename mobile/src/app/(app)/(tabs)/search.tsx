import { Alternatives } from "@/features/booking-tools/alternatives";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { DateTimeControls } from "@/components/date-time-controls";
import { RoomCard } from "@/components/room-card";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography,
} from "@/constants/theme";
import { useAvailabilitySearch, useRooms } from "@/features/rooms/queries";
import {
  combineDateAndTime,
  defaultSearchRange,
  isFutureStart,
  isValidRange,
  toCampusInstant,
} from "@/lib/date-time";
import type { AvailabilityInput, Room } from "@/types/domain";

export default function SearchScreen() {
  const router = useRouter();
  const [initial] = useState(defaultSearchRange);
  const [date, setDate] = useState(initial.date);
  const [startsAt, setStartsAt] = useState(initial.startsAt);
  const [endsAt, setEndsAt] = useState(initial.endsAt);
  const [capacity, setCapacity] = useState("");
  const [selectedFacilities, setSelectedFacilities] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [searchedInput, setSearchedInput] = useState<AvailabilityInput | null>(null,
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
      for (const facility of room.facilities) values.set(facility.id, facility.name);
    }
    return [...values]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [allRooms]);

  const applyDate = (nextDate: Date) => {
    clearSearch();
    setDate(nextDate);
    setStartsAt(combineDateAndTime(nextDate, startsAt));
    setEndsAt(combineDateAndTime(nextDate, endsAt));
  };

  const search = () => {
    const start = toCampusInstant(combineDateAndTime(date, startsAt));
    const end = toCampusInstant(combineDateAndTime(date, endsAt));
    if (!isValidRange(start, end)) {
      setValidationError("End time must be later than start time.");
      return;
    }
    if (!isFutureStart(start)) {
      setValidationError("Choose a start time in the future.");
      return;
    }
    if (start.getTime() > Date.now() + 30 * 86_400_000) {
      setValidationError("Choose a date within the next 30 days.");
      return;
    }
    if (end.getTime() - start.getTime() > 8 * 3_600_000) {
      setValidationError("Choose a period up to eight hours.");
      return;
    }
    const parsedCapacity = capacity ? Number(capacity) : undefined;
    if (
      parsedCapacity !== undefined &&
      (!Number.isInteger(parsedCapacity) ||
        parsedCapacity < 1 ||
        parsedCapacity > 10_000)
    ) {
      setValidationError("Capacity must be a whole number between 1 and 10,000.",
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

  const openRoom = (room: Room) => {
    const params: Record<string, string> = { id: room.id };
    if (searchedInput && availability.data && !availability.data.stale) {
      params.startsAt = searchedInput.startsAt;
      params.endsAt = searchedInput.endsAt;
      params.minCapacity = String(searchedInput.minCapacity ?? 1);
      params.facilityIds = (searchedInput.facilityIds ?? []).join(",");
    }
    router.push({ pathname: "/(app)/room/[id]", params });
  };

  const searchResult =
    searchedInput && !availability.isPending && !availability.error
      ? availability.data
      : null;
  const visibleRooms = searchedInput ? (searchResult?.rooms ?? []) : allRooms;
  const filterCount = Number(Boolean(capacity)) + selectedFacilities.length;

  return (
    <View style={styles.page}>
      <AppHeader
        title="Find a room"
        description="Search open campus spaces up to 30 days ahead"
        actionLabel="Scan QR"
        actionIcon="qr-code-outline"
        onAction={() => router.push("/(app)/scan")}
      />
      <Screen bottomInset={false} contentContainerStyle={styles.content}>
        {roomsQuery.data?.stale ? (
          <OfflineBanner updatedAt={roomsQuery.data.updatedAt} />
        ) : null}
        {searchResult?.stale ? (
          <>
            <OfflineBanner updatedAt={searchResult.updatedAt} />
            <Text style={styles.offlineNotice}>
              Availability may have changed. Reconnect and search again before booking.
            </Text>
          </>
        ) : null}

        <View style={[styles.panel, Shadows.card]}>
          <DateTimeControls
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
          />
          <Text style={styles.hint}>
            Up to 30 days ahead · maximum 8 hours per reservation
          </Text>

          {showFilters ? (
            <View style={styles.filtersBox}>
              <FormField
                label="Minimum capacity (optional)"
                value={capacity}
                onChangeText={(value) => {
                  clearSearch();
                  setCapacity(value);
                }}
                keyboardType="number-pad"
                placeholder="For example, 8"
              />
              {facilities.length ? (
                <View style={styles.filterGroup}>
                  <Text style={styles.filterLabel}>Facilities (optional)</Text>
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
                          style={[styles.chip, selected && styles.selectedChip]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              selected && styles.selectedChipText,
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
                  ? "Hide filters"
                  : filterCount
                    ? `Filters (${filterCount})`
                    : "Filters"
              }
              accessibilityLabel="Filters"
              variant="secondary"
              size="sm"
              onPress={() => setShowFilters((current) => !current)}
            />
            <AppButton
              label="Search availability"
              loading={availability.isPending}
              loadingLabel="Searching rooms..."
              onPress={search}
              style={styles.searchBtn}
            />
          </View>
        </View>

        {capacity || selectedFacilities.length ? (
          <View style={styles.appliedFilters}>
            <Text style={styles.filterLabel}>Applied filters</Text>
            <View style={styles.chips}>
              {capacity ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove capacity filter, ${capacity} seats`}
                  onPress={() => {
                    clearSearch();
                    setCapacity("");
                  }}
                  style={[styles.chip, styles.selectedChip]}
                >
                  <Text style={styles.selectedChipText}>{capacity}+ seats ×</Text>
                </Pressable>
              ) : null}
              {selectedFacilities.map((id) => {
                const facility = facilities.find((item) => item.id === id);
                return (
                  <Pressable
                    key={id}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${facility?.name ?? id} filter`}
                    onPress={() => {
                      clearSearch();
                      setSelectedFacilities((current) =>
                        current.filter((value) => value !== id),
                      );
                    }}
                    style={[styles.chip, styles.selectedChip]}
                  >
                    <Text style={styles.selectedChipText}>
                      {facility?.name ?? id} ×
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.resultsHeader}>
          <Text style={styles.sectionTitle}>
            {searchedInput ? "Available rooms" : "Campus rooms"}
          </Text>
          <View style={styles.countBadge}>
            <Text accessibilityLiveRegion="polite" style={styles.count}>
              {roomsQuery.isLoading || availability.isPending
                ? "…"
                : visibleRooms.length}
            </Text>
          </View>
        </View>

        {!searchedInput && roomsQuery.isLoading ? (
          <LoadingState label="Loading campus rooms..." />
        ) : !searchedInput && roomsQuery.error && !roomsQuery.data ? (
          <ErrorState
            error={roomsQuery.error}
            retrying={roomsQuery.isFetching}
            onRetry={() => void roomsQuery.refetch()}
          />
        ) : searchedInput && availability.isPending ? (
          <LoadingState label="Searching available rooms..." />
        ) : searchedInput && availability.error ? (
          <ErrorState
            error={availability.error}
            retrying={availability.isPending}
            onRetry={() => availability.mutate(searchedInput)}
          />
        ) : visibleRooms.length === 0 ? (
          <View style={[styles.empty, Shadows.subtle]}>
            <Text style={styles.emptyTitle}>No rooms found</Text>
            {searchedInput && !searchResult?.stale ? (
              <Alternatives
                key={JSON.stringify(searchedInput)}
                input={searchedInput}
                onSelect={(s) =>
                  router.push({
                    pathname: "/(app)/room/[id]",
                    params: {
                      id: s.room.id,
                      startsAt: s.startsAt,
                      endsAt: s.endsAt,
                      minCapacity: String(searchedInput.minCapacity ?? 1),
                      facilityIds: (searchedInput.facilityIds ?? []).join(","),
                    },
                  })
                }
              />
            ) : null}
            <Text style={styles.emptyText}>
              Try another time, a smaller capacity, or fewer facilities.
            </Text>
          </View>
        ) : (
          visibleRooms.map((room) => (
            <RoomCard
              key={room.id}
              room={room}
              interval={
                searchedInput && searchResult
                  ? `${startsAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}–${endsAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : undefined
              }
              onPress={() => openRoom(room)}
            />
          ))
        )}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  offlineNotice: { ...Typography.caption, color: Colors.warning },
  page: { flex: 1, backgroundColor: Colors.background },
  content: { paddingTop: Spacing.md },
  panel: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  filtersBox: {
    gap: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
  },
  searchBtn: { flex: 1 },
  sectionTitle: { ...Typography.title, color: Colors.text },
  appliedFilters: { gap: Spacing.sm },
  filterGroup: { gap: Spacing.sm },
  filterLabel: { ...Typography.label, color: Colors.textSecondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  chip: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  selectedChip: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primarySurface,
  },
  chipText: { ...Typography.caption, color: Colors.textSecondary },
  selectedChipText: { ...Typography.caption, color: Colors.primary },
  resultsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  countBadge: {
    minWidth: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primarySurface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  count: { ...Typography.label, color: Colors.primary },
  empty: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    gap: Spacing.sm,
  },
  emptyTitle: {
    color: Colors.text,
    textAlign: "center",
    ...Typography.title,
  },
  emptyText: {
    color: Colors.textMuted,
    textAlign: "center",
    ...Typography.body,
  },
  hint: { ...Typography.caption, color: Colors.textMuted },
});
