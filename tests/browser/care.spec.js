import { mkdir } from "node:fs/promises";
import { expect, test } from "playwright/test";
import { createCareState, createState, seedState, STORAGE_KEY } from "./test-data.js";

async function addGroup(page, start, end, label) {
  const form = page.locator(".new-group");
  if ((await form.getAttribute("open")) === null) await form.locator("summary").click();
  await page.locator("#newGroupStart").fill(start);
  await page.locator("#newGroupEnd").fill(end);
  await page.locator("#newGroupTime").fill(label);
  await page.locator("#newGroupTime").press("Enter");
}

test("erfasst und verschiebt Kinder, übernimmt Texte vor dem Druck und behält die Wahl je Plan", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#outputFormat")).toHaveValue("care");
  await expect(page.locator("#dayMissing")).toBeVisible();
  await expect(page.locator("#roomMissing")).toBeVisible();
  await page.locator("#metaDay").selectOption("Donnerstag");
  await page.locator("#metaRoom").fill("Kursraum Klee");
  await page.locator("#metaRoom").press("Enter");
  await addGroup(page, "14:00", "14:30", "Gruppe Moos");
  await addGroup(page, "14:35", "15:05", "Gruppe Farn");
  const first = page.locator(".editor-group").first();
  const second = page.locator(".editor-group").last();
  await expect(first).toContainText("Gruppe Moos");
  await expect(second).toContainText("Gruppe Farn");

  await first.locator(".editor-group-configuration > summary").click();
  await first.locator(".editor-group-settings [data-care-select]").selectOption("send");
  await second.locator(".editor-group-configuration > summary").click();
  await second.locator(".editor-group-settings [data-care-select]").selectOption("pickup");
  await first.getByRole("textbox", { name: "Name hinzufügen" }).fill("Sina Quell");
  await first.locator('[data-add-field="className"]').fill("3c");
  await first.locator('[data-add-field="className"]').press("Enter");
  await first.getByRole("textbox", { name: "Name hinzufügen" }).fill("Bela Wind");
  await first.getByRole("button", { name: "Kind hinzufügen" }).click();
  await first.locator(".editor-student .student-edit > summary").first().press("Enter");
  await first.locator(".editor-student").first().getByLabel("Eigene Regel").selectOption("independent");
  await expect(page.locator(".care-exception")).toHaveText("Geht selbstständig");

  const note = first.locator(".editor-student").first().getByLabel("Individueller Betreuungshinweis");
  await note.fill("Danach zur Bücherei");
  await page.evaluate(() => {
    window.print = () => {
      document.body.dataset.printText = document.getElementById("pages").textContent;
    };
    document.getElementById("printBtn").click();
  });
  await expect(page.locator("body")).toHaveAttribute("data-print-text", /Danach zur Bücherei/);

  for (const name of ["Sina Quell", "Bela Wind"]) {
    const row = first.locator(".editor-student").first();
    await expect(row.getByLabel("Name", { exact: true })).toHaveValue(name);
    await row.locator(".action-menu summary").press("Enter");
    await row.getByRole("button", { name: "Gruppe wechseln" }).press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Verschieben" }).press("Enter");
  }
  const lastCard = page.locator(".care-card").last();
  await expect(lastCard.locator(".care-rule")).toHaveText("Lehrkraft holt ab");
  await expect(lastCard.locator(".care-exception")).toHaveText("Geht selbstständig · Danach zur Bücherei");
  await expect(lastCard.locator(".care-student")).toHaveCount(2);
  await expect(lastCard.locator(".care-student").last().locator(".care-exception")).toHaveCount(0);

  const toggle = page.getByLabel("Betreuungshinweise anzeigen");
  await toggle.uncheck();
  await expect(page.locator("#pages")).not.toContainText(/schicken|holt ab|selbstständig|Bücherei/);
  await expect(page.locator("#pages .care-rule, #pages .care-exception")).toHaveCount(0);
  expect(await page.locator("#pages").ariaSnapshot()).not.toMatch(/schicken|holt ab|selbstständig|Bücherei/);
  await expect(lastCard.locator(".care-student").first()).toContainText("Sina Quell");
  const originalId = await page.locator("#planSelect").inputValue();
  await page.locator("#planMenu > summary").click();
  await page.locator("#newPlanBtn").click();
  await page.getByRole("dialog").getByRole("button", { name: "Erstellen" }).click();
  await expect(toggle).toBeChecked();
  await page.locator("#planSelect").selectOption(originalId);
  await expect(toggle).not.toBeChecked();
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.locator(".care-exception")).toHaveText("Geht selbstständig · Danach zur Bücherei");
});

