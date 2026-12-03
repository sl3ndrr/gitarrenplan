import { afterEach, beforeEach, expect, it } from "vitest";
import { STORAGE_KEYS } from "../js/config.js";
import { analyseSchedule } from "../js/features/overview.js";
import { buildBackupExport, importPlansFromText } from "../js/features/data-transfer.js";
import { effectiveGroupDay, normalizeAppState, normalizeImportPayload } from "../js/normalization.js";
import { render } from "../js/render.js";
import { dispatch, getActivePlan, getState, initialiseState, redo, undo } from "../js/state.js";
import { loadState } from "../js/storage.js";
import { mountAppFixture } from "./dom-fixture.js";

function oldState(days) {
  return {
    version: 4, revision: 3, activePlanId: "plan-a", updatedAt: "2026-10-19T13:00:00Z",
    plans: [{
      id: "plan-a", name: "Gitarrenkurs", meta: { location: "Schule am Silberbach" },
      layout: { output: "week", showNotes: true },
      groups: days.map((day, i) => ({ id: "g" + i, day, time: i === 1 ? "Nach der Pause" : "14:00–14:30" }))
    }]
  };
}

function change(type, payload) {
  expect(dispatch({ type, payload }).ok).toBe(true);
}

beforeEach(() => {
  localStorage.clear();
  mountAppFixture();
});
afterEach(() => localStorage.clear());

it.each([3, 4])("migriert State V%s ohne automatische Raumannahme und erhält die Ausgabe", (version) => {
  const state = { ...oldState(["Do.", "donnerstags"]), version };
  localStorage.setItem(STORAGE_KEYS.state, JSON.stringify(state));
  const loaded = loadState(localStorage);
  expect(loaded.version).toBe(5);
  const [plan] = loaded.plans;
  expect(plan.meta).toMatchObject({ day: "Donnerstag", room: "", location: "Schule am Silberbach", scheduleMode: "single" });
  expect(plan.layout).toMatchObject({ output: "week", showNotes: true });
  expect(plan.groups.every((group) => !Object.hasOwn(group, "day"))).toBe(true);
  expect(plan.groups[1]).toMatchObject({ label: "Nach der Pause", start: "", end: "" });
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.state))).toEqual(loaded);
});

it.each([["Mo.", "", "Nach Absprache"], ["Montag", "Dienstag"], ["Wechselt", "Wechselt"]])(
  "erhält uneinheitliche und freie Bestandswerte (%j)", (...days) => {
    const plan = normalizeAppState(oldState(days)).plans[0];
    expect(plan.meta).toMatchObject({ scheduleMode: "legacy", day: "", room: "" });
    expect(plan.groups.map((group) => group.day)).toEqual(days);
  }
);

it("stellt eine gemischte Folge atomar um, prüft den gemeinsamen Tag und erhält die Reihenfolge bis zur Sortierung", () => {
  const state = oldState(["Mo.", "Nach der Pause", "Dienstag"]);
  state.plans[0].groups[2].time = "13:45–14:15";
  initialiseState(state);
  const original = getActivePlan();
  change("plan/consolidateSchedule", { day: "Freitag", room: "Raum Klee" });
  const plan = getActivePlan();
  expect(plan.meta).toMatchObject({ day: "Freitag", room: "Raum Klee", scheduleMode: "single" });
  expect(plan.groups.map(({ id }) => id)).toEqual(["g0", "g1", "g2"]);
  const effective = plan.groups.map((group) => ({ ...group, day: effectiveGroupDay(plan, group) }));
  expect(analyseSchedule(effective).overlaps).toHaveLength(1);
  expect(undo().ok).toBe(true);
  expect(getActivePlan()).toEqual(original);
  expect(redo().ok).toBe(true);
  change("groups/sortSchedule");
  expect(getActivePlan().groups.map(({ id }) => id)).toEqual(["g2", "g0", "g1"]);
  change("meta/set", { field: "day", value: "Samstag" });
  expect(getActivePlan().groups.map((group) => effectiveGroupDay(getActivePlan(), group))).toEqual(["Samstag", "Samstag", "Samstag"]);
});

it("speichert Ausnahmen und Schalter pro Plan und zeigt nur die individuellen Hinweise im Papier", () => {
  initialiseState(loadState(localStorage));
  const planId = getActivePlan().id;
  expect(getActivePlan().layout).toMatchObject({ output: "care", showCareInstructions: true });
  change("group/add", { label: "Gruppe Moos", start: "14:00", end: "14:30", careRule: "send", careNote: "Eingang am Hof" });
  const groupId = getActivePlan().groups[0].id;
  change("student/addMany", { groupId, students: [{ name: "Malin Kiesel", careRule: "independent", careNote: "Danach abholen" }, { name: "Silas Winde" }] });
  render();
  const pages = document.getElementById("pages");
  expect([...pages.querySelectorAll(".care-rule")].map((item) => item.textContent)).toEqual(["Bitte schicken · Eingang am Hof"]);
  expect([...pages.querySelectorAll(".care-exception")].map((item) => item.textContent)).toEqual(["Geht selbstständig · Danach abholen"]);
  change("layout/set", { field: "showNotes", value: true });
  change("layout/set", { field: "showCareInstructions", value: false });
  render();
  expect(pages.querySelector(".care-rule, .care-exception")).toBeNull();
  expect(pages.innerHTML).not.toContain("abholen");
  expect(pages.querySelectorAll(".care-writing-space")).toHaveLength(2);
  expect(document.querySelector('#groupEditor [data-field="careNote"][data-student-id]').value).toBe("Danach abholen");
  change("plan/duplicate");
  expect(getActivePlan().layout.showCareInstructions).toBe(false);
  change("plan/reset");
  expect(getActivePlan().layout).toMatchObject({ output: "care", showCareInstructions: true });
  change("plan/select", { planId });
  const backup = buildBackupExport().data;
  expect(backup.version).toBe(4);
  const imported = normalizeImportPayload(backup);
  expect(imported.plans[0].layout.showCareInstructions).toBe(false);
  expect(imported.plans[0].groups[0].students.map(({ name, careRule }) => [name, careRule]))
    .toEqual([["Malin Kiesel", "independent"], ["Silas Winde", ""]]);
  change("import/add", { ...imported, replace: true });
  expect(getActivePlan().groups[0].students).toHaveLength(2);
  expect(undo().ok).toBe(true);
  expect(getActivePlan().id).toBe(planId);
  expect(loadState(localStorage).plans.find((plan) => plan.id === planId).layout.showCareInstructions).toBe(false);
});

it("lehnt verpackte und entpackte HTML-Entwürfe ab, bevor Kinder verloren gehen können", () => {
  initialiseState(loadState(localStorage));
  const plan = { groups: [{ members: [{ name: "Tilda Farn" }] }] };
  const before = getState();
  for (const payload of [plan, [plan], { app: "Gitarrenplan", version: 2, plans: [plan] }]) {
    const result = importPlansFromText(JSON.stringify(payload));
    expect(result.ok).toBe(false);
    expect(result.error.message).toMatch(/HTML-Vorlage/);
    expect(getState()).toEqual(before);
  }
  expect(dispatch({ type: "import/add", payload: { plans: [plan], replace: true } }).ok).toBe(false);
  expect(getState()).toEqual(before);
});
