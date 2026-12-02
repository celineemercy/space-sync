import * as SecureStore from "expo-secure-store";
import { decisionPushOptedIn, setDecisionPushOptIn } from "./decision-push-preference";

const secureStore = jest.mocked(SecureStore);
beforeEach(() => jest.clearAllMocks());

it("keeps each student's decision alert choice in a separate key", async () => {
  await setDecisionPushOptIn("student-a", true);
  expect(secureStore.setItemAsync).toHaveBeenCalledWith("space-sync.decision-push.student-a", "yes");
  await setDecisionPushOptIn("student-b", false);
  expect(secureStore.deleteItemAsync).toHaveBeenCalledWith("space-sync.decision-push.student-b");
  secureStore.getItemAsync.mockResolvedValueOnce("yes").mockResolvedValueOnce(null);
  await expect(decisionPushOptedIn("student-a")).resolves.toBe(true);
  await expect(decisionPushOptedIn("student-b")).resolves.toBe(false);
});