test("korrigiert eine ungültige Bestandszeit paarweise und stellt gemischte Tage um", async ({ page }) => {
  const state = createState(3);
  state.version = 4;
  const plan = state.plans[0];
  plan.layout = { output: "care" };
  plan.groups[0].day = "Mo.";
  plan.groups[0].time = "14:00–13:00";
  plan.groups[1].day = "";
  plan.groups[1].time = "Nach der Pause";
  plan.groups[2].day = "Nach Absprache";
  await seedState(page, state);
  await page.goto("/");
  const group = page.locator(".editor-group").first();
  await expect(group.locator(".interval-error")).toBeVisible();
  await group.getByLabel("Ende", { exact: true }).fill("12:30");
  await group.getByRole("button", { name: "Zeit übernehmen" }).click();
  await expect(group.locator(".interval-error")).toHaveText("Das Ende muss nach dem Beginn liegen.");
  await page.locator("#outputFormat").selectOption("week");
  await expect(group.getByLabel("Ende", { exact: true })).toHaveValue("12:30");
  await group.getByLabel("Beginn", { exact: true }).fill("12:00");
  await group.getByLabel("Ende", { exact: true }).press("Enter");
  await expect(group.locator(".editor-group-summary")).toContainText("12:00–12:30");
  await expect(page.locator(".editor-group").nth(1).locator(".editor-group-summary")).toContainText("Nach der Pause");

  await page.getByText("Mehrere oder ungeklärte Unterrichtstage").click();
  await expect(page.locator("#legacyDayList li")).toHaveText([
    "12:00 – 12:30 Uhr · Mo.", "Nach der Pause · Tag offen", /Nach Absprache$/
  ]);
  await page.locator("#conversionDay").selectOption("Mittwoch");
  await page.locator("#metaRoom").fill("Raum Birke");
  await page.locator("#consolidateSchedule").click();
  await page.getByRole("dialog").getByRole("button", { name: "Umstellen" }).click();
  await expect(page.locator("#metaDay")).toHaveValue("Mittwoch");
  await expect(page.locator("#legacySchedule")).toBeHidden();
  await page.locator("#undoBtn").click();
  await expect(page.locator("#legacySchedule")).toBeVisible();
  await expect(page.locator("#legacyDayList li").first()).toContainText("Mo.");
});

test("übernimmt Änderungen im zweiten Tab und schützt einen neueren Speicherstand", async ({ page, context }) => {
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/");
  await page.getByLabel("Betreuungshinweise anzeigen").uncheck();
  await expect(other.getByLabel("Betreuungshinweise anzeigen")).not.toBeChecked();
  const future = await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key));
    state.version = 99;
    const raw = JSON.stringify(state);
    localStorage.setItem(key, raw);
    return raw;
  }, STORAGE_KEY);
  await other.getByLabel("Betreuungshinweise anzeigen").click();
  await expect(other.getByLabel("Betreuungshinweise anzeigen")).not.toBeChecked();
  await expect.poll(() => other.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBe(future);
  await expect(other.locator("#saveStatus")).toContainText("konnte nicht gespeichert werden");
});

test("zeigt Kinder kompakt an und korrigiert die Klasse per Tastatur am selben Platz", async ({ page }) => {
  await seedState(page, createCareState());
  await page.goto("/");
  const firstGroup = page.locator(".editor-group").first();
  const firstStudent = firstGroup.locator(".editor-student").first();
  const summary = firstStudent.locator(".student-edit > summary");
  await expect(summary).toContainText("Liv Abendroth");
  await expect(summary).toContainText("2a");
  await expect(firstStudent.getByLabel("Klasse", { exact: true })).toBeHidden();
  await expect(firstGroup.getByRole("button", { name: "Kind hinzufügen" })).toBeVisible();
  const compactHeight = await firstStudent.evaluate((row) => row.getBoundingClientRect().height);
  expect(compactHeight).toBeLessThan(51);
  await summary.press("Enter");
  await summary.press("Tab");
  await page.keyboard.press("Tab");
  const classField = firstStudent.getByLabel("Klasse", { exact: true });
  await expect(classField).toBeFocused();
  await classField.fill("3c");
  await classField.press("Enter");
  await expect(summary).toContainText("3c");
  await expect(page.locator("#pages .care-class").first()).toHaveText("3c");
  await summary.press("Enter");
  await expect(classField).toBeHidden();

  const childWithException = page.locator(".editor-group").nth(1);
  await childWithException.locator(".editor-group-summary").click();
  await expect(childWithException.locator(".student-summary-exception").first()).toHaveText("Geht selbstständig");
});

