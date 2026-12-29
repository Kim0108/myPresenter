import { useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Mark, Notice, styles, Text } from "@/components/controls";
import { locale, useT } from "@/i18n";
import { problem } from "@/i18n/problem";
import { apiOrigin } from "@/platform/credentials";
import { call } from "@/services/api/client";
import { color } from "@/theme/tokens";
import { LanguageButton } from "./language";

export function Rules() {
  const t = useT();
  return (
    <View style={styles.stack}>
      <Text>
        {t("Share only material you have permission to use. Protect the privacy of your team and guests.")}
      </Text>
      <Text>
        {t(
          "No harassment, threats, pornography, graphic violence or illegal content. These rules also apply to files and links.",
        )}
      </Text>
      <Text muted>
        {t(
          "Report a person or content from Settings or the rundown menu. The operator can disconnect a device at any time.",
        )}
      </Text>
    </View>
  );
}

export function Guidelines({
  account,
  proceed,
  leave,
}: {
  account: string;
  proceed: () => Promise<unknown>;
  leave: () => Promise<void>;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(agree: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!agree) return await leave();
      await call("acceptGuidelines", { account, body: { version: 1 } });
      await proceed();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: color.page }]}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          alignSelf: "center",
          width: "100%",
          maxWidth: 510,
          padding: 24,
          gap: 22,
        }}
      >
        <View style={styles.between}>
          <Mark />
          <LanguageButton />
        </View>
        <Text accessibilityRole="header" variant="title">
          {t("Team guidelines")}
        </Text>
        <Rules />
        <View style={styles.tight}>
          <Button
            tone="quiet"
            label={t("Privacy and support")}
            disabled={busy}
            onPress={() =>
              void Linking.openURL(
                `${apiOrigin()}/privacy.html${locale().startsWith("id") ? "" : "#en"}`,
              ).catch(() => setError(t("Open plan.mypresenter.app/privacy.html in your browser.")))
            }
          />
          {error ? <Notice tone="fault">{error}</Notice> : null}
          <Button
            tone="primary"
            busy={busy}
            label={t("Agree and continue")}
            onPress={() => void submit(true)}
          />
          <Button
            tone="quiet"
            disabled={busy}
            label={t("Disconnect this device")}
            onPress={() => void submit(false)}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
