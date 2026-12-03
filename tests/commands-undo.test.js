import { beforeEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEYS } from "../js/config.js";
import { COMMAND_HANDLERS } from "../js/commands.js";
import { normalizeAppState } from "../js/normalization.js";
import {
  dispatch,
  getActivePlan,
  getPlans,
  getState,
  getUndoDepth,
  initialiseState,
  subscribe,
  undo
} from "../js/state.js";

function createRichState() {
  return normalizeAppState({
    version: 3,
    revision: 4,
    updatedAt: "2026-01-01T00:00:00.000Z",
    activePlanId: "plan-1",
    minRows: 6,
    plans: [
      {
        id: "plan-1",
        name: "Plan Eins",
        meta: {
          title: "Alter Titel",
          teacher: "Lehrkraft",
          location: "Raum 1",
          term: "2025"
        },
        groups: [
          {
            id: "group-1",
            day: "Mittwoch",
            time: "15:00",
            students: [
              { id: "student-1", name: "Zed", className: "3 a" },
              { id: "student-2", name: "Ada", className: "2 b" }
            ]
          },
          {
            id: "group-2",
            day: "Dienstag",
            time: "16:00",
            students: [{ id: "student-3", name: "Berta", className: "4 c" }]
          }
        ]
      },
      {
        id: "plan-2",
        name: "Plan Zwei",
        meta: {},
        groups: []
      }
    ]
  });
}

function memoryStorage(state) {
  const values = new Map([[STORAGE_KEYS.state, JSON.stringify(state)]]);
  return {
    values,
    fail: false,
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (this.fail) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key)
  };
}

function domainState(state) {
  return {
    plans: state.plans,
    activePlanId: state.activePlanId,
  };
}

const undoableCommands = [
  ["Plan auswählen", { type: "plan/select", payload: { planId: "plan-2" } }],
  ["Plan erstellen", { type: "plan/create", payload: { name: "Neu" } }],
  ["Plan duplizieren", { type: "plan/duplicate", payload: { planId: "plan-1" } }],
  ["Plan löschen", { type: "plan/delete", payload: { planId: "plan-1" } }],
  ["Plan leeren", { type: "plan/clear", payload: { planId: "plan-1" } }],
  ["Unterrichtstag umstellen", { type: "plan/consolidateSchedule", payload: { day: "Freitag", room: "Raum Violett" } }],
  ["Plan zurücksetzen", { type: "plan/reset", payload: { planId: "plan-1" } }],
  ["Planname", { type: "plan/nameSet", payload: { name: "Neuer Name" } }],
  ["Metadaten", { type: "meta/set", payload: { field: "title", value: "Neu" } }],
  ["Mindestzeilen", { type: "minRows/set", payload: { value: 9 } }],
  ["Ausgabeformat", { type: "layout/set", payload: { field: "output", value: "week" } }],
  ["Gestaltung", { type: "appearance/set", payload: { field: "colorIntensity", value: 40 } }],
  ["Gruppe hinzufügen", { type: "group/add", payload: { day: "Freitag", time: "18:00" } }],
  ["Gruppe verschieben", { type: "group/move", payload: { groupId: "group-2", offset: -1 } }],
  ["Gruppen nach Stundenplan sortieren", { type: "groups/sortSchedule" }],
  ["Gruppe sortieren", { type: "group/sort", payload: { groupId: "group-1" } }],
  ["Gruppe entfernen", { type: "group/remove", payload: { groupId: "group-1" } }],
  ["Gruppe bearbeiten", { type: "group/update", payload: { groupId: "group-1", field: "time", value: "19:00" } }],
  ["Teilnehmende hinzufügen", { type: "student/add", payload: { groupId: "group-1", student: { name: "Clara", className: "5 a" } } }],
  ["Mehrere Teilnehmende hinzufügen", { type: "student/addMany", payload: { groupId: "group-1", students: [{ name: "Clara" }, { name: "Dora" }] } }],
  ["Person verschieben", { type: "student/move", payload: { groupId: "group-1", studentId: "student-2", offset: -1 } }],
  ["Teilnehmende in Gruppe verschieben", { type: "student/moveToGroup", payload: { sourceGroupId: "group-1", targetGroupId: "group-2", studentId: "student-1" } }],
  ["Person entfernen", { type: "student/remove", payload: { groupId: "group-1", studentId: "student-1" } }],
  ["Person bearbeiten", { type: "student/update", payload: { groupId: "group-1", studentId: "student-1", field: "name", value: "Zelda" } }],
  ["Import", {
    type: "import/add",
    payload: {
      kind: "single",
      plans: [{ id: "import-plan", name: "Import", meta: {}, groups: [] }]
    }
  }]
];

