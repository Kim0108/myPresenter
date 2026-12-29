import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { View } from "react-native";
import { Button, Notice, styles, Text } from "@/components/controls";
import { Check, Copy } from "@/components/icons";
import { Sheet } from "@/components/sheet";
import { useT } from "@/i18n";
import { problem } from "@/i18n/problem";
import { ApiError, call } from "@/services/api/client";
import type { Recovery } from "@/services/api/routes";
import { localTimestamp } from "../rundowns/model";
import { boothName, useBooth } from "./workspace";

/** Keeps the booth within reach when its computer is broken: a connected phone has the code for the new one. */
export function RecoveryCode({ dismiss }: { dismiss: () => void }) {
  const t = useT();
  const { booth } = useBooth();
  const [found, setFound] = useState<Recovery>();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const code = found?.code.match(/.{4}/g)?.join("-") ?? "";
  async function show() {
    setBusy(true);
    setError("");
    try {
      setFound(await call("recoveryCode", { path: { id: booth.id } }));
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 404
          ? t("This booth has no backup yet. Turn on Cloud backup in Settings of myPresenter.")
          : problem(e),
      );
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await Clipboard.setStringAsync(code);
      setCopied(true);
    } catch {
      setError(t("Could not copy. Select the code and copy it."));
    }
  }
  return (
    <Sheet title={t("Move the booth to another computer")} onDismiss={dismiss} locked={busy}>
      <Text muted>{boothName(booth)}</Text>
      <View style={styles.tight}>
        <Text>{t("1. Install myPresenter on the new computer.")}</Text>
        <Text>
          {t(
            "2. At the first start, choose Restore or move from another computer, then Routine cloud backup.",
          )}
        </Text>
        <Text>{t("3. Enter the recovery code.")}</Text>
      </View>
      {found ? (
        <View style={styles.tight}>
          <Text variant="label">{t("Recovery code")}</Text>
          <Text variant="heading" selectable testID="recovery-code">
            {code}
          </Text>
          <Text muted variant="small">
            {t("Last backup: {{time}}", { time: localTimestamp(found.saved * 1000) })}
          </Text>
          <Notice>{t("This code opens the whole booth. The code changes after a computer uses it.")}</Notice>
        </View>
      ) : null}
      <Text muted variant="small">
        {t(
          "The backup has all text, rundowns and settings, and the media of the next service. Copy other videos and pictures from the old computer or a drive.",
        )}
      </Text>
      {error ? <Notice tone="fault">{error}</Notice> : null}
      {found ? (
        <Button
          tone="primary"
          icon={copied ? Check : Copy}
          label={copied ? t("Copied") : t("Copy code")}
          onPress={() => void copy()}
        />
      ) : (
        <Button tone="primary" busy={busy} label={t("Show recovery code")} onPress={() => void show()} />
      )}
    </Sheet>
  );
}
