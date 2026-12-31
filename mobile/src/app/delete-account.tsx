import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

export default function DeleteAccountInfoScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { isAuthenticated, user } = useAuth();

  return (
    <Screen contentContainerStyle={styles.content}>
      <View
        style={[
          styles.card,
          Shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.eyebrow, { color: colors.danger }]}>
          ACCOUNT & DATA DELETION
        </Text>
        <Text style={[styles.title, { color: colors.text }]}>
          Delete your space-sync account
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          Students can permanently delete their space-sync account directly inside
          the mobile or web app at any time.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          How to delete your account
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          1. Sign in to space-sync with your student email and password.{"\n"}
          2. Open the Profile tab.{"\n"}
          3. Scroll to Delete account, enter your current password, and confirm
          permanent deletion.
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          What data is deleted immediately
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          • Your email address, password credentials, active web/mobile sessions,
          refresh tokens, and push notification token.{"\n"}
          • Your uploaded permission letters and facility issue photos.{"\n"}
          • Your waitlist entries, notification inbox, and upcoming active
          reservations (cancelled immediately so rooms are freed).
        </Text>

        <Text style={[styles.heading, { color: colors.text }]}>
          What data is anonymized for campus records
        </Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          If your account has past room booking or facility report records, your
          personal email and credentials are permanently erased and replaced with
          an anonymous non-identifying placeholder so campus room-utilization
          logs remain intact. Accounts with no prior bookings are completely
          removed from the database.
        </Text>

        <AppButton
          label={
            isAuthenticated && user?.role === "STUDENT"
              ? "Go to Profile to delete account"
              : "Sign in to manage your account"
          }
          onPress={() =>
            router.replace(
              isAuthenticated && user?.role === "STUDENT"
                ? "/(app)/(tabs)/profile"
                : "/(auth)/login",
            )
          }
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
