import { useRef, useState } from "react";
import { Button, Notice, Row, styles, Text } from "@/components/controls";
import { DetailAction } from "@/components/detail-action";
import { Check, Globe } from "@/components/icons";
import { Sheet, type SheetExit } from "@/components/sheet";
import { language, useLanguage, useT } from "@/i18n";
import { type Locale, languages } from "@/i18n/languages";
import { problem } from "@/i18n/problem";
import { color } from "@/theme/tokens";

const nameOf = (code: Locale) => languages.find((l) => l.code === code)?.name ?? "English";

/** Every language under its own name, so a person finds theirs whatever the app shows now. */
function LanguageSheet({ close }: { close: () => void }) {
  const t = useT();
  const current = useLanguage();
  const exit = useRef<SheetExit>(null);
  const [error, setError] = useState("");
  async function choose(code: Locale) {
    setError("");
    try {
      await language(code);
      exit.current?.(close);
    } catch (e) {
      setError(problem(e));
    }
  }
  return (
    <Sheet title={t("Language")} onDismiss={close} exitRef={exit}>
      {error ? <Notice tone="fault">{error}</Notice> : null}
      {languages.map(({ code, name }) => {
        const active = code === current;
        return (
          <Row
            key={code}
            label={name}
            selected={active}
            onPress={() => void choose(code)}
            style={{ minHeight: 48 }}
          >
            <Text style={styles.fill} variant="item" tone={active ? color.brand : color.ink}>
              {name}
            </Text>
            {active && <Check size={20} weight="bold" color={color.brand} />}
          </Row>
        );
      })}
    </Sheet>
  );
}

/** On the sign-in page, where nobody has opened the settings yet. */
export function LanguageButton() {
  const [open, setOpen] = useState(false);
  const current = nameOf(useLanguage());
  return (
    <>
      <Button
        tone="quiet"
        small
        icon={Globe}
        label={current}
        testID="language"
        onPress={() => setOpen(true)}
      />
      {open && <LanguageSheet close={() => setOpen(false)} />}
    </>
  );
}

export function LanguageRow() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const current = nameOf(useLanguage());
  return (
    <>
      <DetailAction
        icon={Globe}
        label={t("Language")}
        hint={current}
        testID="language"
        action={() => setOpen(true)}
      />
      {open && <LanguageSheet close={() => setOpen(false)} />}
    </>
  );
}
