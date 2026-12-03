import { DATA_LIMITS, DEFAULT_APPEARANCE, DEFAULT_META, DEFAULT_LAYOUT, WEEKDAYS } from "./config.js";
import {
  createDefaultPlan,
  effectiveGroupDay,
  normalizeAppearance,
  normalizeCareRule,
  normalizeGroupTime,
  normalizeImportPayload,
  normalizeLayout,
  normalizeSingleLineText
} from "./normalization.js";
import {
  clone,
  createGroupId,
  createPlanId,
  createStudentId,
  moveItem
} from "./utils.js";

const RENDER_ALL = Object.freeze({
  pages: true,
  planSelect: true,
  groupSelect: true,
  editor: true
});
const RENDER_PAGES = Object.freeze({ pages: true });
const RENDER_PLAN_SELECT = Object.freeze({ planSelect: true });
const RENDER_GROUPS = Object.freeze({ pages: true, groupSelect: true });

export class CommandValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "CommandValidationError";
    this.code = "COMMAND_INVALID";
  }
}

function notice(message, type = "success") {
  return { message, type };
}

function activePlan(draft) {
  const plan = draft.plans.find((item) => item.id === draft.activePlanId);
  if (!plan) {
    throw new CommandValidationError("Der aktive Plan existiert nicht.");
  }
  return plan;
}

function findPlan(draft, planId) {
  const plan = draft.plans.find((item) => item.id === planId);
  if (!plan) {
    throw new CommandValidationError("Der ausgewählte Plan existiert nicht.");
  }
  return plan;
}

function findGroup(plan, groupId) {
  const group = plan.groups.find((item) => item.id === groupId);
  if (!group) {
    throw new CommandValidationError("Die ausgewählte Gruppe existiert nicht.");
  }
  return group;
}

function findStudent(group, studentId) {
  const student = group.students.find((item) => item.id === studentId);
  if (!student) {
    throw new CommandValidationError("Die ausgewählte Person existiert nicht.");
  }
  return student;
}

function requiredText(value, message, maxLength = DATA_LIMITS.metadataLength) {
  const text = normalizeSingleLineText(value, { fallback: "", maxLength });
  if (!text) {
    throw new CommandValidationError(message);
  }
  return text;
}

function define(label, mutate) {
  return Object.freeze({ label, mutate });
}

function createStudent(source) {
  return {
    id: createStudentId(),
    name: requiredText(source?.name, "Bitte einen Namen eingeben.", DATA_LIMITS.personNameLength),
    className: normalizeSingleLineText(source?.className),
    careRule: normalizeCareRule(source?.careRule),
    careNote: normalizeSingleLineText(source?.careNote)
  };
}

function validateGroupTime(source) {
  const interval = normalizeGroupTime(source);
  const { start, end, label } = interval;
  const hasClock = Boolean(source.start || source.end || start || end);
  if ((hasClock && !(start && end)) || (!hasClock && !label)) {
    throw new CommandValidationError("Gib Beginn und Ende oder eine Gruppenbezeichnung ein.");
  }
  if (start && start >= end) {
    throw new CommandValidationError("Das Ende muss nach dem Beginn liegen.");
  }
  return interval;
}