test("zeigt den neuen Arbeitsplatz nebeneinander und bei 375 px in beiden Ansichten", async ({ page }) => {
  await mkdir("output/evidence", { recursive: true });
  await seedState(page, createCareState());
  await page.setViewportSize({ width: 1440, height: 1240 });
  await page.goto("/");
  await expect(page.locator(".care-card")).toHaveCount(7);
  await expect(page.locator(".page")).toHaveCount(1);
  const physicalPage = page.locator(".page");
  await expect(physicalPage).toHaveCSS("padding-top", "37.7953px");
  await expect(page.locator("#pages .care-name").first()).toHaveCSS("font-size", "15.3333px");
  await expect(page.locator("#pages .care-exception").first()).toHaveCSS("border-top-style", "solid");
  await page.screenshot({ path: "output/evidence/betreuung-desktop.png" });
  await page.setViewportSize({ width: 375, height: 950 });
  await page.locator("#editViewBtn").click();
  await expect(page.locator("#metaDay")).toBeVisible();
  await expect(page.locator("#printBtn")).toBeVisible();
  await page.locator("#planMenu > summary").click();
  await expect(page.locator("#exportBtn")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.locator("#planMenu > summary").press("Escape");
  await page.locator("#groups-title").click();
  await page.screenshot({ path: "output/evidence/betreuung-mobil-editor.png" });
  await page.locator("#previewViewBtn").click();
  const toggle = page.getByLabel("Betreuungshinweise anzeigen");
  const list = page.getByRole("region", { name: "Betreuungsliste" });
  const pages = page.locator("#pages");
  await expect(toggle).toBeVisible();
  await expect(list.locator(".care-schedule")).toHaveText("Freitag · Klangraum 4");
  await expect(list.locator(".care-name")).toHaveCount(21);
  await expect(list.locator(".care-name").first()).toHaveCSS("font-size", "16px");
  await expect(list.locator(".care-exception")).toHaveCount(3);
  await expect(pages).toBeHidden();
  await expect(page.locator(".toolbar-pages")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: "output/evidence/betreuung-mobil-liste.png" });

  await toggle.uncheck();
  await expect(list.locator(".care-exception")).toHaveCount(0);
  await page.evaluate(() => { window.print = () => { document.body.dataset.printed = "yes"; }; });
  await page.locator("#printBtn").click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await page.emulateMedia({ media: "print" });
  await expect(list).toBeHidden();
  await expect(pages).toBeVisible();
  await expect(pages.locator(".care-name")).toHaveCount(21);
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "Druckansicht", exact: true }).click();
  await expect(pages).toBeVisible();
  await expect(list).toBeHidden();
  await expect(pages.locator(".care-exception")).toHaveCount(0);
  await expect(toggle).not.toBeChecked();
  for (const output of ["week", "attendance", "groups"]) {
    await page.locator("#outputFormat").selectOption(output);
    await expect(toggle).toBeHidden();
    await expect(page.locator("#careViewSwitch")).toBeHidden();
  }
  await page.locator("#outputFormat").selectOption("care");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(pages.locator(".care-exception")).toHaveCount(3);
  await page.screenshot({ path: "output/evidence/betreuung-mobil-vorschau.png" });
  await page.locator("#viewMenu > summary").click();
  const rule = page.locator(".care-rule").first();
  const ruleColor = await rule.evaluate((element) => getComputedStyle(element).color);
  await page.getByLabel("Dunkler Arbeitsplatz").check();
  await expect(page.locator("#app-shell")).toHaveAttribute("data-theme", "dark");
  await expect(physicalPage).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(rule).toHaveCSS("color", ruleColor);
  await expect(pages.locator(".care-card")).toHaveCount(7);
  await expect(physicalPage).toHaveCSS("padding-top", "37.7953px");
});
