import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { useState } from "react";
import { Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { AppButton } from "@/components/ui/app-button";
import { StatusMessage } from "@/components/ui/status-message";
import { DateTimeControls } from "@/components/date-time-controls";
import { useReservation } from "@/features/reservations/queries";
import { useRooms } from "@/features/rooms/queries";
import { bookingTools, type Upload } from "@/features/booking-tools/repository";
import { Alternatives } from "@/features/booking-tools/alternatives";
import { reservationDocumentMime } from "@/features/reservations/document";
import { reservationsRepository } from "@/features/reservations/repository";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import {
  fromCampusInstant,
  toCampusInstant,
  combineDateAndTime,
  toCampusLabel,
} from "@/lib/date-time";
import { Spacing, Typography } from "@/constants/theme";
import type { Reservation } from "@/types/domain";
export default function ChangeReservationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const query = useReservation(id);
  return (
    <Screen>
      {query.data?.reservation && !query.data.stale ? (
        <ChangeForm
          key={`${id}:${query.data.reservation.startsAt}:${query.data.reservation.room.id}`}
          reservation={query.data.reservation}
        />
      ) : (
        <>
          <Text style={{ ...Typography.body, color: colors.textSecondary }}>
            Hubungkan ke internet untuk memuat reservasi terbaru.
          </Text>
          {query.error ? <StatusMessage error={query.error} /> : null}
          <AppButton label="Muat ulang" onPress={() => void query.refetch()} />
        </>
      )}
    </Screen>
  );
}
function ChangeForm({ reservation: r }: { reservation: Reservation }) {
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const client = useQueryClient();
  const router = useRouter();
  const rooms = useRooms();
  const [roomId, setRoomId] = useState(r.room.id);
  const [date, setDate] = useState(() =>
    fromCampusInstant(new Date(r.startsAt)),
  );
  const [start, setStart] = useState(date);
  const [end, setEnd] = useState(() => fromCampusInstant(new Date(r.endsAt)));
  const [facilityIds, setFacilityIds] = useState<string[]>([]);
  const [document, setDocument] = useState<Upload>();
  const [error, setError] = useState<Error | null>(null);
  const startsAt = toCampusInstant(
    combineDateAndTime(date, start),
  ).toISOString();
  const endsAt = toCampusInstant(combineDateAndTime(date, end)).toISOString();
  const mutation = useMutation({
    mutationFn: () => {
      if (!document) throw new Error("Dokumen izin baru wajib diunggah.");
      return bookingTools.submitChange(
        r.id,
        { roomId, startsAt, endsAt, facilityIds, document },
        accessToken,
      );
    },
    onSuccess: async (result) => {
      if (user)
        await reservationsRepository
          .mergeCache(user.id, [result])
          .catch(() => undefined);
      await Promise.all([
        client.invalidateQueries({ queryKey: ["reservations"] }),
        client.invalidateQueries({ queryKey: ["reservation-changes"] }),
        client.invalidateQueries({ queryKey: ["room-schedule"] }),
      ]);
      router.back();
    },
  });
  const [now] = useState(() => Date.now());
  const eligible =
    ["PENDING", "CONFIRMED"].includes(r.status) &&
    !r.checkedInAt &&
    Date.parse(r.startsAt) > now;
  const pick = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        multiple: false,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      setDocument({ ...asset, mimeType: reservationDocumentMime(asset) });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e : new Error("Gagal membuka dokumen."));
    }
  };
  const facilities = [
    ...new Map(
      (rooms.data?.rooms ?? [])
        .flatMap((room) => room.facilities)
        .map((f) => [f.id, f]),
    ).values(),
  ];
  return (
    <View style={{ gap: Spacing.md }}>
      <Text style={{ ...Typography.headline, color: colors.text }}>
        Ubah reservasi
      </Text>
      <Text style={{ ...Typography.body, color: colors.textSecondary }}>
        Semula: {r.room.code} · {toCampusLabel(r.startsAt)} –{" "}
        {toCampusLabel(r.endsAt)}
      </Text>
      <Text style={{ ...Typography.caption, color: colors.textMuted }}>
        {r.status === "PENDING"
          ? "Pengajuan akan diperbarui dan tetap menunggu persetujuan. Masa tunggu tidak diperpanjang."
          : "Reservasi lama tetap berlaku sampai admin menyetujui. Slot tujuan tetap terbuka."}
      </Text>
      <DateTimeControls
        date={date}
        startsAt={start}
        endsAt={end}
        onDateChange={setDate}
        onStartChange={setStart}
        onEndChange={setEnd}
      />
      <Text style={{ ...Typography.bodyStrong, color: colors.text }}>Fasilitas yang diperlukan</Text>
      {facilities.map((f) => (
        <AppButton
          key={f.id}
          label={`${facilityIds.includes(f.id) ? "Dipilih: " : ""}${f.name}`}
          variant="secondary"
          onPress={() =>
            setFacilityIds((ids) =>
              ids.includes(f.id)
                ? ids.filter((id) => id !== f.id)
                : [...ids, f.id],
            )
          }
        />
      ))}
      <Text style={{ ...Typography.bodyStrong, color: colors.text }}>
        Pilih ruangan · minimal {r.expectedAttendees ?? 1} peserta
      </Text>
      {rooms.error ? <StatusMessage error={rooms.error} /> : null}
      {(rooms.data?.rooms ?? [])
        .filter(
          (room) =>
            (room.status ?? "ACTIVE") === "ACTIVE" &&
            room.capacity >= (r.expectedAttendees ?? 1) &&
            facilityIds.every((id) => room.facilities.some((f) => f.id === id)),
        )
        .map((room) => (
          <AppButton
            key={room.id}
            label={`${roomId === room.id ? "Dipilih: " : ""}${room.code} · ${room.name}`}
            variant="secondary"
            onPress={() => setRoomId(room.id)}
          />
        ))}
      <Alternatives
        key={`${roomId}:${startsAt}:${endsAt}:${facilityIds.join()}`}
        input={{
          roomId,
          startsAt,
          endsAt,
          reservationId: r.id,
          minCapacity: r.expectedAttendees ?? 1,
          facilityIds,
        }}
        onSelect={(s) => {
          setRoomId(s.room.id);
          const value = fromCampusInstant(new Date(s.startsAt));
          setDate(value);
          setStart(value);
          setEnd(fromCampusInstant(new Date(s.endsAt)));
        }}
      />
      <Text style={{ ...Typography.body, color: colors.textSecondary }}>
        Usulan:{" "}
        {(rooms.data?.rooms ?? []).find((room) => room.id === roomId)?.code ??
          r.room.code}{" "}
        · {toCampusLabel(startsAt)} – {toCampusLabel(endsAt)}
      </Text>
      <AppButton
        label={
          document
            ? `Dokumen baru: ${document.name}`
            : "Unggah dokumen izin baru (wajib)"
        }
        variant="secondary"
        onPress={() => void pick()}
      />
      <Text style={{ ...Typography.caption, color: colors.textMuted }}>PDF, JPG, PNG · maksimum 10 MB.</Text>
      {error || mutation.error ? (
        <StatusMessage error={error ?? mutation.error!} />
      ) : null}
      {!eligible ? <Text style={{ ...Typography.body, color: colors.danger }}>Reservasi ini sudah tidak dapat diubah.</Text> : null}
      <AppButton
        label={
          r.status === "PENDING"
            ? "Simpan perubahan pengajuan"
            : "Ajukan perubahan ke admin"
        }
        disabled={!eligible || !document}
        loading={mutation.isPending}
        onPress={() => mutation.mutate()}
      />
    </View>
  );
}
