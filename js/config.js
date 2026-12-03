export const STORAGE_KEYS = Object.freeze({
  state: "gitarrenunterricht_state_v3",
  plansV2: "gitarrenunterricht_plans_v2",
  activePlanV2: "gitarrenunterricht_active_plan_v2",
  minRowsV1: "gitarrenunterricht_min_rows",
  legacyGroupsV1: "gitarrenunterricht_plan_v1",
  legacyMetaV1: "gitarrenunterricht_meta_v1"
});

export const APP_STATE_VERSION = 5;
export const EXPORT_VERSION = 4;
export const SUPPORTED_EXPORT_VERSIONS = Object.freeze([1, 2, 3, 4]);
export const MAX_UNDO_STEPS = 10;
export const DEFAULT_MIN_ROWS = 6;

export const APPEARANCE_LIMITS = Object.freeze({
  colorIntensity: Object.freeze({ min: 0, max: 100, step: 1 }),
  titleBoxPadding: Object.freeze({ min: 0, max: 48, step: 1 })
});

export const APPEARANCE_LAYOUT_SCALES = Object.freeze({
  titleBoxPaddingMobile: 0.8,
  titleBoxPaddingCompactPrint: 0.45
});

export const DEFAULT_APPEARANCE = Object.freeze({
  colorIntensity: APPEARANCE_LIMITS.colorIntensity.max,
  showOccupancy: true,
  titleBoxPadding: 20
});

// These limits are part of the persisted/imported data contract. Keep the
// matching documentation in docs/DATENFORMAT.md in sync when changing them.
export const DATA_LIMITS = Object.freeze({
  importBytes: 2 * 1024 * 1024,
  plans: 50,
  groupsPerPlan: 100,
  studentsPerGroup: 100,
  totalStudents: 5000,
  planNameLength: 80,
  personNameLength: 80,
  metadataLength: 160,
  idLength: 160
});

export const DEFAULT_META = Object.freeze({
  title: "Gitarrenunterricht",
  teacher: "",
  location: "",
  term: "",
  contact: "",
  day: "",
  room: "",
  scheduleMode: "single"
});

export const WEEKDAYS = Object.freeze([
  "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"
]);

export const CARE_RULES = Object.freeze({
  independent: Object.freeze({ group: "Gehen selbstständig", student: "Geht selbstständig" }),
  send: Object.freeze({ group: "Bitte schicken", student: "Bitte schicken" }),
  pickup: Object.freeze({ group: "Lehrkraft holt ab", student: "Lehrkraft holt ab" })
});

export const DEFAULT_LAYOUT = Object.freeze({
  minRows: DEFAULT_MIN_ROWS,
  orientation: "portrait",
  output: "care",
  attendanceColumns: 10,
  showNotes: false,
  showCareInstructions: true,
  showUpdatedAt: true,
  monochrome: false
});
