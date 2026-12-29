import { useRef, useState } from "react";
import { View } from "react-native";
import { Field, Row, styles, Text } from "@/components/controls";
import { CaretRight, Check, MicrophoneStage } from "@/components/icons";
import { Sheet, type SheetExit } from "@/components/sheet";
import { useBooth } from "@/features/booths/workspace";
import { useLocale, useT } from "@/i18n";
import { focusAction } from "@/platform/focus";
import type { Language } from "@/services/api/routes";
import { color } from "@/theme/tokens";
import {
  isChinese,
  languageName,
  nearLanguages,
  songLanguages,
  takesTypedLanguage,
  typedLanguage,
} from "./lyric-lines";
import { languageAliases } from "./song-languages";

export function LanguagePicker({
  title,
  options,
  value,
  close,
  select,
}: {
  title: string;
  options: Language[];
  value?: Language;
  close: () => void;
  select: (code: Language) => void;
}) {
  const exit = useRef<SheetExit>(null);
  return (
    <Sheet title={title} onDismiss={close} exitRef={exit}>
      <LanguageOptions
        value={value}
        options={options}
        select={(code) => exit.current?.(() => select(code))}
      />
    </Sheet>
  );
}

export function LanguageOptions({
  options,
  value,
  used,
  select,
}: {
  options: Language[];
  value?: Language;
  /** Languages that this song has already. */
  used?: Set<Language>;
  select: (code: Language) => void;
}) {
  const t = useT();
  const { data } = useBooth();
  const [q, find] = useState("");
  const wanted = q.trim().toLowerCase();
  const typing = takesTypedLanguage(data.planProtocol);
  // People care about their own languages. The list opens with those, and typing finds every other one.
  const near = nearLanguages(data, useLocale());
  const chinese = [...near].some(isChinese);
  const mine = [...near].filter(
    (code) => typing && !options.includes(code) && !used?.has(code) && typedLanguage(code) === code,
  );
  const named = [...new Set([...options, ...mine, ...(value ? [value] : [])])].map((code) => ({
    code,
    name: t(languageName(code)),
    near: code === value || near.has(code) || (chinese && isChinese(code)),
  }));
  named.sort((a, b) => Number(b.near) - Number(a.near) || (a.near ? 0 : a.name.localeCompare(b.name)));
  const found = named.filter(({ code, name, near }) =>
    wanted ? `${name.toLowerCase()} ${languageAliases[code] ?? ""}`.includes(wanted) : near,
  );
  const typed = typing ? typedLanguage(q) : undefined;
  const own = typed && typed !== value && !used?.has(typed) ? typed : undefined;
  return (
    <View style={{ gap: 2 }}>
      {options.length > 12 && (
        <Field
          label={typing ? t("Find or type a language") : t("Search languages")}
          inputMode="search"
          value={q}
          onChangeText={find}
          style={{ marginBottom: 8 }}
        />
      )}
      {!!wanted && !found.length && !own && <Text muted>{t("No matching languages.")}</Text>}
      {found.map(({ code, name }) => {
        const active = value === code;
        return (
          <Row
            key={code}
            label={name}
            selected={value ? active : undefined}
            onPress={() => select(code)}
            style={{ minHeight: 50 }}
          >
            <Text style={styles.fill} variant="item" tone={active ? color.brand : color.ink}>
              {name}
            </Text>
            {active && <Check size={20} weight="bold" color={color.brand} />}
          </Row>
        );
      })}
      {own && (
        <Row label={t("Use “{{name}}”", { name: own })} onPress={() => select(own)} style={{ minHeight: 50 }}>
          <Text style={styles.fill} variant="item">
            {t("Use “{{name}}”", { name: own })}
          </Text>
        </Row>
      )}
    </View>
  );
}

export function SungLanguage({
  value,
  change,
  testID = "sung-language",
}: {
  value: Language;
  change?: (code: Language) => void;
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const t = useT();
  const { data } = useBooth();
  const title = t("Sung language");
  const current = t(languageName(value));
  const content = (
    <>
      <MicrophoneStage size={20} color={color.body} />
      <View style={[styles.fill, styles.wrap, { justifyContent: "space-between", rowGap: 1 }]}>
        <Text variant="label">{title}</Text>
        <Text variant="label" tone={color.brand}>
          {current}
        </Text>
      </View>
    </>
  );
  if (!change) return <View style={[styles.row, { paddingHorizontal: 10 }]}>{content}</View>;
  function close() {
    setOpen(false);
    focusAction(testID, true);
  }
  return (
    <>
      <Row
        testID={testID}
        label={[title, current].join(" · ")}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(true)}
      >
        {content}
        <CaretRight size={15} color={color.muted} />
      </Row>
      {open && (
        <LanguagePicker
          title={title}
          options={songLanguages(data.planProtocol)}
          value={value}
          close={close}
          select={(code) => {
            change(code);
            close();
          }}
        />
      )}
    </>
  );
}
