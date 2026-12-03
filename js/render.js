import {
  APPEARANCE_LAYOUT_SCALES,
  APPEARANCE_LIMITS,
  WEEKDAYS
} from "./config.js";
import { carePageClass, paginateCare, renderCareHeader, renderCareRows } from "./care-print.js";
import { renderGroupEditor } from "./group-editor.js";
import { effectiveGroupDay } from "./normalization.js";
import { paginateAttendance, paginateWeek, renderAttendance, renderWeek } from "./print-formats.js";
import { paginateGroups } from "./pagination.js";
import { getActivePlan, getActivePlanId, getMinRows, getPlans } from "./state.js";
import { capturePageMotion, motionAllowed, playPageMotion } from "./ui/motion.js";
import { hasTextEditSession } from "./ui/text-edit.js";
import { escapeHtml, formatDate } from "./utils.js";

const ALL_RENDER_SCOPES = Object.freeze({
  pages: true,
  planSelect: true,
  groupSelect: true,
  editor: true
});

let pendingRender = {};
let scheduledFrame = null;
let scheduledWithTimeout = false;
let planTransition = null;
export function setPrintPresentation(mode, active) {
  const stylesheet = document.getElementById("printLayoutStyles");
  if (stylesheet && mode === "proof") stylesheet.media = active ? "all" : "print";
}

function normalizeScope(scope) {
  if (typeof scope === "string") {
    return { ...ALL_RENDER_SCOPES, preferredGroupId: scope };
  }
  return scope || ALL_RENDER_SCOPES;
}

function mergeRenderScope(target, source = {}) {
  for (const key of ["pages", "planSelect", "groupSelect", "editor"]) {
    target[key] = Boolean(target[key] || source[key]);
  }
  if (source.preferredGroupId) {
    target.preferredGroupId = source.preferredGroupId;
  }
  if (source.motion) target.motion = source.motion;
  return target;
}

function requestFrame(callback) {
  if (typeof globalThis.requestAnimationFrame === "function") {
    scheduledWithTimeout = false;
    return globalThis.requestAnimationFrame(callback);
  }
  scheduledWithTimeout = true;
  return globalThis.setTimeout(callback, 0);
}

function cancelFrame(handle) {
  if (scheduledWithTimeout) {
    globalThis.clearTimeout(handle);
  } else if (typeof globalThis.cancelAnimationFrame === "function") {
    globalThis.cancelAnimationFrame(handle);
  }
}

function completePlanTransition({ commit = true } = {}) {
  if (!planTransition) return false;
  const record = planTransition;
  planTransition = null;
  record.container.classList.remove("view-transition-plan");
  record.transition.skipTransition();
  if (commit) record.commit();
  else record.cancelled = true;
  return true;
}

function renderScheduledScope(scope) {
  const container = document.getElementById("pages");
  if (scope.motion !== "plan/select" || !motionAllowed() || typeof document.startViewTransition !== "function"
    || !container?.clientWidth || container.closest(".print-proof") || container.childElementCount > 30) {
    performRender(scope);
    return;
  }
  const record = {
    container,
    rendered: false,
    cancelled: false,
    commit() {
      if (record.cancelled || record.rendered) return;
      record.rendered = true;
      performRender(scope);
    }
  };
  container.classList.add("view-transition-plan");
  record.transition = document.startViewTransition(record.commit);
  planTransition = record;
  record.transition.finished.catch(record.commit).finally(() => {
    if (planTransition === record) {
      planTransition = null;
      container.classList.remove("view-transition-plan");
    }
  });
}

export function requestRender(scope = ALL_RENDER_SCOPES) {
  completePlanTransition();
  mergeRenderScope(pendingRender, normalizeScope(scope));
  if (scheduledFrame !== null) {
    return;
  }
  scheduledFrame = requestFrame(() => {
    scheduledFrame = null;
    const nextScope = pendingRender;
    pendingRender = {};
    renderScheduledScope(nextScope);
  });
}

export function flushRender() {
  const transitioned = completePlanTransition();
  if (scheduledFrame === null) {
    return transitioned;
  }
  cancelFrame(scheduledFrame);
  scheduledFrame = null;
  const nextScope = pendingRender;
  pendingRender = {};
  performRender(nextScope);
  return true;
}

export function disposeRenderScheduler() {
  completePlanTransition({ commit: false });
  if (scheduledFrame !== null) {
    cancelFrame(scheduledFrame);
  }
  scheduledFrame = null;
  pendingRender = {};
}

