import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Mark, Notice, styles, Text } from "@/components/controls";
import { ArrowRight, Globe } from "@/components/icons";
import { Landscape } from "@/components/landscape";
import { useLayout } from "@/components/layout";
import { language, useLocale, useT } from "@/i18n";
import { scannedBooth } from "@/platform/credentials";
import { FormScroll, keyboardSpace } from "@/platform/keyboard";
import { call } from "@/services/api/client";
import type { SignIn } from "@/services/api/routes";
import { z } from "@/services/validation";
import { useHold } from "@/stores/ui";
import { color } from "@/theme/tokens";
import { BoothFields, FormField, pairSchema, refusal } from "../booths/credentials";

const schema = pairSchema.extend({ name: z.string().trim().min(1, "Enter your name.") });

export function LanguageButton() {
  const other = useLocale() === "en-GB";
  return (
    <Button
      tone="quiet"
      small
      icon={Globe}
      label={other ? "Bahasa Indonesia" : "English"}
      onPress={() => language(other ? "id" : "en")}
    />
  );
}

/** The booth on the screen of the church is the only key: its ID, its passcode and a name for the team. */
export function Login({ onSignIn }: { onSignIn: (result: SignIn) => Promise<void> }) {
  const t = useT();
  const { height, fontScale } = useWindowDimensions();
  const { width, scale } = useLayout();
  const wide = width >= 880 * scale;
  const showCover = wide || (height >= 760 * scale && width >= 345 * scale);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm({
    defaultValues: { ...scannedBooth, name: "" },
    resolver: zodResolver(schema),
  });
  useHold(isDirty || busy);
  const submit = handleSubmit(async (body) => {
    if (sending.current) return;
    sending.current = true;
    let connected = false;
    setBusy(true);
    setError("");
    try {
      await onSignIn(await call("join", { body }));
      // SessionGate replaces this form on success. Keep it busy until then.
      connected = true;
    } catch (e) {
      setError(refusal(e));
    } finally {
      if (!connected) {
        sending.current = false;
        setBusy(false);
      }
    }
  });
  const welcome = showCover ? (
    <View
      style={{
        overflow: "hidden",
        borderRadius: wide ? 26 : 19,
        backgroundColor: color.mist,
        width: wide ? "48%" : "100%",
        aspectRatio: wide ? 1.07 : 2.34,
        padding: wide ? 32 : 16,
      }}
    >
      <Landscape tall={wide} />
      <Mark large />
    </View>
  ) : (
    <Mark large />
  );
  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: color.page }]}>
      <FormScroll
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, padding: 20 }}
        {...keyboardSpace(Math.min(height * 0.36, 166 * fontScale))}
      >
        <View style={{ alignItems: "flex-end" }}>
          <LanguageButton />
        </View>
        <View
          style={[
            styles.center,
            {
              flexBasis: "auto",
              flexShrink: 0,
              paddingHorizontal: 2,
              paddingVertical: 12,
              alignSelf: "center",
              width: "100%",
              maxWidth: 992,
              flexDirection: wide ? "row" : "column",
              gap: wide ? 54 : 0,
            },
          ]}
        >
          {wide && welcome}
          <View style={{ width: "100%", flexShrink: wide ? 1 : 0, maxWidth: 388, gap: 20 }}>
            {!wide && welcome}
            <View style={{ gap: 6 }}>
              <Text accessibilityRole="header" variant="title">
                {t("Connect to your booth")}
              </Text>
              <Text muted>
                {t("In myPresenter, open Settings, then Booth access. It shows the access ID and passcode.")}
              </Text>
            </View>
            <View style={{ gap: 16 }}>
              <BoothFields control={control} />
              <FormField
                control={control}
                name="name"
                autoComplete="name"
                textContentType="name"
                autoCapitalize="words"
                maxLength={60}
                label={t("Your name")}
                helper={t("The operator and your team see this name.")}
                testID="name"
                submitBehavior="submit"
                onSubmitEditing={() => void submit()}
              />
            </View>
            {error ? <Notice tone="fault">{error}</Notice> : null}
            <Button
              tone="primary"
              stretch
              style={{ minHeight: 50 }}
              testID="connect-booth"
              label={busy ? t("Connecting…") : t("Connect booth")}
              busy={busy}
              end={ArrowRight}
              onPress={() => void submit()}
            />
          </View>
        </View>
      </FormScroll>
    </SafeAreaView>
  );
}
