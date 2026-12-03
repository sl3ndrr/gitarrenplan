import { CARE_RULES, DATA_LIMITS } from "./config.js";
import { individualCareText } from "./normalization.js";
import { restoreTextEditElement } from "./ui/text-edit.js";
import { escapeHtml } from "./utils.js";

function attributes(values) {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ' ' + key + '="' + escapeHtml(value) + '"')
    .join("");
}

function input(group, { field, label, student, list, length = DATA_LIMITS.metadataLength }) {
  const kind = student ? "student" : "group";
  return '<label>' + label + '<input' + attributes({
    type: "text", class: "inline-editor", maxlength: length, list,
    value: (student ?? group)[field],
    "data-inline-key": kind + ":" + (student?.id ?? group.id) + ":" + field,
    "data-inline-type": kind, "data-field": field, "data-group-id": group.id,
    "data-student-id": student?.id
  }) + '></label>';
}

function action(label, actionName, group, student) {
  const accessibleName = {
    "group-up": "Gruppe nach oben verschieben",
    "group-down": "Gruppe nach unten verschieben",
    "remove-group": "Gruppe entfernen"
  }[actionName];
  return '<button class="button btn-secondary" type="button"' + attributes({
    "data-action": actionName, "data-group-id": group.id, "data-student-id": student?.id,
    "aria-label": accessibleName
  }) + '>' + label + '</button>';
}

function menu(group, student) {
  const label = student ? "Aktionen für " + student.name : "Gruppenaktionen";
  const actions = student
    ? [["Nach oben", "student-up"], ["Nach unten", "student-down"], ["Gruppe wechseln", "move-student"], ["Entfernen", "remove-student"]]
    : [["Nach oben", "group-up"], ["Nach unten", "group-down"], ["Alphabetisch sortieren", "sort-group"],
      ["Nach Nachname sortieren", "sort-surname"], ["Entfernen", "remove-group"]];
  const focusKey = student ? "student-actions:" + student.id : "group-actions:" + group.id;
  return '<details class="action-menu" data-disclosure="' + escapeHtml(focusKey) + '">'
    + '<summary class="button actions-toggle"'
    + attributes({ "data-focus-key": focusKey, "aria-label": label })
    + '><span aria-hidden="true">⋮</span></summary><div class="action-menu-items">'
    + actions.map(([name, command]) => action(name, command, group, student)).join("") + '</div></details>';
}

function careFields(group, student) {
  const value = (student ?? group).careRule;
  const options = [["", student ? "Gruppenregel übernehmen" : "Keine Angabe"],
    ...Object.entries(CARE_RULES).map(([key, labels]) => [key, labels[student ? "student" : "group"]])];
  return '<label>' + (student ? "Eigene Regel" : "Betreuungsregel") + '<select' + attributes({
    "data-care-select": "", "data-group-id": group.id, "data-student-id": student?.id,
    "data-focus-key": "care-rule:" + (student?.id ?? group.id)
  }) + '>' + options.map(([key, label]) => '<option value="' + key + '"' + (key === value ? " selected" : "")
    + '>' + label + '</option>').join("") + '</select></label>'
    + input(group, { student, field: "careNote", label: student ? "Individueller Betreuungshinweis" : "Zusatz zur Betreuung" });
}

function renderStudent(group, student) {
  const note = individualCareText(group, student);
  return '<li class="editor-student" draggable="true" data-drag-kind="student" data-student-id="'
    + escapeHtml(student.id) + '"><details class="student-edit" data-disclosure="student:' + escapeHtml(student.id) + '">'
    + '<summary data-focus-key="student:' + escapeHtml(student.id) + '">'
    + '<span class="student-summary-name">' + escapeHtml(student.name || "Name fehlt") + '</span>'
    + (student.className ? '<span class="student-summary-class">' + escapeHtml(student.className) + '</span>' : '')
    + (note ? '<span class="student-summary-exception">' + escapeHtml(note) + '</span>' : '')
    + '</summary><div class="editor-student-detail"><div class="editor-student-fields">'
    + input(group, { student, field: "name", label: "Name", length: DATA_LIMITS.personNameLength })
    + input(group, { student, field: "className", label: "Klasse" }) + '</div>'
    + careFields(group, student) + '</div></details>' + menu(group, student) + '</li>';
}

function invalidInterval(group) {
  const clockLike = /^\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/.test(group.time);
  return Boolean(group.start || group.end || clockLike) && !(group.start && group.start < group.end);
}

function intervalFields(group) {
  const errorId = "time-error-" + group.id;
  const invalid = invalidInterval(group);
  const timeField = (field, label) => '<label>' + label + '<input' + attributes({
    type: "time", value: group[field], "data-clock": field,
    "data-focus-key": "clock:" + group.id + ":" + field,
    "aria-describedby": errorId, "aria-invalid": invalid ? "true" : undefined
  }) + '></label>';
  return '<div class="interval-editor"><input type="hidden"' + attributes({
    "data-interval-key": "interval:" + group.id,
    value: JSON.stringify({ start: group.start, end: group.end })
  }) + '><div class="time-pair">' + timeField("start", "Beginn") + timeField("end", "Ende") + '</div>'
    + '<p class="interval-error" role="status" id="' + escapeHtml(errorId) + '"' + (invalid ? "" : " hidden") + '>'
    + (invalid ? 'Bestandszeit prüfen. Das Ende muss nach dem Beginn liegen.' : '') + '</p>'
    + '<button class="button btn-secondary" type="button" data-action="save-interval">Zeit übernehmen</button></div>';
}

