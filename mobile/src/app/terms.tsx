import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

export default function TermsOfServiceScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <Screen contentContainerStyle={styles.content}>
      <View
        style={[
          styles.card,
          Shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.eyebrow, { color: colors.primary }]}>
          CAMPUS USAGE TERMS
        </Text>
        <Text style={[styles.title, { color: colors.text }]}>
          Terms of Service
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          By creating an account or booking campus facilities through
          space-sync, you agree to the following terms and campus reservation
          policies.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          1. Eligibility & account security
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Accounts are intended for authorized students, faculty, and campus
          administrators. You are responsible for keeping your password secure
          and for all reservations submitted under your account.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          2. Reservations, check-in & no-shows
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          • Reservations may require administrator approval and valid
          supporting documentation depending on room policy.{"\n"}• Confirmed
          bookings must be checked in during the active check-in window.
          Unclaimed bookings may be automatically released as no-shows so other
          students can use the room.{"\n"}• Please cancel early or check out
          when finished early to free space for waitlisted students.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          3. Acceptable use & moderation
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Do not submit forged documents, abusive reports, or automated bulk
          booking requests. Campus administrators may reject, modify, or cancel
          reservations for operational, safety, or maintenance needs.
        </Text>

        <AppButton
          label="Read Privacy Policy"
          variant="secondary"
          onPress={() => router.push("/privacy")}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: Spacing.lg },
  card: {
    padding: Spacing.xl,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  eyebrow: { ...Typography.overline },
  title: { ...Typography.headline },
  heading: { ...Typography.title, marginTop: Spacing.xs },
  body: { ...Typography.body },
});
