import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

export default function PrivacyPolicyScreen() {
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
          LEGAL & DATA SAFETY
        </Text>
        <Text style={[styles.title, { color: colors.text }]}>
          Privacy Policy
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          space-sync is a campus room-booking and facility coordination
          application. This policy explains what personal data we collect, why
          we use it, how long we retain it, and how you can delete it.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          1. Information we collect
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          • Account data: your campus email address, hashed password, and
          optional profile details (full name and student ID).{"\n"}• Booking
          activity: room reservations, requested time slots, check-in/check-out
          timestamps, waitlist entries, and booking change requests.{"\n"}•
          Uploaded files: permission letters or images attached to booking
          requests, and optional photos attached to facility issue reports.
          EXIF location metadata is stripped from uploaded images on our server.
          {"\n"}• Device notification tokens: Expo push tokens (only when you
          enable notifications) to deliver booking approval, reminder, and
          waitlist alerts.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          2. How we use your data
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          We use your data strictly to authenticate your campus account, prevent
          double bookings, process room approvals with campus administrators,
          send booking/waitlist notifications, and resolve reported facility
          issues. We never sell your personal data or share it with third-party
          advertisers.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          3. Data retention & security
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          • All data is encrypted in transit over HTTPS/TLS.{"\n"}• Passwords
          are stored using Argon2id hashing and never stored in plaintext.{"\n"}
          • Facility issue photos are automatically purged after 30 days.{"\n"}•
          Completed booking permission documents are automatically purged after
          180 days.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          4. Your rights & account deletion
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          You may permanently delete your student account at any time from the
          Profile tab inside the app. Deletion immediately revokes active
          sessions, cancels upcoming bookings, deletes your uploaded files, and
          erases or irreversibly anonymizes your account record.
        </Text>

        <AppButton
          label="Account & data deletion instructions"
          variant="secondary"
          onPress={() => router.push("/delete-account")}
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