function addStudentFields(group) {
  const field = (name, label, maxLength) => '<label>' + label + '<input' + attributes({
    type: "text", maxlength: maxLength, "data-add-field": name, "data-add-group": group.id,
    "data-add-key": group.id + ":" + name
  }) + '></label>';
  return '<div class="editor-add-student"><div class="add-student-fields">'
    + field("name", "Name hinzufügen", DATA_LIMITS.personNameLength) + field("className", "Klasse", DATA_LIMITS.metadataLength)
    + '</div><div class="button-row">' + action("Kind hinzufügen", "inline-add", group)
    + action("Mehrere einfügen", "bulk-group", group) + '</div></div>';
}

function renderGroup(group, legacy, open) {
  const interval = group.start && group.end ? group.start + "–" + group.end : "";
  const summary = interval ? '<strong>' + interval + '</strong> <span>' + escapeHtml(group.label) + '</span>'
    : '<strong>' + escapeHtml(group.label || group.time) + '</strong>';
  return '<details class="editor-group" tabindex="-1" data-disclosure="group:' + escapeHtml(group.id)
    + '" data-group-id="' + escapeHtml(group.id) + '"' + (open ? " open" : "") + '>'
    + '<summary class="editor-group-summary" draggable="true" data-drag-kind="group" data-focus-key="group:' + escapeHtml(group.id)
    + '">' + summary + (legacy ? ' <span>· ' + escapeHtml(group.day || "Tag offen") + '</span>' : '') + '</summary>'
    + '<div class="editor-group-content"><div class="group-tools">'
    + '<details class="editor-group-configuration" data-disclosure="settings:' + escapeHtml(group.id) + '"'
    + (invalidInterval(group) ? ' open' : '') + '>'
    + '<summary data-focus-key="settings:' + escapeHtml(group.id) + '">Zeit und Betreuung bearbeiten</summary>'
    + '<div class="editor-group-settings">' + intervalFields(group)
    + input(group, { field: "label", label: "Bezeichnung (optional)" })
    + (legacy ? input(group, { field: "day", label: "Wochentag (Bestandsplan)", list: "weekdays" }) : "")
    + careFields(group) + '</div></details>' + menu(group) + '</div><ul class="editor-students">'
    + group.students.map((student) => renderStudent(group, student)).join("") + '</ul>'
    + addStudentFields(group) + '</div></details>';
}

export function updateIntervalError(editor, result) {
  const error = editor.querySelector(".interval-error");
  error.textContent = result.ok ? "" : result.error.message;
  error.hidden = result.ok;
  editor.querySelectorAll("[data-clock]").forEach((input) => {
    if (result.ok) input.removeAttribute("aria-invalid");
    else input.setAttribute("aria-invalid", "true");
  });
}

export function renderGroupEditor(plan, preferredGroupId) {
  const root = document.getElementById("groupEditor");
  if (!root) return;
  const signature = JSON.stringify([plan.id, plan.meta.scheduleMode, plan.groups]);
  if (root.dataset.signature === signature) return;
  const samePlan = root.dataset.planId === plan.id;
  const active = document.activeElement;
  const focus = samePlan && root.contains(active) ? {
    key: active.dataset.inlineKey || active.dataset.addKey || active.dataset.focusKey,
    start: active.selectionStart, end: active.selectionEnd
  } : null;
  const disclosures = new Map([...root.querySelectorAll("[data-disclosure]")]
    .map((item) => [item.dataset.disclosure, item.open]));
  const drafts = new Map([...root.querySelectorAll("[data-add-key]")].map((item) => [item.dataset.addKey, item.value]));
  const oldGroups = new Set([...root.children].map((item) => item.dataset.groupId));
  root.dataset.planId = plan.id;
  root.dataset.signature = signature;
  root.innerHTML = plan.groups.map((group, index) => renderGroup(group, plan.meta.scheduleMode === "legacy",
    group.id === preferredGroupId || (samePlan && oldGroups.has(group.id)
      ? disclosures.get("group:" + group.id) : index === 0))).join("");
  if (samePlan) {
    root.querySelectorAll(".student-edit, .editor-group-configuration").forEach((element) => {
      if (disclosures.has(element.dataset.disclosure)) element.open = disclosures.get(element.dataset.disclosure);
    });
    root.querySelectorAll("[data-add-key]").forEach((element) => { element.value = drafts.get(element.dataset.addKey) ?? ""; });
  }
  root.querySelectorAll("[data-inline-key]").forEach((element) => restoreTextEditElement(element, element.dataset.inlineKey));
  root.querySelectorAll("[data-interval-key]").forEach((element) => {
    const editor = element.closest(".interval-editor");
    restoreTextEditElement(element, element.dataset.intervalKey, (result) => updateIntervalError(editor, result));
    const time = JSON.parse(element.value);
    editor.querySelectorAll("[data-clock]").forEach((field) => { field.value = time[field.dataset.clock]; });
  });
  if (focus?.key) {
    const target = [...root.querySelectorAll("[data-inline-key], [data-add-key], [data-focus-key]")]
      .find((item) => [item.dataset.inlineKey, item.dataset.addKey, item.dataset.focusKey].includes(focus.key));
    target?.focus({ preventScroll: true });
    if (target && Number.isInteger(focus.start)) target.setSelectionRange(focus.start, focus.end);
  }
}