let storage;

beforeEach(() => {
  const state = createRichState();
  storage = memoryStorage(state);
  initialiseState(state, { storage });
});

describe("Command-Undo", () => {
  it("weist ein Ende vor dem Beginn zurück und speichert eine Verschiebung als Zeitpaar", () => {
    const groupId = "group-1";
    dispatch({ type: "group/update", payload: { groupId, field: "time", value: "14:00–14:30" } });
    const before = getState();
    const persistedBefore = storage.values.get(STORAGE_KEYS.state);
    expect(dispatch({ type: "group/update", payload: { groupId, field: "end", value: "13:00" } }).ok).toBe(false);
    expect(getState()).toEqual(before);
    expect(storage.values.get(STORAGE_KEYS.state)).toBe(persistedBefore);
    expect(dispatch({
      type: "group/update", payload: { groupId, field: "interval", value: { start: "12:30", end: "13:00" } }
    }).ok).toBe(true);
    expect(getActivePlan().groups[0]).toMatchObject({ start: "12:30", end: "13:00" });
    undo();
    expect(getActivePlan().groups[0]).toMatchObject({ start: "14:00", end: "14:30" });
  });

  it("deckt jeden fachlichen Mutation-Command ab", () => {
    expect(new Set(undoableCommands.map(([, command]) => command.type)))
      .toEqual(new Set(Object.keys(COMMAND_HANDLERS)));
  });

  it.each(undoableCommands)("macht %s vollständig rückgängig", (_label, command) => {
    const before = domainState(getState());

    const result = dispatch(command);
    expect(result).toMatchObject({ ok: true, changed: true });
    expect(getUndoDepth()).toBe(1);

    const undone = undo();
    expect(undone).toMatchObject({ ok: true, changed: true });
    expect(domainState(getState())).toEqual(before);
    expect(getUndoDepth()).toBe(0);
  });

  it("stellt beim Undo eines gelöschten Plans auch dessen Aktivierung wieder her", () => {
    dispatch({ type: "plan/delete", payload: { planId: "plan-1" } });
    expect(getState().activePlanId).toBe("plan-2");

    undo();

    expect(getState().activePlanId).toBe("plan-1");
    expect(getPlans().some((plan) => plan.id === "plan-1")).toBe(true);
  });

  it("legt für wirkungslose oder fehlgeschlagene Commands keinen Undo-Schritt an", () => {
    const noop = dispatch({
      type: "group/move",
      payload: { groupId: "group-1", offset: -1 }
    });
    const failed = dispatch({
      type: "student/remove",
      payload: { groupId: "group-1", studentId: "fehlt" }
    });

    expect(noop).toMatchObject({ ok: true, changed: false });
    expect(failed).toMatchObject({ ok: false, changed: false });
    expect(getUndoDepth()).toBe(0);
  });

  it("hält State und Undo bei einem Persistenzfehler atomar", () => {
    const before = getState();
    storage.fail = true;

    const failedChange = dispatch({
      type: "meta/set",
      payload: { field: "title", value: "Darf nicht bleiben" }
    });

    expect(failedChange.ok).toBe(false);
    expect(getState()).toEqual(before);
    expect(getUndoDepth()).toBe(0);

    storage.fail = false;
    dispatch({ type: "meta/set", payload: { field: "title", value: "Gespeichert" } });
    const changed = getState();
    expect(getUndoDepth()).toBe(1);

    storage.fail = true;
    const failedUndo = undo();
    expect(failedUndo.ok).toBe(false);
    expect(getState()).toEqual(changed);
    expect(getUndoDepth()).toBe(1);
  });

  it("gibt über Selektoren und Subscription-Events nur unabhängige Snapshots heraus", () => {
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);
    const plans = getPlans();
    const activePlan = getActivePlan();
    plans[0].name = "Extern mutiert";
    activePlan.meta.title = "Extern mutiert";

    dispatch({ type: "meta/set", payload: { field: "term", value: "2026" } });
    const eventState = listener.mock.calls[0][0].state;
    eventState.plans[0].name = "Auch extern mutiert";
    unsubscribe();

    expect(getActivePlan().name).toBe("Plan Eins");
    expect(getActivePlan().meta.title).toBe("Alter Titel");
  });
});
