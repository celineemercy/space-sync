import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { AppVersionFooter } from "@/components/ui/app-version-footer";
import { ChangePasswordCard } from "@/components/ui/change-password-card";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { LanguageSelector } from "@/components/ui/language-selector";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { authRepository } from "@/features/auth/repository";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export default function ProfileScreen() {
  const router = useRouter();
  const { user, accessToken, signOut, isSigningOut } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [studentId, setStudentId] = useState(user?.studentId ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<Error | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState<Error | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const isAdmin = user?.role === "ADMIN";

  useEffect(() => {
    if (!user || isAdmin || typeof authRepository.getProfile !== "function") {
      return;
    }
    let active = true;
    void authRepository
      .getProfile(accessToken)
      .then((profile) => {
        if (!active || !profile) return;
        setFullName(profile.fullName ?? "");
        setStudentId(profile.studentId ?? "");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, isAdmin, accessToken]);

  const handleSaveProfile = async () => {
    setProfileError(null);
    setSavingProfile(true);
    try {
      const updated = await authRepository.updateProfile(
        { fullName, studentId },
        accessToken,
      );
      setFullName(updated.fullName ?? "");
      setStudentId(updated.studentId ?? "");
      showToast("Profile updated.", "success");
    } catch (reason) {
      setProfileError(
        reason instanceof Error
          ? reason
          : new Error("Could not update profile. Try again."),
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      setDeleteError(new Error(t("enterCurrentPassword")));
      return;
    }
    setDeleteError(null);
    setIsDeleting(true);
    try {
      await authRepository.deleteAccount(deletePassword, accessToken);
      setConfirmDelete(false);
      setDeletePassword("");
      await signOut();
    } catch (reason) {
      setDeleteError(
        reason instanceof Error
          ? reason
          : new Error("Could not delete account. Try again."),
      );
    } finally {
      setIsDeleting(false);
    }
  };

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

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <AppHeader
        title={t("profileTitle")}
        description={t("profileDescription")}
      />
      <Screen bottomInset={false} contentContainerStyle={styles.content}>
        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.profileHeader}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: colors.primarySurface },
              ]}
            >
              <Ionicons
                name={isAdmin ? "shield-checkmark-outline" : "person-outline"}
                size={26}
                color={colors.primary}
              />
            </View>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: colors.text }]}>
                {isAdmin ? t("adminAccount") : t("studentAccount")}
              </Text>
              <Text
                selectable
                style={[styles.email, { color: colors.textSecondary }]}
              >
                {user?.email ?? "—"}
              </Text>
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.metaRow}>
            <Text style={[styles.label, { color: colors.textMuted }]}>
              {t("roleLabel")}
            </Text>
            <View
              style={[
                styles.rolePill,
                { backgroundColor: colors.primarySurface },
              ]}
            >
              <Text style={[styles.roleText, { color: colors.primary }]}>
                {isAdmin ? t("adminRole") : t("studentRole")}
              </Text>
            </View>
          </View>
        </View>

        <ThemeSelector />

        <LanguageSelector />

        <DecisionPushControl />

        {!isAdmin ? (
          <AppButton
            label={t("myReports")}
            variant="secondary"
            onPress={() => router.push("/(app)/facility-issues")}
          />
        ) : null}

        {!isAdmin ? (
          <View
            style={[
              styles.card,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.name, { color: colors.text }]}>
              Student details
            </Text>
            <FormField
              label="Full name"
              value={fullName}
              onChangeText={(value) => {
                setProfileError(null);
                setFullName(value);
              }}
              placeholder="e.g. Budi Santoso"
            />
            <FormField
              label="Student ID (NIM)"
              value={studentId}
              onChangeText={(value) => {
                setProfileError(null);
                setStudentId(value);
              }}
              placeholder="e.g. 240123456"
            />
            {profileError ? <StatusMessage error={profileError} /> : null}
            <AppButton
              label="Save profile"
              variant="secondary"
              loading={savingProfile}
              onPress={() => void handleSaveProfile()}
            />
          </View>
        ) : null}

        <ChangePasswordCard />

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.name, { color: colors.text }]}>
            Legal & privacy
          </Text>
          <AppButton
            label="Privacy Policy"
            variant="secondary"
            onPress={() => router.push("/privacy")}
          />
          <AppButton
            label="Terms of Service"
            variant="secondary"
            onPress={() => router.push("/terms")}
          />
        </View>

        {error ? <StatusMessage error={error} /> : null}
        <AppButton
          label={t("signOut")}
          variant="danger"
          onPress={() => setConfirmSignOut(true)}
        />
        {!isAdmin ? (
          <View
            style={[
              styles.card,
              Shadows.card,
              {
                backgroundColor: colors.surface,
                borderColor: colors.dangerBorder,
              },
            ]}
          >
            <Text style={[styles.name, { color: colors.danger }]}>
              Delete account
            </Text>
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              Permanently remove your student account, active bookings, sessions,
              and uploaded documents.
            </Text>
            <FormField
              label="Password to confirm deletion"
              value={deletePassword}
              onChangeText={(value) => {
                setDeleteError(null);
                setDeletePassword(value);
              }}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            {deleteError ? <StatusMessage error={deleteError} /> : null}
            <AppButton
              label="Delete account permanently"
              variant="danger"
              disabled={!deletePassword || isDeleting}
              loading={isDeleting}
              onPress={() => setConfirmDelete(true)}
            />
          </View>
        ) : null}
        <AppVersionFooter />
      </Screen>
      <ConfirmationDialog
        visible={confirmSignOut}
        title={t("signOutTitle")}
        description={t("signOutDescription")}
        confirmLabel={t("signOut")}
        cancelLabel={t("staySignedIn")}
        tone="danger"
        loading={isSigningOut}
        error={error}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={() => void handleSignOut()}
      />
      <ConfirmationDialog
        visible={confirmDelete}
        title="Delete your account permanently?"
        description="This cancels upcoming bookings, deletes your uploaded documents, and permanently removes your personal account. This cannot be undone."
        confirmLabel="Delete account"
        cancelLabel={t("staySignedIn")}
        tone="danger"
        loading={isDeleting}
        error={deleteError}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void handleDeleteAccount()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingTop: Spacing.md },
  card: {
    padding: Spacing.lg,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  profileHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  flex: { flex: 1, gap: 2 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { ...Typography.title },
  email: { ...Typography.body },
  hint: { ...Typography.caption },
  divider: { height: 1 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: { ...Typography.label },
  rolePill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  roleText: { ...Typography.caption },
});