// Synchroner Kompatibilitätseinstieg für Initialrender und ältere Aufrufer.
export function render(scope = ALL_RENDER_SCOPES) {
  completePlanTransition();
  const nextScope = mergeRenderScope({}, normalizeScope(scope));
  if (scheduledFrame !== null) {
    cancelFrame(scheduledFrame);
    scheduledFrame = null;
    mergeRenderScope(nextScope, pendingRender);
    pendingRender = {};
  }
  performRender(nextScope);
}

function performRender(scope) {
  const plan = getActivePlan();
  if (scope.editor) updateEditorValues();
  if (scope.planSelect) {
    renderPlanSelect();
  }
  if (scope.pages) {
    renderGroupEditor(plan, scope.preferredGroupId);
    updateScheduleFields(plan);
    renderPages(scope.motion);
  }
  if (scope.groupSelect) {
    renderGroupSelect(scope.preferredGroupId);
  }
}

function applyAppearanceVariables(page, appearance) {
  const titleBoxPadding = appearance.titleBoxPadding;
  page.style.setProperty("--color-intensity", appearance.colorIntensity + "%");
  page.style.setProperty("--title-box-padding-y", titleBoxPadding + "px");
  page.style.setProperty(
    "--title-box-padding-y-mobile",
    Math.round(titleBoxPadding * APPEARANCE_LAYOUT_SCALES.titleBoxPaddingMobile) + "px"
  );
  page.style.setProperty(
    "--title-box-padding-y-compact",
    Math.round(titleBoxPadding * APPEARANCE_LAYOUT_SCALES.titleBoxPaddingCompactPrint) + "px"
  );
}

function renderPages(motion) {
  const plan = getActivePlan();
  const appearance = plan.appearance;
  const container = document.getElementById("pages");
  const motionSnapshot = capturePageMotion(container, plan, motion);
  const fragment = document.createDocumentFragment();
  const minRows = plan.layout.minRows;
  const { output, orientation } = plan.layout;
  const careToggle = document.querySelector(".care-toggle");
  if (careToggle) careToggle.hidden = output !== "care";
  const groups = plan.groups.map((group) => ({ ...group, day: effectiveGroupDay(plan, group) }));
  const careHeader = output === "care" ? renderCareHeader(plan) : "";
  const pagination = output === "care" ? { pages: paginateCare(plan, careHeader) }
    : output === "week" ? paginateWeek(groups, orientation)
      : output === "attendance" ? { pages: paginateAttendance(groups, plan.layout) }
        : paginateGroups(groups, minRows, { orientation, showNotes: plan.layout.showNotes });
  const totalPages = pagination.pages.length;
  const footerDate = plan.layout.showUpdatedAt && plan.updatedAt ? "Stand: " + formatDate(new Date(plan.updatedAt)) : "";
  const studentCounts = new Map(plan.groups.map((group) => [group.id, group.students.length]));
  const totalStudents = plan.groups.reduce((sum, group) => sum + group.students.length, 0);
  const summary = plan.groups.length + (plan.groups.length === 1 ? " Gruppe" : " Gruppen")
    + " · " + totalStudents + " Teilnehmende gesamt";

  pagination.pages.forEach((segmentsForPage, pageIndex) => {
    const pageNumber = pageIndex + 1;
    const isFirstPage = pageIndex === 0;
    const page = document.createElement("article");
    page.className = [
      "page",
      pagination.layout?.id === "2x3" ? "compact-page" : "regular-page",
      isFirstPage ? "first-page" : "continuation-page",
      orientation === "landscape" && output !== "care" ? "landscape-page" : "",
      output === "care" ? carePageClass(plan) : ["week", "attendance"].includes(output) ? "alternative-page" : "",
      plan.layout.showNotes ? "has-note-column" : "",
      plan.layout.monochrome ? "monochrome-page" : ""
    ].join(" ");
    page.dataset.grid = pagination.layout?.id ?? output;
    page.dataset.colorIntensity = String(appearance.colorIntensity);
    applyAppearanceVariables(page, plan.layout.monochrome
      ? { ...appearance, colorIntensity: 0 } : appearance);
    page.setAttribute("aria-label", "Druckseite " + pageNumber + " von " + totalPages);
    const header = output === "care" ? careHeader : output === "groups"
      ? isFirstPage ? renderMainHeader(plan.meta) : renderContinuationHeader(plan.meta)
      : renderFormatHeader(plan.meta, output);
    let content;
    if (output === "care") {
      content = renderCareRows(plan, segmentsForPage);
    } else if (output === "week") {
      content = renderWeek(segmentsForPage, pagination.columns, minRows);
    } else if (output === "attendance") {
      content = renderAttendance(segmentsForPage, minRows);
    } else {
      content = '<div class="slots ' + pagination.layout.gridClass + (segmentsForPage.length ? "" : " has-empty-state") + '">'
        + (segmentsForPage.length ? renderSlotRows(segmentsForPage, studentCounts, minRows, appearance, plan.layout.showNotes)
          : renderEmptyState()) + "</div>";
    }
    const pageNumberText = totalPages > 1 ? "Seite " + pageNumber + " von " + totalPages : "";
    const footer = output === "care" ? pageNumberText
      : ['<span class="document-summary">' + summary + '</span>', pageNumberText, footerDate].filter(Boolean).join(" · ");
    page.innerHTML = '<div class="page-content">' + header + content + '</div>'
      + (footer ? '<footer class="page-footer">' + footer + '</footer>' : "");
    const frame = document.createElement("div");
    frame.className = "page-frame";
    frame.appendChild(page);
    fragment.appendChild(frame);
  });

  container.replaceChildren(fragment);
  playPageMotion(container, motionSnapshot);
}

