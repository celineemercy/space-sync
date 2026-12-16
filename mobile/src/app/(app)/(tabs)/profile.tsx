import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut, isSigningOut } = useAuth();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut();
      setConfirmSignOut(false);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason
          : new Error("Could not sign out. Try again."),
      );
    }
  };

  const isAdmin = user?.role === "ADMIN";

  return (
    <View style={styles.page}>
      <AppHeader
        title="Profile"
        description="Account details and notification preferences"
      />
      <Screen bottomInset={false} contentContainerStyle={styles.content}>
        <View style={[styles.card, Shadows.card]}>
          <View style={styles.profileHeader}>
            <View style={styles.avatar}>
              <Ionicons
                name={isAdmin ? "shield-checkmark-outline" : "person-outline"}
                size={26}
                color={Colors.primary}
              />
            </View>
            <View style={styles.flex}>
              <Text style={styles.name}>
                {isAdmin ? "Administrator account" : "Student account"}
              </Text>
              <Text selectable style={styles.email}>
                {user?.email ?? "—"}
              </Text>
            </View>
          </View>
          <View style={styles.divider} />
          <View style={styles.metaRow}>
            <Text style={styles.label}>Role</Text>
            <View style={styles.rolePill}>
              <Text style={styles.roleText}>
                {isAdmin ? "Administrator" : "Student"}
              </Text>
            </View>
          </View>
        </View>

        <AppButton label="Laporan Saya" variant="secondary" onPress={() => router.push("/(app)/facility-issues")} />
        <DecisionPushControl />

        {error ? <StatusMessage error={error} /> : null}
        <AppButton
          label="Sign out"
          variant="danger"
          onPress={() => setConfirmSignOut(true)}
        />
      </Screen>
      <ConfirmationDialog
        visible={confirmSignOut}
        title="Sign out of space-sync?"
        description="You will need to sign in again to manage your reservations."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        loading={isSigningOut}
        error={error}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={() => void handleSignOut()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: Colors.background },
  content: { paddingTop: Spacing.md },
  card: {
    padding: Spacing.lg,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  profileHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  flex: { flex: 1, gap: 2 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.primarySurface,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { ...Typography.title, color: Colors.text },
  email: { ...Typography.body, color: Colors.textSecondary },
  divider: { height: 1, backgroundColor: Colors.border },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: { ...Typography.label, color: Colors.textMuted },
  rolePill: {
    backgroundColor: Colors.primarySurface,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  roleText: { ...Typography.caption, color: Colors.primary },
});
