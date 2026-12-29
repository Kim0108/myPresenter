import { button, connect, expect, scenario, signin, test } from "./site";

// A service worker that takes over during a test hides requests from route() and waitForResponse().
test.use({ serviceWorkers: "block" });

test("A first launch without a network recovers the form when the gateway returns", async ({
  page,
  origin,
}) => {
  let probes = 0;
  let sends = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/plan/api/join")) sends++;
  });
  await page.route("**/plan/api/me", (route) =>
    ++probes === 1 ? route.abort("internetdisconnected") : route.continue(),
  );
  await page.goto(origin);
  await expect(button(page, "Try again")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  const name = page.getByTestId("name");
  await expect(name).toBeVisible();
  await name.fill(scenario.member);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(name).toHaveValue(scenario.member);
  expect(probes).toBe(2);
  expect(sends).toBe(0);
});

test("The short ID, the passcode and a name open the booth. A wrong passcode keeps the form", async ({
  page,
  origin,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin);
  let sends = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/plan/api/join")) sends++;
  });
  const id = page.getByTestId("access-id");
  const passcode = page.getByTestId("passcode");
  const name = page.getByTestId("name");
  const submit = page.getByTestId("connect-booth");
  await submit.click();
  await expect(page.getByText("Enter the 6-character access ID.")).toBeVisible();
  await expect(page.getByText("Enter the 4-digit passcode.")).toBeVisible();
  await expect(page.getByText(scenario.invalidName)).toBeVisible();
  await expect(id).toBeFocused();
  expect(sends).toBe(0);
  await id.fill("a2b-c34");
  await passcode.fill("0043");
  await name.fill(scenario.member);
  const sending = Promise.withResolvers<void>();
  await page.route("**/plan/api/join", async (route) => {
    await sending.promise;
    await route.continue();
  });
  await name.press("Enter");
  try {
    await expect(submit).toHaveAccessibleName("Connecting…");
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await expect(submit).toBeDisabled();
  } finally {
    sending.resolve();
  }
  await expect(page.getByText("Check the access ID and passcode in myPresenter.")).toBeVisible();
  await expect(name).toHaveValue(scenario.member);
  await passcode.fill(scenario.shortPasscode);
  await submit.click();
  await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
  expect(sends).toBe(2);
});

test("The QR of the booth fills in its ID and passcode, and leaves the address", async ({ page, origin }) => {
  await page.goto(`${origin}/#booth=${scenario.shortId}&code=${scenario.shortPasscode}`);
  await expect(page.getByTestId("access-id")).toHaveValue(scenario.shortId);
  await expect(page.getByTestId("passcode")).toHaveValue(scenario.shortPasscode);
  expect(page.url()).not.toContain(scenario.shortPasscode);
  await page.getByTestId("name").fill(scenario.member);
  await page.getByTestId("connect-booth").click();
  await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
});

test("Too many wrong passcodes say how long to wait", async ({ page, origin }) => {
  await page.goto(origin);
  await page.getByTestId("access-id").fill(scenario.shortId);
  await page.getByTestId("name").fill(scenario.member);
  const submit = page.getByTestId("connect-booth");
  for (const passcode of ["0001", "0002", "0003", "0004", "0005", "0006"]) {
    await page.getByTestId("passcode").fill(passcode);
    const answer = page.waitForResponse((r) => r.url().endsWith("/plan/api/join"));
    await submit.click();
    expect((await answer).status()).toBe(passcode === "0006" ? 429 : 401);
    await expect(submit).toBeEnabled();
  }
  await expect(page.getByText("Too many tries. Wait 15 minutes, then try again.")).toBeVisible();
});

test("A phone the gateway no longer knows returns to the form and connects again", async ({
  page,
  origin,
  change,
}) => {
  await signin(page, origin);
  await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
  await change({ forget: true });
  await page.reload();
  await connect(page);
  await expect(page.getByText(scenario.name, { exact: true }).first()).toBeVisible();
});
