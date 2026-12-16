import { useMutation } from "@tanstack/react-query";

import { Text, View } from "react-native";

import { AppButton } from "@/components/ui/app-button";

import { StatusMessage } from "@/components/ui/status-message";

import { Colors, Spacing, Typography } from "@/constants/theme";

import { useAuth } from "@/providers/auth-provider";

import { toCampusLabel } from "@/lib/date-time";

import type { AvailabilityInput } from "@/types/domain";

import { bookingTools, type Suggestion } from "./repository";

export function Alternatives({
  input,
  onSelect,
}: {
  input: AvailabilityInput & { roomId?: string; reservationId?: string };
  onSelect: (suggestion: Suggestion) => void;
}) {
  const { accessToken } = useAuth();

  const query = useMutation({
    mutationFn: () => bookingTools.alternatives(input, accessToken),
  });

  return (
    <View style={{ gap: Spacing.sm }}>
      <AppButton
        label="Cari saran ruang / waktu alternatif"
        variant="secondary"
        loading={query.isPending}
        onPress={() => query.mutate()}
      />

      <Text style={{ ...Typography.caption, color: Colors.textSecondary }}>
        Hari yang sama · waktu alternatif 08.00–20.00 · slot diperiksa ulang
        saat dikirim.
      </Text>

      {query.error ? <StatusMessage error={query.error} /> : null}

      {query.data?.suggestions.length === 0 ? (
        <Text>
          Tidak ada alternatif yang sesuai. Coba ubah tanggal atau kebutuhan.
        </Text>
      ) : null}

      {query.data?.suggestions.map((s) => (
        <View
          key={`${s.room.id}:${s.startsAt}`}
          style={{
            padding: Spacing.md,
            gap: Spacing.sm,
            backgroundColor: Colors.surface,
            borderWidth: 1,
            borderColor: Colors.border,
            borderRadius: 12,
          }}
        >
          <Text style={{ ...Typography.bodyStrong, color: Colors.text }}>
            {s.room.code} · {s.room.name}
          </Text>

          <Text>
            {toCampusLabel(s.startsAt)} – {toCampusLabel(s.endsAt)}
          </Text>

          <Text>
            {s.kind === "ROOM"
              ? "Ruangan lain pada waktu yang sama"
              : "Waktu lain pada hari yang sama"}
          </Text>

          <AppButton label="Pilih alternatif" onPress={() => onSelect(s)} />
        </View>
      ))}
    </View>
  );
}
