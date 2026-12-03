import { CARE_RULES } from "./config.js";
import { effectiveGroupDay, individualCareText } from "./normalization.js";
import { escapeHtml, formatDate } from "./utils.js";

function joined(values) {
  return values.filter(Boolean).map(escapeHtml).join(" · ");
}

export function renderCareHeader(plan) {
  const { meta, layout, updatedAt } = plan;
  const date = layout.showUpdatedAt && updatedAt ? "Stand: " + formatDate(new Date(updatedAt)) : "";
  const info = joined([meta.location, meta.term, date]);
  const schedule = joined([meta.scheduleMode === "single" ? meta.day : "", meta.room]);
  const contact = [meta.teacher, meta.contact].filter(Boolean).map((text) => "<span>" + escapeHtml(text) + "</span>").join("");
  return '<header class="care-header" data-print-check aria-label="Plankopf"><div><h3>'
    + escapeHtml(meta.title) + '</h3>' + (info ? '<p class="care-meta">' + info + '</p>' : '')
    + (schedule ? '<p class="care-schedule">' + schedule + '</p>' : '') + '</div>'
    + (contact ? '<div class="care-contact">' + contact + '</div>' : '') + '</header>';
}

function renderStudent(student, group, { showCareInstructions, showNotes }) {
  const note = showCareInstructions ? individualCareText(group, student) : "";
  return '<li class="care-student"><div class="care-student-name"><span class="care-name">' + escapeHtml(student.name) + '</span>'
    + (note ? ' <span class="care-exception">' + escapeHtml(note) + '</span>' : '') + '</div><span class="care-class">'
    + escapeHtml(student.className) + '</span>' + (showNotes ? '<span class="care-writing-space" aria-label="Notiz"></span>' : '')
    + '</li>';
}

function renderCareCard(plan, group, students, continuation) {
  const day = plan.meta.scheduleMode === "legacy" ? effectiveGroupDay(plan, group) || "Ohne Wochentag" : "";
  const hasInterval = group.start && group.end;
  const time = hasInterval ? group.start + "–" + group.end : group.time;
  const label = hasInterval ? group.label : "";
  const rule = plan.layout.showCareInstructions ? joined([CARE_RULES[group.careRule]?.group, group.careNote]) : "";
  return '<section class="care-card" data-print-check data-group-id="' + escapeHtml(group.id)
    + '" aria-label="' + joined([day, label, time, continuation && "Fortsetzung"]) + '">'
    + '<header class="care-card-header">'
    + (day ? '<span class="care-card-day">' + escapeHtml(day) + '</span>' : '')
    + '<div class="care-card-title">' + (label ? '<h4>' + escapeHtml(label) + '</h4>' : '')
    + '<strong class="care-time">' + escapeHtml(time) + '</strong>'
    + (continuation ? '<span class="care-continuation">Fortsetzung</span>' : '') + '</div>'
    + (rule ? '<p class="care-rule" data-rule="' + escapeHtml(group.careRule) + '">' + rule + '</p>' : '')
    + '</header><ul class="care-students' + (plan.layout.showNotes ? ' care-with-notes' : '') + '">'
    + students.map((student) => renderStudent(student, group, plan.layout)).join("") + '</ul></section>';
}

export function renderCareRows(plan, rows) {
  if (!rows.length) return '<p class="care-empty">Es gibt noch keine Gruppen.</p>';
  return '<div class="care-grid">' + rows.map((row) => '<div class="care-row">' + row.map((segment) => (
    renderCareCard(plan, segment.group, segment.students, segment.continuation)
  )).join("") + '</div>').join("") + '</div>';
}

export function renderCareList(plan) {
  const screenPlan = { ...plan, layout: { ...plan.layout, showNotes: false } };
  const rows = plan.groups.map((group) => [{ group, students: group.students }]);
  return renderCareHeader(screenPlan) + renderCareRows(screenPlan, rows);
}

export function carePageClass(plan) {
  return "care-page" + (plan.layout.orientation === "landscape" ? " landscape-page" : "")
    + (plan.layout.monochrome ? " care-monochrome" : "");
}

function measureCare(plan, header) {
  const paper = document.createElement("article");
  paper.className = "page care-measuring " + carePageClass(plan);
  paper.setAttribute("aria-hidden", "true");
  const cards = plan.groups.map((group) => renderCareCard(plan, group, group.students, false)
    + renderCareCard(plan, group, [], true));
  paper.innerHTML = '<div class="page-content">' + header
    + '<div class="care-grid">' + cards.map((pair) => '<div class="care-row">' + pair + '</div>').join("") + '</div></div>';
  document.body.append(paper);
  try {
    const heightOf = (element) => element.getBoundingClientRect().height;
    const grid = paper.querySelector(".care-grid");
    const content = paper.querySelector(".page-content");
    const contentHeight = heightOf(content);
    const gap = Number.parseFloat(window.getComputedStyle(grid).rowGap) || 10;
    // The fallback keeps DOM-only tests deterministic. Browsers measure the printed width and font.
    const budget = contentHeight ? content.getBoundingClientRect().bottom - grid.getBoundingClientRect().top - 2
      : (plan.layout.orientation === "landscape" ? 600 : 950);
    const groups = [...grid.children].map((row, index) => {
      const [card, continuation] = row.children;
      const heights = [...card.querySelectorAll(".care-student")].map((student, studentIndex) => {
        if (contentHeight) return heightOf(student);
        const source = plan.groups[index].students[studentIndex];
        const textLength = source.name.length + (plan.layout.showCareInstructions ? source.careNote.length : 0);
        return 10 + Math.ceil(textLength / 34) * 17;
      });
      return {
        heights,
        first: contentHeight ? heightOf(card) - heights.reduce((sum, height) => sum + height, 0) : 52,
        continued: contentHeight ? heightOf(continuation) : 68
      };
    });
    return { budget, gap, groups };
  } finally {
    paper.remove();
  }
}

export function paginateCare(plan, header) {
  if (!plan.groups.length) return [[]];
  const { budget, gap, groups } = measureCare(plan, header);
  const segments = [];
  plan.groups.forEach((group, index) => {
    const { heights, first, continued } = groups[index];
    let start = 0;
    let height = first;
    const push = (end) => {
      segments.push({ group, students: group.students.slice(start, end), height, continuation: start > 0 });
      start = end;
      height = continued;
    };
    heights.forEach((rowHeight, studentIndex) => {
      if (studentIndex > start && height + rowHeight > budget) push(studentIndex);
      height += rowHeight;
    });
    push(heights.length);
  });

  const pages = [[]];
  let used = 0;
  for (let index = 0; index < segments.length; index += 2) {
    const pair = segments.slice(index, index + 2);
    const height = Math.max(...pair.map((segment) => segment.height));
    if (used && used + gap + height > budget) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1).push(pair);
    used += (used ? gap : 0) + height;
  }
  return pages;
}
