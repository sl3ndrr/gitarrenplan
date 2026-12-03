import { WEEKDAYS } from "../config.js";
import { updateIntervalError } from "../group-editor.js";
import { effectiveGroupDay } from "../normalization.js";
import { flushRender } from "../render.js";
import { openBulkEntry } from "./bulk-entry.js";
import { initialiseDragDrop } from "./drag-drop.js";
import { dispatch, getActivePlan, getActivePlanId } from "../state.js";
import { showModal } from "../ui/feedback.js";
import {
  beginTextEdit,
  cancelTextEdit,
  finishTextEdit,
  hasTextEditSession,
  queueTextEdit
} from "../ui/text-edit.js";
import { redo, undo } from "./history.js";

function inlineConfig(element) {
  const { inlineKey, inlineType, field, groupId, studentId } = element.dataset;
  const owner = { planId: getActivePlanId(), groupId, studentId };
  if (inlineType === "group") {
    return {
      key: inlineKey,
      owner,
      getValue: () => {
        const group = getActivePlan().groups.find((item) => item.id === groupId);
        return group?.[field] ?? "";
      },
      createCommand: (value) => ({
        type: "group/update",
        payload: { groupId, field, value }
      })
    };
  }

  const studentGroup = () => getActivePlan().groups
    .find((group) => group.students.some(({ id }) => id === studentId));
  return {
    key: inlineKey,
    owner,
    getValue: () => {
      const student = studentGroup()?.students.find((item) => item.id === studentId);
      return student?.[field] ?? "";
    },
    createCommand: (value) => ({
      type: "student/update",
      payload: { groupId: studentGroup()?.id ?? groupId, studentId, field, value }
    })
  };
}

function focusInvalidInterval(element) {
  const editor = element.closest(".interval-editor");
  if (!editor) return;
  document.getElementById("editViewBtn")?.click();
  editor.closest(".editor-group").open = true;
  editor.closest(".editor-group-configuration").open = true;
  const fields = [...editor.querySelectorAll("[data-clock]")];
  (fields.find((field) => !field.value) ?? fields.at(-1))?.focus();
}

function intervalEdit(editor) {
  const element = editor.querySelector("[data-interval-key]");
  const fields = [...editor.querySelectorAll("[data-clock]")];
  const groupId = editor.closest(".editor-group").dataset.groupId;
  const config = {
    key: element.dataset.intervalKey,
    owner: { planId: getActivePlanId(), groupId },
    manual: true,
    keepInvalid: true,
    focusError: focusInvalidInterval,
    onResult: (result) => updateIntervalError(editor, result),
    getValue: () => {
      const { start, end } = getActivePlan().groups.find((item) => item.id === groupId) ?? {};
      return JSON.stringify({ start: start || "", end: end || "" });
    },
    createCommand: (value) => ({ type: "group/update", payload: { groupId, field: "interval", value: JSON.parse(value) } })
  };
  element.value = JSON.stringify(Object.fromEntries(fields.map((input) => [input.dataset.clock, input.value])));
  return { element, fields, config };
}

export function addGroup() {
  const dayInput = document.getElementById("newGroupDay");
  const timeInput = document.getElementById("newGroupTime");
  const start = document.getElementById("newGroupStart");
  const end = document.getElementById("newGroupEnd");
  const result = dispatch({
    type: "group/add",
    payload: { day: dayInput.value, time: timeInput.value, start: start?.value, end: end?.value }
  });

  if (!result.ok) {
    timeInput.focus();
    return result;
  }
  timeInput.value = "";
  if (start) start.value = "";
  if (end) end.value = "";
  timeInput.focus();
  return result;
}

export function addStudent() {
  const groupId = document.getElementById("groupSelect").value;
  const nameInput = document.getElementById("studentName");
  const classInput = document.getElementById("studentClass");
  const result = dispatch({
    type: "student/add",
    payload: {
      groupId,
      student: { name: nameInput.value, className: classInput.value }
    }
  });

  if (!result.ok) {
    nameInput.focus();
    return result;
  }
  nameInput.value = "";
  classInput.value = "";
  nameInput.focus();
  return result;
}

function handleUndoShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") {
    return;
  }
  const activeElement = document.activeElement;
  const isEditing = activeElement && (
    activeElement.isContentEditable
    || ["INPUT", "TEXTAREA", "SELECT"].includes(activeElement.tagName)
  );
  if (!isEditing && !document.getElementById("app-shell")?.hasAttribute("inert")) {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
  }
}

function sortGroup(group, surname) {
  dispatch({ type: "group/sort", payload: { groupId: group.id, surname } });
}

