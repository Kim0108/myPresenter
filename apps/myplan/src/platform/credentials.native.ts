import { fetch as expoFetch } from "expo/fetch";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { SessionError } from "@/services/session-error";

const session = "myplan.pic";

export async function credentials(): Promise<Record<string, string>> {
  const token = await SecureStore.getItemAsync(session).catch(() => {
    throw new SessionError("Unlock the device to access your secure session.");
  });
  return {
    "X-MyPlan-Client": "native",
    "X-MyPlan-Platform": Platform.OS,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
export async function storeToken(token?: string) {
  try {
    if (token)
      await SecureStore.setItemAsync(session, token, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    else await SecureStore.deleteItemAsync(session);
  } catch {
    throw new SessionError("This device could not save the secure session.");
  }
}
export const cookiePolicy = "omit" as const;
export function apiOrigin(): string {
  if (Constants.expoConfig?.scheme !== "myplan-test") return "https://plan.mypresenter.app";
  const url = Constants.expoConfig.extra?.origin;
  if (url !== "http://127.0.0.1:18745" && url !== "http://127.0.0.1:18753")
    throw new SessionError("The myPlan address is missing. Check this installation.");
  return url;
}
export const streamFetch = expoFetch;

/** The camera of a phone opens the QR of a booth in the browser. */
export const scannedBooth = { accessId: "", passcode: "" };
