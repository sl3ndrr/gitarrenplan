import {
  APP_STATE_VERSION,
  APPEARANCE_LIMITS,
  CARE_RULES,
  DATA_LIMITS,
  DEFAULT_APPEARANCE,
  DEFAULT_META,
  DEFAULT_LAYOUT,
  DEFAULT_MIN_ROWS,
  WEEKDAYS,
  SUPPORTED_EXPORT_VERSIONS
} from "./config.js";
import {
  createGroupId,
  createPlanId,
  createStudentId
} from "./utils.js";

export class DataValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "DataValidationError";
    this.code = "INVALID_DATA";
  }
}

function isPlainObject(value) {
  if (!value || typeof value !== "object") {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function requireArray(value, label) {
  if (!Array.isArray(value)) {
    throw new DataValidationError(label + " muss eine Liste sein.");
  }

  return value;
}

function requirePlainObject(value, label) {
  if (!isPlainObject(value)) {
    throw new DataValidationError(label + " hat eine ungültige Struktur.");
  }

  return value;
}

function scalarToString(value, fallback) {
  if (typeof value === "string") {
    return value;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  if (typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }

  return fallback;
}

export function normalizeSingleLineText(value, {
  fallback = "",
  maxLength = DATA_LIMITS.metadataLength
} = {}) {
  const safeFallback = typeof fallback === "string" ? fallback : "";
  const text = scalarToString(value, safeFallback)
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[\t ]+/g, " ")
    .trim()
    .slice(0, maxLength);

  return text || safeFallback.slice(0, maxLength);
}

function uniqueId(value, usedIds, createId) {
  let candidate = normalizeSingleLineText(value, {
    fallback: "",
    maxLength: DATA_LIMITS.idLength
  });

  if (!candidate || usedIds.has(candidate)) {
    do {
      candidate = createId();
    } while (usedIds.has(candidate));
  }

  usedIds.add(candidate);
  return candidate;
}

function normalizeStudent(student, usedStudentIds) {
  const source = typeof student === "string"
    ? { name: student }
    : requirePlainObject(student, "Eine teilnehmende Person");

  return {
    id: uniqueId(source.id, usedStudentIds, createStudentId),
    name: normalizeSingleLineText(source.name, {
      fallback: "",
      maxLength: DATA_LIMITS.personNameLength
    }),
    className: normalizeSingleLineText(source.className, {
      fallback: "",
      maxLength: DATA_LIMITS.metadataLength
    }),
    ...normalizeCare(source)
  };
}

function recoverEntries(entries, normalize, discarded, kind) {
  return entries.flatMap((item) => {
    try {
      return [normalize(item)];
    } catch (error) {
      if (!discarded || !(error instanceof DataValidationError)) {
        throw error;
      }
      discarded[kind]++;
      return [];
    }
  });
}

export function normalizeWeekday(value) {
  const day = normalizeSingleLineText(value);
  const key = day.toLocaleLowerCase("de").replace(/\.$/, "");
  return WEEKDAYS.find((weekday) => {
    const full = weekday.toLocaleLowerCase("de");
    return key === full || key === full + "s" || key === full.slice(0, 2);
  }) || day;
}

export function normalizeClock(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
}

export function normalizeCareRule(rule) {
  return typeof rule === "string" && Object.hasOwn(CARE_RULES, rule) ? rule : "";
}

function normalizeCare(source) {
  return {
    careRule: normalizeCareRule(source.careRule),
    careNote: normalizeSingleLineText(source.careNote)
  };
}

export function effectiveGroupDay(plan, group) {
  return plan.meta.scheduleMode === "legacy" ? normalizeWeekday(group.day) : plan.meta.day;
}

export function individualCareText(group, student) {
  const rule = student.careRule !== group.careRule ? CARE_RULES[student.careRule]?.student : "";
  return [rule, student.careNote].filter(Boolean).join(" · ");
}

export function normalizeGroupTime(source) {
  const legacy = normalizeSingleLineText(source.time);
  const match = legacy.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})(?:\s+Uhr)?$/i);
  const fromLegacy = (index) => normalizeClock(match?.[index].padStart(5, "0"));
  const start = source.start === undefined ? fromLegacy(1) : normalizeClock(source.start);
  const end = source.end === undefined ? fromLegacy(2) : normalizeClock(source.end);
  const label = normalizeSingleLineText(source.label ?? (match ? "" : legacy));
  const time = start && end ? start + " – " + end + " Uhr" : label || legacy || "Neue Gruppe";
  return { start, end, label, time };
}

