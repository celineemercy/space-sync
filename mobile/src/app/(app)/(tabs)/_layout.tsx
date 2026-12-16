import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect, Tabs } from "expo-router";
import { Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function TabsLayout() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  if (user?.role === "ADMIN") return <Redirect href="/(app)/admin" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { ...Typography.caption, fontSize: 11, lineHeight: 15, marginTop: 2 },
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 62 + insets.bottom,
          paddingTop: Spacing.sm,
          paddingBottom: Math.max(insets.bottom, Spacing.sm),
        },
      }}
    >
      <Tabs.Screen
        name="search"
        options={{
          title: "Find a room",
          tabBarLabel: "Search",
          tabBarAccessibilityLabel: "Search rooms",
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "search" : "search-outline"}
              size={size}
              color={String(color)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="saved"
        options={{
          title: "Saved Rooms",
          tabBarLabel: "Saved",
          tabBarAccessibilityLabel: "Saved rooms",
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "bookmark" : "bookmark-outline"}
              size={size}
              color={String(color)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="reservations"
        options={{
          title: "My Reservations",
          tabBarLabel: "Bookings",
          tabBarAccessibilityLabel: "My reservations",
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name={focused ? "calendar" : "calendar-outline"}
              size={size}
              color={String(color)}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarLabel: "Profile",
          tabBarAccessibilityLabel: "Profile and settings",
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons name={focused ? "person-circle" : "person-circle-outline"} size={size} color={String(color)} />
          ),
        }}
      />
    </Tabs>
  );
}
