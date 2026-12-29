import { useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { Choices } from "@/components/choices";
import { Button, Field, Notice, styles, Text } from "@/components/controls";
import { DetailAction } from "@/components/detail-action";
import { Flag, Info, Laptop, PencilSimple, SignOut } from "@/components/icons";
import { useLayout } from "@/components/layout";
import { Reveal } from "@/components/motion";
import { Confirm, Sheet, useSheetExit } from "@/components/sheet";
import { language, locale, useT } from "@/i18n";
import { problem } from "@/i18n/problem";
import { apiOrigin } from "@/platform/credentials";
import { call } from "@/services/api/client";
import { color } from "@/theme/tokens";
import { RecoveryCode } from "../booths/recovery-code";
import { BoothButton, useBooth } from "../booths/workspace";
import { ReportConcern } from "./concerns";
import { DeliveryPreference } from "./delivery";
import { revalidate, useSession } from "./session";

function ChangeName({ dismiss }: { dismiss: () => void }) {
  const t = useT();
  const { me } = useSession();
  const [exit, leave] = useSheetExit();
  const [name, setName] = useState(me.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (!name.trim()) return setError(t("Enter your name."));
    setBusy(true);
    setError("");
    try {
      await call("changeName", { account: me.account, body: { name: name.trim() } });
      await revalidate();
      leave(dismiss);
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet exitRef={exit} title={t("Change name")} onDismiss={dismiss} locked={busy}>
      <Field
        label={t("Your name")}
        helper={t("The operator and your team see this name.")}
        value={name}
        onChangeText={setName}
        maxLength={60}
        autoComplete="name"
        autoCapitalize="words"
        testID="name"
        onSubmitEditing={() => void save()}
      />
      {error ? <Notice tone="fault">{error}</Notice> : null}
      <Button label={t("Save name")} tone="primary" busy={busy} onPress={() => void save()} />
    </Sheet>
  );
}

export function Account() {
  const t = useT();
  const { me, signOut } = useSession();
  const { reachable } = useBooth();
  const { gutter, rail } = useLayout();
  const [report, setReport] = useState(false);
  const [naming, setNaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [exit, leave] = useSheetExit();
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function openPrivacy() {
    setError("");
    try {
      await Linking.openURL(`${apiOrigin()}/privacy.html${locale().startsWith("en") ? "#en" : ""}`);
    } catch {
      setError(t("Open plan.mypresenter.app/privacy.html in your browser."));
    }
  }
  async function signOutNow() {
    setBusy(true);
    try {
      await signOut();
    } catch (e) {
      setError(problem(e));
    } finally {
      setConfirm(false);
      setBusy(false);
    }
  }
  return (
    <ScrollView
      contentContainerStyle={{ padding: gutter, gap: 24, width: "100%", maxWidth: 680, alignSelf: "center" }}
    >
      <Reveal style={styles.tight}>
        <Text tone={color.brand} variant="label">
          {t("Settings")}
        </Text>
        <View style={styles.row}>
          <Text accessibilityRole="header" variant="title">
            {me.name}
          </Text>
          <Button
            icon={PencilSimple}
            label={t("Change name")}
            onlyIcon
            tone="quiet"
            disabled={!reachable}
            onPress={() => setNaming(true)}
          />
        </View>
      </Reveal>
      {!rail && (
        <View style={styles.tight}>
          <Text variant="label">{t("Booth")}</Text>
          <BoothButton />
        </View>
      )}
      <View style={styles.tight}>
        <Text variant="label">{t("Language")}</Text>
        <Choices
          label={t("Language")}
          options={
            [
              { id: "id", label: "Bahasa Indonesia" },
              { id: "en", label: "English" },
            ] as const
          }
          value={locale().startsWith("en") ? "en" : "id"}
          onChange={language}
        />
      </View>
      <DeliveryPreference />
      <View style={styles.line} />
      <View style={styles.tight}>
        <DetailAction
          label={t("Move the booth to another computer")}
          hint={t("For a broken or new booth computer")}
          action={() => setMoving(true)}
          icon={Laptop}
          disabled={!reachable}
        />
        <DetailAction label={t("Privacy and support")} action={() => void openPrivacy()} icon={Info} />
        <DetailAction label={t("Report a concern")} action={() => setReport(true)} icon={Flag} />
      </View>
      <View style={styles.tight}>
        <View style={styles.line} />
        {!reachable && (
          <Notice tone="wait">{t("Reconnect to the internet to disconnect this device.")}</Notice>
        )}
        {error ? <Notice tone="fault">{error}</Notice> : null}
        <DetailAction
          direct
          danger
          label={t("Disconnect this device")}
          icon={SignOut}
          disabled={!reachable}
          action={() => setConfirm(true)}
        />
      </View>
      {report && <ReportConcern dismiss={() => setReport(false)} />}
      {naming && <ChangeName dismiss={() => setNaming(false)} />}
      {moving && <RecoveryCode dismiss={() => setMoving(false)} />}
      {confirm && (
        <Confirm
          exitRef={exit}
          title={t("Disconnect this device?")}
          action={t("Disconnect")}
          onCancel={() => setConfirm(false)}
          onConfirm={() => leave(() => void signOutNow())}
          busy={busy}
        >
          {t(
            "Drafts and file transfers stay on this device. Enter the access ID and passcode to connect again and continue.",
          )}
        </Confirm>
      )}
    </ScrollView>
  );
}