function addInlineStudent(row) {
  if (!row) return;
  const name = row.querySelector('[data-add-field="name"]');
  const className = row.querySelector('[data-add-field="className"]');
  const result = dispatch({
    type: "student/add",
    payload: { groupId: name.dataset.addGroup, student: { name: name.value, className: className.value } }
  });
  if (result.ok) {
    name.value = "";
    className.value = "";
    const key = name.dataset.addKey;
    flushRender();
    [...document.querySelectorAll("[data-add-key]")]
      .find((field) => field.dataset.addKey === key)?.focus();
  } else {
    name.focus();
  }
}

function moveStudentToAnotherGroup(plan, group, student) {
  const otherGroups = plan.groups
    .filter((item) => item.id !== group.id)
    .map((item) => ({
      value: item.id,
      label: [effectiveGroupDay(plan, item), item.time, item.start && item.label].filter(Boolean).join(" · ")
    }));

  if (otherGroups.length === 0) {
    showModal({
      title: "Verschieben nicht möglich",
      message: "Es gibt keine andere Gruppe. Lege zuerst eine weitere Gruppe an.",
      type: "alert"
    });
    return;
  }

  showModal({
    title: "Person verschieben",
    message: "„" + student.name + "“ in welche Gruppe verschieben?",
    type: "select",
    options: otherGroups,
    confirmLabel: "Verschieben",
    onConfirm(targetGroupId) {
      dispatch({
        type: "student/moveToGroup",
        payload: {
          sourceGroupId: group.id,
          targetGroupId,
          studentId: student.id
        }
      });
    }
  });
}

function handleEditorClick(event) {
  const button = event.target.closest?.("button[data-action]");
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  if (action === "inline-add") {
    addInlineStudent(button.closest(".editor-add-student"));
    return;
  }
  if (action === "bulk-group") {
    openBulkEntry(button.dataset.groupId);
    return;
  }
  if (action === "save-interval") {
    const { element, config } = intervalEdit(button.closest(".interval-editor"));
    finishTextEdit(element, config);
    return;
  }
  const menu = button.closest(".action-menu");
  if (menu) {
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
  }
  if (action === "focus-group-form") {
    document.getElementById("editViewBtn")?.click();
    const groupInput = document.getElementById("newGroupStart") || document.getElementById("newGroupTime");
    const section = groupInput?.closest("details");
    if (section) {
      section.open = true;
    }
    groupInput?.scrollIntoView?.({ block: "center" });
    groupInput?.focus({ preventScroll: true });
    return;
  }

  const plan = getActivePlan();
  const group = plan.groups.find((item) => item.id === button.dataset.groupId);
  if (!group) {
    return;
  }

  if (action === "group-up" || action === "group-down") {
    dispatch({
      type: "group/move",
      payload: { groupId: group.id, offset: action === "group-up" ? -1 : 1 }
    });
    return;
  }
  if (action === "sort-group" || action === "sort-surname") {
    sortGroup(group, action === "sort-surname");
    return;
  }
  if (action === "remove-group") {
    dispatch({ type: "group/remove", payload: { groupId: group.id } });
    if (event.detail === 0) document.querySelector(".undo-toast button")?.focus();
    return;
  }

  const student = group.students.find((item) => item.id === button.dataset.studentId);
  if (!student) {
    return;
  }
  if (action === "student-up" || action === "student-down") {
    dispatch({
      type: "student/move",
      payload: {
        groupId: group.id,
        studentId: student.id,
        offset: action === "student-up" ? -1 : 1
      }
    });
  } else if (action === "move-student") {
    moveStudentToAnotherGroup(plan, group, student);
  } else if (action === "remove-student") {
    dispatch({ type: "student/remove", payload: { groupId: group.id, studentId: student.id } });
    if (event.detail === 0) document.querySelector(".undo-toast button")?.focus();
  }
}

function closestInlineInput(event) {
  return event.target.closest?.("input[data-inline-key]") || null;
}

function inlineInput(event) {
  const timeEditor = event.target.dataset.clock && event.target.closest(".interval-editor");
  if (timeEditor) {
    const { element, config } = intervalEdit(timeEditor);
    queueTextEdit(element, config);
    return;
  }
  const element = closestInlineInput(event);
  if (element) {
    queueTextEdit(element, inlineConfig(element));
  }
}

function inlineFocusIn(event) {
  const element = closestInlineInput(event);
  if (element) {
    beginTextEdit(element, inlineConfig(element));
  }
}

