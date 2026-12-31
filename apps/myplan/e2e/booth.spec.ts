import { button, expect, scenario, signin, test } from "./site";

test("A short ID survives reload and only a new pairing restores a disconnected device", async ({
  page,
  origin,
  change,
}) => {
  const connect = async () => {
    await page.getByTestId("access-id").fill("a2b-c34");
    await page.getByTestId("passcode").fill(scenario.shortPasscode);
    await button(page, "Connect booth").press("Enter");
    await expect(page.getByRole("button", { name: /^Choose booth, .*Booth online$/ }).first()).toBeVisible();
  };
  await signin(page, origin);
  await expect(page.getByRole("button", { name: /^Choose booth, .*Booth online$/ }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /^Choose booth, .*Booth online$/ }).first()).toBeVisible();
  await change({ disconnect: true });
  await expect(page.getByTestId("access-id")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("access-id")).toBeVisible();
  await connect();
  expect((await change()).writes).toBe(0);
});

test("A confirmed disconnection survives a failed booth list refresh and reload", async ({
  page,
  origin,
  change,
}) => {
  const connected = page.waitForResponse((response) => response.url().endsWith("/events") && response.ok());
  await signin(page, origin);
  await connected;
  await expect(page.getByRole("button", { name: /^Choose booth,/ }).first()).toBeVisible();
  await page.route("**/plan/api/booths", (route) => route.abort("internetdisconnected"));
  await change({ disconnect: true });
  await expect(page.getByTestId("access-id")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("access-id")).toBeVisible();
});

test("A long booth name stays usable at large text", async ({ page, origin, change }) => {
  await signin(page, origin);
  const booth = page.getByRole("button", { name: /^Choose booth,/ }).first();
  await booth.press("Enter");
  await page
    .getByRole("button", { name: /^Rename booth / })
    .first()
    .press("Enter");
  const alias = "Aula utama lantai 3 dan ruangan serbaguna untuk ibadah keluarga GKBJ";
  await page.getByRole("dialog").getByRole("textbox").fill(alias);
  await button(page, "Save name").click();
  await expect(page.getByRole("dialog", { name: "Choose booth" })).toBeVisible();
  await page.reload();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "23px";
  });
  await expect(booth).toHaveAccessibleName(`Choose booth, ${alias}, Booth online`);
  await change({ online: false });
  await expect(booth).toHaveAccessibleName(`Choose booth, ${alias}, Booth offline`);
  await expect(page.getByText(/^Booth offline\./)).toHaveCount(0);
  await expect(booth).toBeInViewport({ ratio: 1 });
  await expect(booth.locator("svg")).toHaveCount(2);
  for (const icon of await booth.locator("svg").all())
    expect((await icon.boundingBox())?.width).toBeGreaterThanOrEqual(13);
  await change({ online: true });
  expect((await change()).writes).toBe(0);
});

test("The person changes their name, and a connected phone brings the booth to a new computer", async ({
  page,
  origin,
  change,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signin(page, origin);
  await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
  await page.getByLabel("Settings", { exact: true }).first().click();
  await button(page, "Change name").click();
  const name = page.getByRole("dialog").getByTestId("name");
  await expect(name).toHaveValue(scenario.member);
  await name.fill("  ");
  await button(page, "Save name").click();
  await expect(page.getByText(scenario.invalidName)).toBeVisible();
  await name.fill("Dewi Lestari");
  await name.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Dewi Lestari" })).toBeVisible();
  await expect(button(page, "Change name")).toBeFocused();

  await button(page, "Move the booth to another computer").click();
  const show = button(page, "Show recovery code");
  await show.click();
  await expect(page.getByText(/^This booth has no backup yet\./)).toBeVisible();
  await page.screenshot({ path: "artifacts/recovery-none-390.png" });
  await change({ backup: { code: "0123456789ABCDEF01234567", saved: 1_830_000_000 } });
  await show.click();
  await expect(page.getByTestId("recovery-code")).toHaveText("0123-4567-89AB-CDEF-0123-4567");
  await expect(page.getByText(/^Last backup: /)).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await button(page, "Copy code").click();
  await expect(button(page, "Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("0123-4567-89AB-CDEF-0123-4567");
  await page.screenshot({ path: "artifacts/recovery-390.png" });
  await page.keyboard.press("Escape");
  await page.getByTestId("language").click();
  await button(page, "Bahasa Indonesia").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(page, "Putuskan perangkat ini").click();
  await page.screenshot({ path: "artifacts/disconnect-390.png" });
  await page.getByRole("dialog").getByRole("button", { name: "Putuskan", exact: true }).click();
  await expect(button(page, "Hubungkan booth")).toBeVisible();
  expect((await change()).writes).toBe(0);
});