export const COMMAND_HANDLERS = Object.freeze({
  "plan/select": define("Plan auswählen", (draft, payload) => {
    const plan = findPlan(draft, payload?.planId);
    draft.activePlanId = plan.id;
    return { render: RENDER_ALL };
  }),

  "plan/create": define("Plan erstellen", (draft, payload) => {
    const plan = createDefaultPlan(payload?.name || "Neuer Gitarrenunterricht-Plan");
    draft.plans.push(plan);
    draft.activePlanId = plan.id;
    return {
      render: RENDER_ALL,
      notification: notice("Plan „" + plan.name + "“ erstellt ✓"),
      value: { planId: plan.id }
    };
  }),

  "plan/duplicate": define("Plan duplizieren", (draft, payload) => {
    const source = findPlan(draft, payload?.planId || draft.activePlanId);
    const duplicate = {
      ...clone(source),
      id: createPlanId(),
      name: source.name + " – Kopie",
      updatedAt: new Date().toISOString()
    };
    draft.plans.push(duplicate);
    draft.activePlanId = duplicate.id;
    return {
      render: RENDER_ALL,
      notification: notice("Plan dupliziert ✓"),
      value: { planId: duplicate.id }
    };
  }),

  "plan/delete": define("Plan löschen", (draft, payload) => {
    if (draft.plans.length <= 1) {
      throw new CommandValidationError("Der letzte vorhandene Plan kann nicht gelöscht werden.");
    }
    const plan = findPlan(draft, payload?.planId || draft.activePlanId);
    draft.plans = draft.plans.filter((item) => item.id !== plan.id);
    draft.activePlanId = draft.plans[0].id;
    return { render: RENDER_ALL, notification: notice("Plan gelöscht") };
  }),

  "plan/clear": define("Plan leeren", (draft, payload) => {
    const plan = findPlan(draft, payload?.planId || draft.activePlanId);
    plan.groups = [];
    return { render: RENDER_GROUPS, notification: notice("Plan geleert") };
  }),

  "plan/reset": define("Plan zurücksetzen", (draft, payload) => {
    const plan = findPlan(draft, payload?.planId || draft.activePlanId);
    plan.name = "Gitarrenunterricht";
    plan.meta = clone(DEFAULT_META);
    plan.appearance = clone(DEFAULT_APPEARANCE);
    plan.layout = clone(DEFAULT_LAYOUT);
    plan.groups = [];
    return { render: RENDER_ALL, notification: notice("Plan zurückgesetzt") };
  }),

  "plan/nameSet": define("Planname ändern", (draft, payload) => {
    activePlan(draft).name = normalizeSingleLineText(payload?.name, {
      fallback: "Unbenannter Plan",
      maxLength: DATA_LIMITS.planNameLength
    });
    return { render: RENDER_PLAN_SELECT };
  }),

  "meta/set": define("Metadaten ändern", (draft, payload) => {
    const field = payload?.field;
    if (!Object.hasOwn(DEFAULT_META, field) || field === "scheduleMode") {
      throw new CommandValidationError("Unbekanntes Metadatenfeld.");
    }
    const plan = activePlan(draft);
    if (field === "day") {
      if (plan.meta.scheduleMode === "legacy" || (payload.value && !WEEKDAYS.includes(payload.value))) {
        throw new CommandValidationError("Wähle einen Unterrichtstag aus der Liste.");
      }
      plan.meta.day = payload.value || "";
      return { render: RENDER_ALL };
    }
    plan.meta[field] = normalizeSingleLineText(payload?.value, {
      fallback: field === "title" ? DEFAULT_META.title : "",
      maxLength: field === "teacher"
        ? DATA_LIMITS.personNameLength
        : DATA_LIMITS.metadataLength
    });
    return { render: RENDER_PAGES };
  }),

  "plan/consolidateSchedule": define("Auf einen Unterrichtstag umstellen", (draft, payload) => {
    const plan = activePlan(draft);
    const room = requiredText(payload?.room, "Gib den Unterrichtsraum ein.");
    if (plan.meta.scheduleMode !== "legacy" || !WEEKDAYS.includes(payload?.day)) {
      throw new CommandValidationError("Wähle einen Unterrichtstag aus der Liste.");
    }
    Object.assign(plan.meta, { scheduleMode: "single", day: payload.day, room });
    plan.groups.forEach((group) => { delete group.day; });
    return { render: RENDER_ALL };
  }),

  "minRows/set": define("Mindestzeilen ändern", (draft, payload) => {
    activePlan(draft).layout.minRows = payload?.value;
    return { render: RENDER_PAGES };
  }),

  "layout/set": define("Ausgabeformat ändern", (draft, payload) => {
    const field = payload?.field;
    if (!Object.hasOwn(DEFAULT_LAYOUT, field) || field === "minRows") {
      throw new CommandValidationError("Unbekannte Ausgabeoption.");
    }
    const plan = activePlan(draft);
    plan.layout = normalizeLayout({ ...plan.layout, [field]: payload.value });
    return { render: { pages: true, editor: true } };
  }),

  "appearance/set": define("Gestaltung ändern", (draft, payload) => {
    const field = payload?.field;
    if (!["colorIntensity", "showOccupancy", "titleBoxPadding"].includes(field)) {
      throw new CommandValidationError("Unbekannte Gestaltungsoption.");
    }

    const plan = activePlan(draft);
    plan.appearance = normalizeAppearance({
      ...plan.appearance,
      [field]: payload?.value
    });
    return { render: RENDER_PAGES };
  }),

  "group/add": define("Gruppe hinzufügen", (draft, payload) => {
    const interval = validateGroupTime(payload ?? {});
    const plan = activePlan(draft);
    const group = {
      id: createGroupId(),
      ...(plan.meta.scheduleMode === "legacy" ? { day: normalizeSingleLineText(payload?.day) } : {}),
      ...interval,
      careRule: normalizeCareRule(payload?.careRule),
      careNote: normalizeSingleLineText(payload?.careNote),
      students: []
    };
    plan.groups.push(group);
    return {
      render: RENDER_GROUPS,
      notification: notice("Gruppe hinzugefügt ✓"),
      value: { groupId: group.id }
    };
  }),

  "group/move": define("Gruppe verschieben", (draft, payload) => {
    const plan = activePlan(draft);
    const from = plan.groups.findIndex((item) => item.id === payload?.groupId);
    if (from < 0) {
      throw new CommandValidationError("Die ausgewählte Gruppe existiert nicht.");
    }
    const to = Number.isInteger(payload?.toIndex)
      ? payload.toIndex
      : from + Number(payload?.offset || 0);
    if (!moveItem(plan.groups, from, to)) {
      return { changed: false };
    }
    return { render: RENDER_GROUPS, notification: notice("Gruppe verschoben ✓") };
  }),

  "groups/sortSchedule": define("Gruppen nach Uhrzeit sortieren", (draft) => {
    const plan = activePlan(draft);
    const dayIndex = (day) => WEEKDAYS.includes(day) ? WEEKDAYS.indexOf(day) : WEEKDAYS.length;
    const timeKey = (group) => group.start && group.start < group.end ? group.start : "99:99";
    plan.groups.sort((a, b) => dayIndex(effectiveGroupDay(plan, a)) - dayIndex(effectiveGroupDay(plan, b))
      || timeKey(a).localeCompare(timeKey(b), "de"));
    return { render: RENDER_GROUPS };
  }),

  "group/sort": define("Gruppe sortieren", (draft, payload) => {
    const group = findGroup(activePlan(draft), payload?.groupId);
    if (group.students.length < 2) {
      return {
        changed: false,
        notification: notice("Nichts zu sortieren.", "error"),
        notifyOnNoop: true
      };
    }
    const before = group.students.map((student) => student.id).join("\u0000");
    const surname = (name) => name.split(" ").at(-1);
    const key = payload?.surname ? surname : (name) => name;
    group.students.sort((first, second) => key(first.name).localeCompare(key(second.name), "de")
      || first.name.localeCompare(second.name, "de"));
    if (before === group.students.map((student) => student.id).join("\u0000")) {
      return {
        changed: false,
        notification: notice("Die Gruppe ist bereits in dieser Reihenfolge sortiert."),
        notifyOnNoop: true
      };
    }
    return { render: RENDER_PAGES, notification: notice(payload?.surname ? "Nach Nachname sortiert ✓" : "Alphabetisch sortiert ✓") };
  }),

  "group/remove": define("Gruppe entfernen", (draft, payload) => {
    const plan = activePlan(draft);
    findGroup(plan, payload?.groupId);
    plan.groups = plan.groups.filter((item) => item.id !== payload.groupId);
    return { render: RENDER_GROUPS, notification: notice("Gruppe entfernt") };
  }),

  "group/update": define("Gruppe bearbeiten", (draft, payload) => {
    const plan = activePlan(draft);
    const group = findGroup(plan, payload?.groupId);
    if (payload?.field === "day") {
      if (plan.meta.scheduleMode !== "legacy") {
        throw new CommandValidationError("Ändere den Unterrichtstag im Plankopf.");
      }
      group.day = normalizeSingleLineText(payload.value);
    } else if (payload?.field === "time") {
      Object.assign(group, validateGroupTime({ time: payload.value }));
    } else if (payload?.field === "interval") {
      const { start, end } = payload.value ?? {};
      if (typeof start !== "string" || typeof end !== "string") {
        throw new CommandValidationError("Gib Beginn und Ende gemeinsam ein.");
      }
      Object.assign(group, validateGroupTime({ start, end, label: group.label }));
    } else if (["start", "end"].includes(payload?.field)) {
      Object.assign(group, validateGroupTime({ ...group, time: "", [payload.field]: payload.value }));
    } else if (payload?.field === "label") {
      Object.assign(group, normalizeGroupTime({ ...group, time: "", label: payload.value }));
    } else if (payload?.field === "careRule") {
      group.careRule = normalizeCareRule(payload.value);
    } else if (payload?.field === "careNote") {
      group.careNote = normalizeSingleLineText(payload.value);
    } else {
      throw new CommandValidationError("Unbekanntes Gruppenfeld.");
    }
    return { render: RENDER_GROUPS, notification: notice("Gespeichert ✓") };
  }),

  "student/add": define("Teilnehmende hinzufügen", (draft, payload) => {
    const student = createStudent(payload?.student);
    const group = findGroup(activePlan(draft), payload?.groupId);
    group.students.push(student);
    return {
      render: RENDER_PAGES,
      notification: notice(student.name + " hinzugefügt ✓"),
      value: { studentId: student.id }
    };
  }),

  "student/addMany": define("Mehrere Teilnehmende hinzufügen", (draft, payload) => {
    const group = findGroup(activePlan(draft), payload?.groupId);
    if (!Array.isArray(payload.students) || !payload.students.length
      || group.students.length + payload.students.length > DATA_LIMITS.studentsPerGroup) {
      throw new CommandValidationError("Prüfe die Anzahl der Teilnehmenden. Pro Gruppe sind höchstens 100 möglich.");
    }
    group.students.push(...payload.students.map(createStudent));
    return { render: RENDER_PAGES, notification: notice(payload.students.length + " Teilnehmende hinzugefügt ✓") };
  }),

  "student/move": define("Person verschieben", (draft, payload) => {
    const group = findGroup(activePlan(draft), payload?.groupId);
    const from = group.students.findIndex((item) => item.id === payload?.studentId);
    if (from < 0) {
      throw new CommandValidationError("Die ausgewählte Person existiert nicht.");
    }
    const to = Number.isInteger(payload?.toIndex)
      ? payload.toIndex
      : from + Number(payload?.offset || 0);
    if (!moveItem(group.students, from, to)) {
      return { changed: false };
    }
    return { render: RENDER_PAGES };
  }),

  "student/moveToGroup": define("Person in eine andere Gruppe verschieben", (draft, payload) => {
    const plan = activePlan(draft);
    const sourceGroup = findGroup(plan, payload?.sourceGroupId);
    const targetGroup = findGroup(plan, payload?.targetGroupId);
    if (sourceGroup.id === targetGroup.id) {
      return { changed: false };
    }
    const studentIndex = sourceGroup.students.findIndex(
      (item) => item.id === payload?.studentId
    );
    if (studentIndex < 0) {
      throw new CommandValidationError("Die ausgewählte Person existiert nicht.");
    }
    const [student] = sourceGroup.students.splice(studentIndex, 1);
    const to = Number.isInteger(payload.toIndex)
      ? Math.max(0, Math.min(targetGroup.students.length, payload.toIndex))
      : targetGroup.students.length;
    targetGroup.students.splice(to, 0, student);
    return {
      render: RENDER_PAGES,
      notification: notice(student.name + " verschoben ✓")
    };
  }),

  "student/remove": define("Person entfernen", (draft, payload) => {
    const group = findGroup(activePlan(draft), payload?.groupId);
    const student = findStudent(group, payload?.studentId);
    group.students = group.students.filter((item) => item.id !== student.id);
    return {
      render: RENDER_PAGES,
      notification: notice(student.name + " entfernt")
    };
  }),

  "student/update": define("Person bearbeiten", (draft, payload) => {
    const student = findStudent(
      findGroup(activePlan(draft), payload?.groupId),
      payload?.studentId
    );
    if (payload?.field === "name") {
      student.name = normalizeSingleLineText(payload.value, {
        fallback: student.name,
        maxLength: DATA_LIMITS.personNameLength
      });
    } else if (payload?.field === "className") {
      student.className = normalizeSingleLineText(payload.value, {
        fallback: "",
        maxLength: DATA_LIMITS.metadataLength
      });
    } else if (payload?.field === "careRule") {
      student.careRule = normalizeCareRule(payload.value);
    } else if (payload?.field === "careNote") {
      student.careNote = normalizeSingleLineText(payload.value);
    } else {
      throw new CommandValidationError("Unbekanntes Feld für Teilnehmende.");
    }
    return { render: RENDER_PAGES, notification: notice("Gespeichert ✓") };
  }),

  "import/add": define("Pläne importieren", (draft, payload) => {
    if (!Array.isArray(payload?.plans) || payload.plans.length === 0) {
      throw new CommandValidationError("Keine Pläne zum Importieren gefunden.");
    }
    const { plans } = normalizeImportPayload(payload.plans);
    if (payload.replace === true) {
      draft.plans = plans;
    } else {
      draft.plans.push(...plans);
    }
    draft.activePlanId = plans[0].id;
    const message = payload.kind === "all"
      ? plans.length + " Plan(e) importiert ✓"
      : "Plan „" + plans[0].name + "“ importiert ✓";
    return {
      render: RENDER_ALL,
      notification: notice(message),
      value: { count: plans.length, planId: plans[0].id }
    };
  })
});

export function getCommandDefinition(type) {
  return COMMAND_HANDLERS[type] || null;
}

