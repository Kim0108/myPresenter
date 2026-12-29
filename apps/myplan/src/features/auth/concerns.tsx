import { useState } from "react";
import { View } from "react-native";
import { Button, Field, Notice, Row, styles, Text } from "@/components/controls";
import { Check } from "@/components/icons";
import { Disclosure, Reveal } from "@/components/motion";
import { Sheet, useSheetExit } from "@/components/sheet";
import { useT } from "@/i18n";
import { problem } from "@/i18n/problem";
import { call } from "@/services/api/client";
import type { Concern } from "@/services/api/routes";
import { boothName, useBooth } from "../booths/workspace";
import { Rules } from "./guidelines";

export function ReportConcern({ dismiss, documentName }: { dismiss: () => void; documentName?: string }) {
  const t = useT();
  const { booth } = useBooth();
  const [kind, setKind] = useState<Concern["kind"]>("content");
  const [content, setContent] = useState(documentName?.slice(0, 140) ?? "");
  const [person, setPerson] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [exit, leave] = useSheetExit();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [rules, setRules] = useState(false);
  const subject = (kind === "person" ? person : content).trim();
  const context = [boothName(booth), documentName].filter(Boolean).join(" · ").slice(0, 300);
  async function send() {
    if (!subject || !details.trim() || busy) return;
    setError("");
    setBusy(true);
    try {
      await call("reportConcern", { body: { kind, subject, details: details.trim(), context } });
      setSent(true);
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet exitRef={exit} title={t("Report a concern")} onDismiss={dismiss} locked={busy}>
      {sent ? (
        <View style={styles.stack}>
          <Notice tone="ok">{t("Report received")}</Notice>
          <Text>{t("The makers of myPlan will review your report. It is not posted to the rundown.")}</Text>
          <Button label={t("Done")} onPress={() => leave(dismiss)} />
        </View>
      ) : (
        <>
          <Text muted>
            {t("Only the makers of myPlan receive your name and report. Leave out the passcode.")}
          </Text>
          <View style={styles.row}>
            {(["content", "person"] as const).map((value) => (
              <View key={value} style={styles.fill}>
                <Row
                  selected={kind === value}
                  disabled={busy}
                  label={t(value === "content" ? "Content" : "Person")}
                  onPress={() => setKind(value)}
                >
                  <Text style={styles.fill} variant="label">
                    {t(value === "content" ? "Content" : "Person")}
                  </Text>
                  {kind === value && <Check size={18} />}
                </Row>
              </View>
            ))}
          </View>
          <Field
            label={kind === "person" ? t("Name of the person") : t("Card, file or service name")}
            value={kind === "person" ? person : content}
            onChangeText={kind === "person" ? setPerson : setContent}
            maxLength={140}
            editable={!busy}
          />
          <Field
            multiline
            label={t("What happened?")}
            helper={subject === documentName ? boothName(booth) : context}
            maxLength={1200}
            value={details}
            onChangeText={setDetails}
            editable={!busy}
          />
          {error ? <Notice tone="fault">{error}</Notice> : null}
          <Button
            tone="primary"
            label={t("Send report")}
            busy={busy}
            disabled={!details.trim() || !subject}
            onPress={() => void send()}
          />
          <Row
            label={t("Team guidelines")}
            accessibilityState={{ expanded: rules }}
            onPress={() => setRules(!rules)}
          >
            <Text style={styles.fill}>{t("Team guidelines")}</Text>
            <Disclosure open={rules} />
          </Row>
          {rules && (
            <Reveal>
              <Rules />
            </Reveal>
          )}
        </>
      )}
    </Sheet>
  );
}
