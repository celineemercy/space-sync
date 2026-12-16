import { Text } from "react-native";
import { Screen } from "@/components/ui/screen";
import { ChangeList } from "@/features/booking-tools/change-list";
import { useAuth } from "@/providers/auth-provider";
export default function AdminChangesScreen() {
  const { user } = useAuth();
  return (
    <Screen>
      {user?.role === "ADMIN" ? (
        <ChangeList />
      ) : (
        <Text>Akses admin diperlukan.</Text>
      )}
    </Screen>
  );
}