function renderFormatHeader(meta, output) {
  const heading = output === "week" ? "Wochenübersicht" : "Anwesenheitsliste";
  const information = [meta.teacher, meta.location, meta.term, meta.room].filter(Boolean).map(escapeHtml).join(" · ");
  return '<header class="format-header"><div><h3>' + escapeHtml(meta.title) + "</h3><p>" + heading
    + "</p></div>" + (information ? "<p>" + information + "</p>" : "") + "</header>";
}

function renderMainHeader(meta) {
  const info = [["Lehrkraft", meta.teacher], ["Ort", [meta.location, meta.room].filter(Boolean).join(" · ")], ["Schuljahr / Halbjahr", meta.term]]
    .filter(([, value]) => value);
  const boxes = info.map(([label, value]) =>
    '<div class="info-box"><span class="info-label">' + label + '</span><span class="info-value">'
      + escapeHtml(value) + "</span></div>"
  ).join("");
  return [
    '<header class="preview-header">',
    '<div class="header-inner">',
    '<h3 class="preview-document-title">' + escapeHtml(meta.title) + "</h3>",
    '<div class="guitar-bg" aria-hidden="true">🎸</div>',
    "</div></header>",
    boxes ? '<div class="info-grid" data-info-count="' + info.length + '">' + boxes + "</div>" : ""
  ].join("");
}

function renderEmptyState() {
  return [
    '<section class="empty-state no-print" aria-labelledby="empty-state-title">',
    '<h3 id="empty-state-title">Noch keine Gruppen</h3>',
    '<p>Lege zuerst eine Unterrichtsgruppe an. Danach kannst du Teilnehmende hinzufügen.</p>',
    '<button class="button btn-primary" type="button" data-action="focus-group-form">Erste Gruppe anlegen</button>',
    "</section>"
  ].join("");
}

function renderContinuationHeader(meta) {
  const hasTerm = Boolean(meta.term && meta.term.trim());
  return [
    '<div class="continuation-header">',
    '<div class="continuation-title"><strong>' + escapeHtml(meta.title) + "</strong>",
    hasTerm ? "<span>" + escapeHtml(meta.term) + "</span>" : "",
    "</div>",
    meta.teacher || meta.location || meta.room
      ? '<div class="continuation-meta">' + [meta.teacher, meta.location, meta.room].filter(Boolean).map(escapeHtml).join("<br>") + "</div>"
      : "",
    "</div>"
  ].join("");
}

function weekdayKey(day) {
  const key = (day || "").trim().toLocaleLowerCase("de");
  return WEEKDAYS.some((weekday) => weekday.toLocaleLowerCase("de") === key) ? key : "neutral";
}

function headingDayKey(day) {
  return (day || "").trim().toLocaleLowerCase("de");
}

function renderDayHeading(segment, column, sharedDay) {
  const layoutClass = sharedDay
    ? " day-heading-shared"
    : " day-heading-column-" + (column + 1);
  return '<h4 class="day-heading' + layoutClass + '" data-weekday="' + weekdayKey(segment.day)
    + '">' + escapeHtml(segment.day || "Ohne Wochentag") + "</h4>";
}