function normalizeGroup(group, context) {
  const { groupIds, studentIds, counters, discarded } = context;
  const source = requirePlainObject(group, "Eine Gruppe");
  const students = source.students === undefined
    ? []
    : requireArray(source.students, "Die Teilnehmende einer Gruppe");

  if (students.length > DATA_LIMITS.studentsPerGroup) {
    throw new DataValidationError(
      "Eine Gruppe darf höchstens " + DATA_LIMITS.studentsPerGroup + " Teilnehmende enthalten."
    );
  }

  const normalizedStudents = recoverEntries(
    students, (item) => normalizeStudent(item, studentIds), discarded, "students"
  );
  if (counters.students + normalizedStudents.length > DATA_LIMITS.totalStudents) {
    throw new DataValidationError(
      "Ein Datenbestand darf höchstens " + DATA_LIMITS.totalStudents + " Teilnehmende enthalten."
    );
  }

  counters.students += normalizedStudents.length;
  return {
    id: uniqueId(source.id, groupIds, createGroupId),
    day: normalizeWeekday(source.day),
    ...normalizeGroupTime(source),
    ...normalizeCare(source),
    students: normalizedStudents
  };
}

function normalizeMeta(meta) {
  const source = meta === undefined
    ? {}
    : requirePlainObject(meta, "Die Plan-Metadaten");

  return {
    title: normalizeSingleLineText(source.title, {
      fallback: DEFAULT_META.title,
      maxLength: DATA_LIMITS.metadataLength
    }),
    teacher: normalizeSingleLineText(source.teacher, {
      fallback: "",
      maxLength: DATA_LIMITS.personNameLength
    }),
    location: normalizeSingleLineText(source.location, {
      fallback: "",
      maxLength: DATA_LIMITS.metadataLength
    }),
    term: normalizeSingleLineText(source.term, {
      fallback: DEFAULT_META.term,
      maxLength: DATA_LIMITS.metadataLength
    }),
    contact: normalizeSingleLineText(source.contact),
    day: WEEKDAYS.includes(normalizeWeekday(source.day)) ? normalizeWeekday(source.day) : "",
    room: normalizeSingleLineText(source.room),
    scheduleMode: source.scheduleMode === "legacy" ? "legacy" : "single"
  };
}

function normalizeAppearanceNumber(value, {
  fallback,
  min,
  max,
  step
}) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  const clamped = Math.max(min, Math.min(max, parsed));
  return min + Math.round((clamped - min) / step) * step;
}

export function normalizeAppearance(appearance) {
  const source = appearance === undefined
    ? {}
    : requirePlainObject(appearance, "Die Plan-Gestaltung");

  return {
    colorIntensity: normalizeAppearanceNumber(source.colorIntensity, {
      fallback: DEFAULT_APPEARANCE.colorIntensity,
      ...APPEARANCE_LIMITS.colorIntensity
    }),
    showOccupancy: typeof source.showOccupancy === "boolean"
      ? source.showOccupancy
      : DEFAULT_APPEARANCE.showOccupancy,
    titleBoxPadding: normalizeAppearanceNumber(source.titleBoxPadding, {
      fallback: DEFAULT_APPEARANCE.titleBoxPadding,
      ...APPEARANCE_LIMITS.titleBoxPadding
    })
  };
}