function inlineChange(event) {
  if (event.target.hasAttribute("data-care-select")) {
    const { groupId, studentId } = event.target.dataset;
    const result = dispatch({
      type: studentId ? "student/update" : "group/update",
      payload: { groupId, studentId, field: "careRule", value: event.target.value }
    });
    if (!result.ok) {
      const group = getActivePlan().groups.find((item) => item.id === groupId);
      event.target.value = (studentId ? group?.students.find((student) => student.id === studentId) : group)?.careRule ?? "";
    }
    return;
  }
  const element = closestInlineInput(event);
  if (element) {
    finishTextEdit(element, inlineConfig(element));
  }
}

function inlineFocusOut(event) {
  const element = closestInlineInput(event);
  if (!element) {
    return;
  }
  const config = inlineConfig(element);
  if (hasTextEditSession(config.key)) {
    finishTextEdit(element, config);
  }
}

function inlineKeyDown(event) {
  if (event.target.dataset.clock && ["Enter", "Escape"].includes(event.key)) {
    event.preventDefault();
    const editor = event.target.closest(".interval-editor");
    const { element, fields, config } = intervalEdit(editor);
    if (event.key === "Enter") {
      finishTextEdit(element, config);
    } else if (cancelTextEdit(element, config).ok) {
      const values = JSON.parse(config.getValue());
      fields.forEach((field) => { field.value = values[field.dataset.clock]; });
      if (!(values.start || values.end) || (values.start && values.start < values.end)) updateIntervalError(editor, { ok: true });
    }
    return;
  }
  if (event.key === "Enter" && !event.isComposing && event.target.dataset.addKey) {
    event.preventDefault();
    addInlineStudent(event.target.closest(".editor-add-student"));
    return;
  }
  const element = closestInlineInput(event);
  if (!element) {
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    finishTextEdit(element, inlineConfig(element));
    element.blur();
  } else if (event.key === "Escape") {
    event.preventDefault();
    cancelTextEdit(element, inlineConfig(element));
    element.blur();
  }
}

export function initialiseScheduleActions() {
  const bindings = [];
  const listen = (target, type, listener) => {
    if (!target) return;
    target.addEventListener(type, listener);
    bindings.push(() => target.removeEventListener(type, listener));
  };

  const addGroupButton = document.getElementById("addGroupBtn");
  const addStudentButton = document.getElementById("addStudentBtn");
  const groupTime = document.getElementById("newGroupTime");
  const studentName = document.getElementById("studentName");
  const studentClass = document.getElementById("studentClass");
  const pages = document.getElementById("pages");
  const editor = document.getElementById("groupEditor");

  const weekdayList = document.getElementById("weekdays");
  if (weekdayList) {
    const daySelect = document.getElementById("newGroupDay");
    WEEKDAYS.forEach((day) => {
      const option = document.createElement("option");
      option.value = day;
      option.textContent = day;
      weekdayList.append(option);
      daySelect.append(option.cloneNode(true));
    });
    bindings.push(() => {
      weekdayList.replaceChildren();
      daySelect.querySelectorAll('option:not([value=""])').forEach((option) => option.remove());
    });
  }

  listen(addGroupButton, "click", addGroup);
  listen(document.getElementById("bulkStudentsBtn"), "click", () => openBulkEntry());
  listen(document.getElementById("sortScheduleBtn"), "click", () => dispatch({ type: "groups/sortSchedule" }));
  if (editor) bindings.push(initialiseDragDrop(editor));
  listen(addStudentButton, "click", addStudent);
  listen(groupTime, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addGroup();
    }
  });
  for (const id of ["newGroupStart", "newGroupEnd"]) {
    listen(document.getElementById(id), "keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addGroup();
      }
    });
  }
  listen(studentName, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (studentClass.value.trim()) {
        addStudent();
      } else {
        studentClass.focus();
      }
    }
  });
  listen(studentClass, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      addStudent();
    }
  });
  listen(document, "keydown", handleUndoShortcut);
  listen(document, "keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    const menu = event.target.closest?.(".action-menu[open], .toolbar-menu[open]");
    if (menu) {
      menu.open = false;
      menu.querySelector("summary")?.focus({ preventScroll: true });
    }
  });
  listen(document, "click", (event) => {
    document.querySelectorAll(".action-menu[open], .toolbar-menu[open]").forEach((menu) => {
      if (!menu.contains(event.target)) {
        menu.open = false;
      }
    });
  });
  listen(pages, "click", handleEditorClick);
  listen(editor, "click", handleEditorClick);
  listen(editor, "focusin", inlineFocusIn);
  listen(editor, "input", inlineInput);
  listen(editor, "change", inlineChange);
  listen(editor, "focusout", inlineFocusOut);
  listen(editor, "keydown", inlineKeyDown);

  return () => bindings.splice(0).reverse().forEach((cleanup) => cleanup());
}
