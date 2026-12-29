import { type Control, Controller, type FieldValues, type Path } from "react-hook-form";
import type { TextInputProps } from "react-native";
import { Field } from "@/components/controls";
import { t as translate, useT } from "@/i18n";
import { problem } from "@/i18n/problem";
import { ApiError, isUnauthorized } from "@/services/api/client";
import { z } from "@/services/validation";

export const pairSchema = z.object({
  accessId: z
    .string()
    .transform((s) => s.replace(/[\s-]/g, "").toUpperCase())
    .pipe(z.string().regex(/^(?:[A-Z0-9]{6}|[A-Z0-9]{12,24})$/, "Enter the 6-character access ID.")),
  passcode: z.string().regex(/^(?:\d{4}|\d{6,12})$/, "Enter the 4-digit passcode."),
});

/** What to tell someone whose ID and passcode did not open the booth. */
export function refusal(error: unknown) {
  if (isUnauthorized(error)) return translate("Check the access ID and passcode in myPresenter.");
  // The gateway counts wrong passcodes, so that nobody can guess one.
  const wait = error instanceof ApiError && error.status === 429 ? Math.ceil(error.retryAfter / 60) : 0;
  return wait > 1
    ? translate("Too many tries. Wait {{count}} minutes, then try again.", { count: wait })
    : problem(error);
}

export function FormField<T extends FieldValues>({
  control,
  name,
  ...input
}: { control: Control<T>; name: Path<T>; label: string; helper?: string } & TextInputProps) {
  const t = useT();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <Field
          ref={field.ref}
          value={field.value}
          onChangeText={field.onChange}
          error={fieldState.error && t(fieldState.error.message ?? "")}
          {...input}
        />
      )}
    />
  );
}

/** The ID and passcode of a booth, the same on the first screen and for one more booth. */
export function BoothFields<T extends FieldValues & z.input<typeof pairSchema>>({
  control,
  onSubmit,
}: {
  control: Control<T>;
  onSubmit?: () => void;
}) {
  const t = useT();
  return (
    <>
      <FormField
        control={control}
        name={"accessId" as Path<T>}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        label={t("Access ID")}
        testID="access-id"
      />
      <FormField
        control={control}
        name={"passcode" as Path<T>}
        secureTextEntry
        keyboardType="number-pad"
        label={t("Passcode")}
        testID="passcode"
        onSubmitEditing={onSubmit}
      />
    </>
  );
}
