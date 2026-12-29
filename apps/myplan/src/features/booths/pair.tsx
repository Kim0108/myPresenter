import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { View } from "react-native";
import { Button, Notice, styles, Text } from "@/components/controls";
import { useT } from "@/i18n";
import { scannedBooth } from "@/platform/credentials";
import { call, isUnauthorized } from "@/services/api/client";
import type { Booth } from "@/services/api/routes";
import { revalidate } from "../auth/session";
import { BoothFields, pairSchema, refusal } from "./credentials";

export function Pair({ onPair }: { onPair: (booths: Booth[], id: string) => void }) {
  const t = useT();
  const [error, setError] = useState("");
  const {
    handleSubmit,
    control,
    formState: { isSubmitting },
  } = useForm({ defaultValues: scannedBooth, resolver: zodResolver(pairSchema) });
  const submit = handleSubmit(async (body) => {
    setError("");
    try {
      const booths = await call("pair", { body });
      onPair(booths, booths.find((booth) => booth.paired)?.id ?? body.accessId);
    } catch (e) {
      if (isUnauthorized(e)) await revalidate();
      setError(refusal(e));
    }
  });
  return (
    <View style={styles.stack}>
      <Text muted>
        {t("Enter the access ID and passcode from Booth access in myPresenter. Older codes still work.")}
      </Text>
      <BoothFields control={control} onSubmit={() => void submit()} />
      {error ? <Notice tone="fault">{error}</Notice> : null}
      <Button tone="primary" label={t("Connect booth")} onPress={() => void submit()} busy={isSubmitting} />
    </View>
  );
}
