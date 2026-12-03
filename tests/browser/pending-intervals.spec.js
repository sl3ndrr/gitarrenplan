import { readFile } from "node:fs/promises";
import { expect, test } from "playwright/test";
import { createCareState, seedState, STORAGE_KEY } from "./test-data.js";

test.beforeEach(async ({ page }) => {
  await seedState(page, createCareState());
  await page.goto("/");
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printedTimes = [...document.querySelectorAll("#pages .care-time")]
        .map((element) => element.textContent).join(", ");
    };
  });
  await page.locator(".editor-group").first().locator(".editor-group-configuration > summary").click();
});

test("druckt und exportiert die verbleibenden Gruppen nach dem Löschen einer offenen Zeit", async ({ page }) => {
  const first = page.locator(".editor-group").first();
  await first.getByLabel("Ende", { exact: true }).fill("13:50");
  const second = page.locator(".editor-group").nth(1);
  await second.locator(".editor-group-summary").click();
  await second.locator(".editor-group-configuration > summary").click();
  await second.getByLabel("Ende", { exact: true }).fill("14:23");
  await first.locator(".group-tools .action-menu > summary").click();
  await first.getByRole("button", { name: "Gruppe entfernen" }).click();

  await page.locator("#printBtn").click();
  const remaining = createCareState().plans[0].groups.slice(1);
  remaining[0].end = "14:23";
  await expect(page.locator("body")).toHaveAttribute("data-printed-times",
    remaining.map(({ start, end }) => start + "–" + end).join(", "));

  await page.locator("#planMenu > summary").click();
  const download = page.waitForEvent("download");
  await page.locator("#exportBtn").click();
  const backup = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(backup.plans[0].groups.map(({ id, end }) => ({ id, end })))
    .toEqual(remaining.map(({ id, end }) => ({ id, end })));
});

test("übernimmt die offene Endzeit in Original und Kopie und druckt die Kopie", async ({ page }) => {
  await page.locator(".editor-group").first().getByLabel("Ende", { exact: true }).fill("13:50");
  await page.locator("#planMenu > summary").click();
  await page.locator("#duplicatePlanBtn").click();

  await expect(page.locator("#planSelect option")).toHaveCount(2);
  const plans = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).plans, STORAGE_KEY);
  expect(plans.map((plan) => plan.groups[0].end)).toEqual(["13:50", "13:50"]);
  await page.locator("#printBtn").click();
  await expect(page.locator("body")).toHaveAttribute("data-printed-times", /^13:10–13:50,/);
});

test("öffnet beim Duplizieren die Gruppe mit der ungültigen Zeit und fokussiert das Zeitfeld", async ({ page }) => {
  const original = await page.locator("#planSelect").inputValue();
  const first = page.locator(".editor-group").first();
  const end = first.getByLabel("Ende", { exact: true });
  await end.fill("13:00");
  await first.locator(".editor-group-summary").click();
  await page.locator("#planMenu > summary").click();
  await page.locator("#duplicatePlanBtn").click();

  await expect(page.locator("#planSelect option")).toHaveCount(1);
  await expect(page.locator("#planSelect")).toHaveValue(original);
  await expect(first.locator(".interval-error")).toHaveText("Das Ende muss nach dem Beginn liegen.");
  await expect(end).toHaveValue("13:00");
  await expect(end).toBeFocused();
});
