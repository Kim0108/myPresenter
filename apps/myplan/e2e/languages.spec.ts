import { mkdirSync } from "node:fs";
import { languages } from "../src/i18n/languages";
import { button, connect, expect, scenario, test } from "./site";

test.describe.configure({ mode: "parallel" });

const file = (url: string) => /\/web\/([A-Za-z-]+)-[0-9a-f]{32}\.js/.exec(url)?.[1];
const folder = "artifacts/languages";

const others = languages.filter((l) => l.code !== "en");
for (const part of [0, 1, 2, 3])
  test(`a language loads only its own file, stays after a reload and fits a phone, part ${part + 1}`, async ({
    page,
    origin,
  }) => {
    mkdirSync(folder, { recursive: true });
    const loaded = new Set<string>();
    page.on("request", (request) => {
      const name = file(request.url());
      if (languages.some(({ code }) => code === name)) loaded.add(name ?? "");
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin);
    await connect(page);
    await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
    expect([...loaded]).toEqual([]);
    for (const { code, tag, name } of others.filter((_, i) => i % 4 === part)) {
      loaded.clear();
      await page.goto(`${origin}/account`);
      await page.getByTestId("language").click();
      await button(page, name).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByTestId("language")).toContainText(name);
      await expect(page.locator("html")).toHaveAttribute("lang", tag);
      await page.screenshot({ path: `${folder}/${code}-account.png` });
      loaded.clear();
      await page.goto(`${origin}/rundowns`);
      await page.getByText(scenario.name, { exact: true }).first().click();
      await expect(page.getByTestId("readiness")).toBeVisible();
      expect([...loaded].filter((l) => l !== code)).toEqual([]);
      // Nothing wider than the phone: a long word must wrap, not push the page aside.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await page.screenshot({ path: `${folder}/${code}-rundown.png` });
    }
  });

test.describe("a device with its own language", () => {
  test.use({ locale: "es-MX" });
  test("opens in that language", async ({ page, origin }) => {
    await page.goto(origin);
    await expect(page.getByTestId("language")).toContainText("Español");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
  });
});
