import { button, expect, scenario, signin, test } from "./site";

test("A team member accepts the rules and privately reports a service or a person", async ({
  page,
  origin,
  change,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await change({ reviewRules: true });
  await signin(page, origin);
  await expect(button(page, "Agree and continue")).toBeVisible();
  await expect(page.getByText(scenario.name, { exact: true })).toHaveCount(0);
  await page.screenshot({ path: "artifacts/terms-390.png" });
  await button(page, "Agree and continue").press("Enter");
  await page.getByText(scenario.name, { exact: true }).first().click();
  await button(page, "More actions").click();
  await button(page, "Report a concern").click();
  const send = button(page, "Send report");
  await expect(send).toBeDisabled();
  await expect(page.getByRole("textbox").first()).toHaveValue(scenario.name);
  await page.getByRole("textbox").last().fill("The last slide contains a threat.");
  await page.screenshot({ path: "artifacts/report-390.png" });
  await send.click();
  await expect(page.getByText("Report received")).toBeVisible();
  await button(page, "Done").click();
  await expect(button(page, "More actions")).toBeFocused();
  await page.reload();
  await expect(button(page, "More actions")).toBeVisible();
  await page.getByLabel("Settings", { exact: true }).first().click();
  await button(page, "Report a concern").click();
  await button(page, "Person").click();
  await page.getByRole("textbox").first().fill(scenario.member);
  await page.getByRole("textbox").last().fill("Please check this account.");
  await send.click();
  await expect(page.getByText("Report received")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "Report a concern")).toBeFocused();
  expect((await change()).writes).toBe(0);
});
