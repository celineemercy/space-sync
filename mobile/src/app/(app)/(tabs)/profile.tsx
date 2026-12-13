import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppHeader } from "@/components/ui/app-header";
import { AppButton } from "@/components/ui/app-button";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";

export default function ProfileScreen() {
  const { user, signOut, isSigningOut } = useAuth();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut();
      setConfirmSignOut(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error("Could not sign out. Try again."));
    }
  };

  return (
    <View style={styles.page}>
      <AppHeader title="Your profile" description="Your account and preferences in one place." />
      <Screen bottomInset={false}>
        <Text style={styles.eyebrow}>ACCOUNT</Text>
        <View style={styles.card}>
          <View style={styles.avatar}><Ionicons name="person-outline" size={28} color={Colors.primary} /></View>
          <Text style={styles.name}>Student account</Text>
          <Text style={styles.label}>Email</Text>
          <Text selectable style={styles.value}>{user?.email ?? "—"}</Text>
          <Text style={styles.label}>Role</Text>
          <Text style={styles.value}>{user?.role === "ADMIN" ? "Administrator" : "Student"}</Text>
        </View>
        <Text style={styles.eyebrow}>PREFERENCES</Text>
        <DecisionPushControl />
        {error ? <StatusMessage error={error} /> : null}
        <AppButton label="Sign out" variant="secondary" onPress={() => setConfirmSignOut(true)} />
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
  eyebrow: { ...Typography.overline, color: Colors.accent },
  card: { padding: Spacing.xl, gap: Spacing.sm, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.successSurface, alignItems: "center", justifyContent: "center", marginBottom: Spacing.sm },
  name: { ...Typography.title, color: Colors.text, marginBottom: Spacing.sm },
  label: { ...Typography.label, color: Colors.textMuted },
  value: { ...Typography.bodyStrong, color: Colors.text, marginBottom: Spacing.sm },
});