function normalizePlanWithContext(plan, context, regeneratePlanId = false, legacyMinRows) {
  const source = requirePlainObject(plan, "Ein Plan");
  const groups = source.groups === undefined
    ? []
    : requireArray(source.groups, "Die Gruppen eines Plans");

  if (groups.length > DATA_LIMITS.groupsPerPlan) {
    throw new DataValidationError(
      "Ein Plan darf höchstens " + DATA_LIMITS.groupsPerPlan + " Gruppen enthalten."
    );
  }

  const meta = normalizeMeta(source.meta);
  const normalizedDays = groups.map((group) => normalizeWeekday(group?.day));
  if (source.meta?.scheduleMode === undefined && normalizedDays.some(Boolean)) {
    const first = normalizedDays[0];
    if (WEEKDAYS.includes(first) && normalizedDays.every((day) => day === first)) {
      meta.day ||= first;
    } else {
      meta.scheduleMode = "legacy";
    }
  }
  if (meta.scheduleMode === "legacy") meta.day = "";

  const normalizedGroups = recoverEntries(groups, (group) => {
    const result = normalizeGroup(group, context);
    if (meta.scheduleMode === "legacy") result.day = normalizeSingleLineText(group.day);
    else delete result.day;
    return result;
  }, context.discarded, "groups");

  return {
    id: uniqueId(regeneratePlanId ? "" : source.id, context.planIds, createPlanId),
    name: normalizeSingleLineText(source.name, {
      fallback: "Gitarrenunterricht",
      maxLength: DATA_LIMITS.planNameLength
    }),
    meta,
    appearance: normalizeAppearance(source.appearance),
    layout: normalizeLayout(source.layout, legacyMinRows),
    updatedAt: normalizeUpdatedAt(source.updatedAt, context.updatedAt ?? null),
    groups: normalizedGroups
  };
}

function createNormalizationContext(discarded, updatedAt) {
  return {
    planIds: new Set(),
    groupIds: new Set(),
    studentIds: new Set(),
    counters: { students: 0 },
    discarded,
    updatedAt
  };
}

export function normalizePlans(plans, { regeneratePlanIds = false, legacyMinRows, discarded, updatedAt } = {}) {
  const list = requireArray(plans, "Die Pläne");

  if (list.length === 0) {
    throw new DataValidationError("Mindestens ein Plan ist erforderlich.");
  }

  if (list.length > DATA_LIMITS.plans) {
    throw new DataValidationError(
      "Es dürfen höchstens " + DATA_LIMITS.plans + " Pläne gespeichert werden."
    );
  }

  const context = createNormalizationContext(discarded, updatedAt);
  return list.map((plan) => normalizePlanWithContext(plan, context, regeneratePlanIds, legacyMinRows));
}

export function normalizePlan(plan, { regeneratePlanId = false } = {}) {
  const context = createNormalizationContext();
  return normalizePlanWithContext(plan, context, regeneratePlanId);
}

export function normalizeGroups(groups) {
  const context = createNormalizationContext();
  const list = requireArray(groups, "Die Gruppen");

  if (list.length > DATA_LIMITS.groupsPerPlan) {
    throw new DataValidationError(
      "Ein Plan darf höchstens " + DATA_LIMITS.groupsPerPlan + " Gruppen enthalten."
    );
  }

  return list.map((group) => normalizeGroup(group, context));
}

export function createDefaultPlan(name = "Gitarrenunterricht") {
  return normalizePlan({
    id: createPlanId(),
    name,
    meta: DEFAULT_META,
    updatedAt: new Date().toISOString(),
    appearance: DEFAULT_APPEARANCE,
    layout: DEFAULT_LAYOUT,
    groups: []
  });
}

function normalizeMinRows(value) {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) {
    return DEFAULT_MIN_ROWS;
  }

  return Math.max(0, Math.min(20, parsed));
}

export function normalizeLayout(layout, legacyMinRows) {
  const source = layout ?? {};
  const columns = Number.parseInt(source.attendanceColumns, 10);
  return {
    minRows: normalizeMinRows(source.minRows ?? legacyMinRows),
    orientation: source.orientation === "landscape" ? "landscape" : DEFAULT_LAYOUT.orientation,
    output: ["care", "week", "attendance"].includes(source.output) ? source.output : "groups",
    attendanceColumns: Number.isFinite(columns) ? Math.max(8, Math.min(12, columns)) : DEFAULT_LAYOUT.attendanceColumns,
    showNotes: source.showNotes === true,
    showCareInstructions: source.showCareInstructions !== false,
    showUpdatedAt: source.showUpdatedAt !== false,
    monochrome: source.monochrome === true
  };
}

