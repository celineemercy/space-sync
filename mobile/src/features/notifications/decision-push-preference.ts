import * as SecureStore from "expo-secure-store";

const key = (userId: string) => `space-sync.decision-push.${userId}`;

export async function decisionPushOptedIn(userId: string): Promise<boolean> {
  return (await SecureStore.getItemAsync(key(userId))) === "yes";
}

export async function setDecisionPushOptIn(userId: string, enabled: boolean): Promise<void> {
  if (enabled) await SecureStore.setItemAsync(key(userId), "yes");
  else await SecureStore.deleteItemAsync(key(userId));
}