// Preserve group order. The next row continues a day only when its first
// group matches the last group in the preceding visual row.
function renderSlotRows(segments, studentCounts, minRows, appearance, showNotes) {
  const rows = [];
  let previousRowLastDay = null;

  for (let index = 0; index < segments.length; index += 2) {
    const pair = segments.slice(index, index + 2);
    const dayKeys = pair.map((segment) => headingDayKey(segment.day));
    const sharedDay = pair.length === 2
      && Boolean(dayKeys[0])
      && dayKeys[0] === dayKeys[1];
    const firstDayContinuesPreviousRow = index > 0
      && dayKeys[0] === previousRowLastDay;
    const headings = sharedDay
      ? (firstDayContinuesPreviousRow ? [] : [renderDayHeading(pair[0], 0, true)])
      : pair.map((segment, column) => (
        column === 0 && firstDayContinuesPreviousRow
          ? ""
          : renderDayHeading(segment, column, false)
      )).filter(Boolean);
    const headingMarkup = headings.length
      ? '<div class="day-heading-group' + (sharedDay ? " shared-day" : "") + '">'
        + headings.join("") + "</div>"
      : "";

    const rowClass = "slot-row" + (headings.length ? "" : " no-day-heading");
    rows.push(
      '<div class="' + rowClass + '">',
      headingMarkup,
      ...pair.map((segment) => renderGroup(
        segment,
        studentCounts.get(segment.groupId),
        minRows,
        appearance,
        showNotes
      )),
      "</div>"
    );
    previousRowLastDay = dayKeys[dayKeys.length - 1];
  }
  return rows.join("");
}

function attributes(values) {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ' ' + key + '="' + escapeHtml(value) + '"')
    .join("");
}

function renderGroup(segment, studentCount, minRows, appearance, showNotes) {
  const { groupId, day, time, label, continuation } = segment;
  const accessibleLabel = [day, time, continuation ? "Fortsetzung" : ""].filter(Boolean).join(" · ");
  const studentRows = segment.students.map((student) =>
    '<tr data-motion-key="student:' + escapeHtml(student.id) + '"><td class="student-name">'
    + escapeHtml(student.name) + '</td><td class="student-class">'
    + (student.className ? '<span class="class-badge">' + escapeHtml(student.className) + '</span>' : '')
    + '</td>' + noteCell(showNotes) + '</tr>'
  );
  const emptyRows = Array.from({ length: segment.emptyRows }, () =>
    '<tr class="empty-row" aria-hidden="true"><td></td><td></td>' + noteCell(showNotes) + '</tr>'
  );
  const slotAttributes = attributes({
    class: "timeslot",
    "data-weekday": weekdayKey(day),
    "data-group-id": groupId,
    "data-motion-key": segment.key,
    "data-segment-part": segment.part,
    "aria-label": "Gruppe " + accessibleLabel
  });
  const occupancy = studentCount + " / " + Math.max(studentCount, minRows) + " Plätze";
  return [
    '<section' + slotAttributes + '>',
    '<div class="timeslot-header"><div class="group-header-left">',
    '<span class="time-text">' + escapeHtml(time) + '</span>',
    segment.start && segment.end && label ? '<span>' + escapeHtml(label) + '</span>' : "",
    continuation ? '<span class="continuation-marker">Fortsetzung</span>' : "",
    appearance.showOccupancy ? '<span class="group-occupancy">' + occupancy + '</span>' : "",
    '</div></div><table class="student-table">',
    '<caption class="visually-hidden">Teilnehmende in Gruppe ' + escapeHtml(accessibleLabel) + '</caption>',
    '<thead class="visually-hidden"><tr><th scope="col">Name</th><th scope="col">Klasse</th>',
    showNotes ? '<th scope="col">Notiz</th>' : "",
    '</tr></thead><tbody>', ...studentRows, ...emptyRows,
    '</tbody></table></section>'
  ].join("");
}

function noteCell(showNotes) {
  return showNotes ? '<td class="student-note"></td>' : "";
}

function optionsSignature(items) {
  return JSON.stringify(items.map((item) => [item.value, item.label]));
}

function replaceSelectOptions(select, items) {
  const signature = optionsSignature(items);
  if (select.dataset.optionsSignature === signature) {
    return false;
  }
  const fragment = document.createDocumentFragment();
  items.forEach((item) => {
    const option = document.createElement("option");
    option.value = item.value;
    option.textContent = item.label;
    fragment.appendChild(option);
  });
  select.replaceChildren(fragment);
  select.dataset.optionsSignature = signature;
  return true;
}