function normalizeUpdatedAt(value, fallback) {
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) {
    return new Date(value).toISOString();
  }

  return fallback;
}

export function normalizeAppState(value, { now = new Date().toISOString(), discarded } = {}) {
  const source = requirePlainObject(value, "Der App-Zustand");

  if (![3, 4, APP_STATE_VERSION].includes(source.version)) {
    throw new DataValidationError("Unbekannte App-State-Version.");
  }

  const plans = normalizePlans(source.plans, {
    discarded,
    updatedAt: normalizeUpdatedAt(source.updatedAt, now),
    legacyMinRows: source.version === 3 ? source.minRows : undefined
  });
  const requestedActivePlanId = normalizeSingleLineText(source.activePlanId, {
    fallback: "",
    maxLength: DATA_LIMITS.idLength
  });
  const activePlanId = plans.some((plan) => plan.id === requestedActivePlanId)
    ? requestedActivePlanId
    : plans[0].id;
  const revision = Number.isSafeInteger(source.revision) && source.revision >= 0
    ? source.revision
    : 0;

  return {
    version: APP_STATE_VERSION,
    revision,
    updatedAt: normalizeUpdatedAt(source.updatedAt, now),
    plans,
    activePlanId
  };
}

export function createDefaultAppState({ now = new Date().toISOString() } = {}) {
  const plan = { ...createDefaultPlan(), updatedAt: now };

  return {
    version: APP_STATE_VERSION,
    revision: 0,
    updatedAt: now,
    plans: [plan],
    activePlanId: plan.id
  };
}

function validateExportVersion(envelope) {
  if (!Number.isInteger(envelope.version)
    || !SUPPORTED_EXPORT_VERSIONS.includes(envelope.version)) {
    throw new DataValidationError("Die Export-Version wird nicht unterstützt.");
  }
}

export function normalizeImportPayload(value) {
  const containsDraftGroups = (plan) => Array.isArray(plan?.groups)
    && plan.groups.some((group) => group && Object.hasOwn(group, "members"));
  if (value?.app === "Gitarrenplan" || containsDraftGroups(value) || containsDraftGroups(value?.plan)
    || (Array.isArray(value) && value.some(containsDraftGroups))
    || (Array.isArray(value?.plans) && value.plans.some(containsDraftGroups))) {
    throw new DataValidationError("Die eigenständige HTML-Vorlage verwendet ein anderes Datenformat. Importiere eine JSON-Sicherung aus dieser Gitarrenplan-App.");
  }
  if (Array.isArray(value)) {
    return {
      kind: "all",
      plans: normalizePlans(value, { regeneratePlanIds: true })
    };
  }

  const source = requirePlainObject(value, "Die Importdatei");

  if (source.type === "gitarrenunterricht-plans") {
    validateExportVersion(source);
    return {
      kind: "all",
      plans: normalizePlans(
        requireArray(source.plans, "Die Pläne des Exports"),
        { regeneratePlanIds: true }
      )
    };
  }

  if (source.type === "gitarrenunterricht-plan") {
    validateExportVersion(source);
    return {
      kind: "single",
      plans: [normalizePlan(
        requirePlainObject(source.plan, "Der exportierte Plan"),
        { regeneratePlanId: true }
      )]
    };
  }

  if (source.type !== undefined || source.version !== undefined) {
    throw new DataValidationError("Exporttyp oder Versionsnummer ist unbekannt.");
  }

  if (source.meta !== undefined || source.groups !== undefined) {
    return {
      kind: "single",
      plans: [normalizePlan({
        ...source,
        name: source.name === undefined ? "Importierter Plan" : source.name
      }, { regeneratePlanId: true })]
    };
  }

  throw new DataValidationError("Unbekanntes Importformat.");
}