export function renderPlanSelect() {
  const select = document.getElementById("planSelect");
  replaceSelectOptions(select, getPlans().map((plan) => ({
    value: plan.id,
    label: plan.name
  })));
  select.value = getActivePlanId();
}

export function renderGroupSelect(preferredGroupId = document.getElementById("groupSelect")?.value) {
  const select = document.getElementById("groupSelect");
  const addStudentButton = document.getElementById("addStudentBtn");
  const studentForm = document.getElementById("studentForm");
  const studentFormHint = document.getElementById("studentFormHint");
  const plan = getActivePlan();
  const items = plan.groups.map((group) => ({
    value: group.id,
    label: [effectiveGroupDay(plan, group), group.time, group.start && group.label].filter(Boolean).join(" · ")
  }));

  replaceSelectOptions(select, items);
  const hasGroups = plan.groups.length > 0;
  select.value = plan.groups.some((group) => group.id === preferredGroupId)
    ? preferredGroupId
    : plan.groups[0]?.id || "";
  select.disabled = !hasGroups;
  addStudentButton.disabled = !hasGroups;
  if (studentForm) {
    studentForm.disabled = !hasGroups;
  }
  studentFormHint?.classList.toggle("hidden", hasGroups);
}

function updateAppearanceRangeControl(elementId, outputId, value, limits, suffix) {
  const input = document.getElementById(elementId);
  const output = document.getElementById(outputId);
  if (!input) {
    return;
  }

  input.min = String(limits.min);
  input.max = String(limits.max);
  input.step = String(limits.step);
  input.value = String(value);
  if (output) {
    output.textContent = value + suffix;
  }
}

function updateScheduleFields(plan) {
  const legacy = plan.meta.scheduleMode === "legacy";
  const day = document.getElementById("metaDay");
  if (!day) return;
  const room = document.getElementById("metaRoom");
  day.value = plan.meta.day;
  day.disabled = legacy;
  for (const [field, hintId, missing] of [
    [day, "dayMissing", !legacy && !plan.meta.day],
    [room, "roomMissing", !plan.meta.room]
  ]) {
    document.getElementById(hintId).hidden = !missing;
    if (missing) field.setAttribute("aria-describedby", hintId);
    else field.removeAttribute("aria-describedby");
  }
  document.getElementById("legacySchedule").hidden = !legacy;
  document.getElementById("newGroupDayLabel").hidden = !legacy;
  const list = document.getElementById("legacyDayList");
  const key = legacy ? JSON.stringify(plan.groups.map(({ id, day, time }) => [id, day, time])) : "";
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.innerHTML = legacy ? '<ul>' + plan.groups.map(({ day, time }) =>
    '<li>' + escapeHtml([time, day || "Tag offen"].join(" · ")) + '</li>'
  ).join("") + '</ul>' : "";
}

export function updateEditorValues() {
  const plan = getActivePlan();
  const appearance = plan.appearance;
  for (const [id, field, value] of [
    ["planName", "name", plan.name], ["metaTitle", "title", plan.meta.title],
    ["metaTeacher", "teacher", plan.meta.teacher], ["metaLocation", "location", plan.meta.location],
    ["metaTerm", "term", plan.meta.term], ["metaRoom", "room", plan.meta.room],
    ["metaContact", "contact", plan.meta.contact], ["minRows", "minRows", getMinRows()]
  ]) {
    const element = document.getElementById(id);
    if (element && !hasTextEditSession("plan:" + plan.id + ":" + field)) element.value = value;
  }
  document.querySelectorAll("[data-layout-field]").forEach((element) => {
    const value = plan.layout[element.dataset.layoutField];
    if (element.type === "checkbox") element.checked = value;
    else element.value = value;
  });
  updateAppearanceRangeControl(
    "colorIntensity",
    "colorIntensityValue",
    appearance.colorIntensity,
    APPEARANCE_LIMITS.colorIntensity,
    " %"
  );
  updateAppearanceRangeControl(
    "titleBoxPadding",
    "titleBoxPaddingValue",
    appearance.titleBoxPadding,
    APPEARANCE_LIMITS.titleBoxPadding,
    " px"
  );
  const occupancyToggle = document.getElementById("showOccupancy");
  if (occupancyToggle) {
    occupancyToggle.checked = appearance.showOccupancy;
  }
}
