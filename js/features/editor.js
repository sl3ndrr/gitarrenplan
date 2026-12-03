import { APPEARANCE_LAYOUT_SCALES, DATA_LIMITS, WEEKDAYS } from "../config.js";
import {
  dispatch,
  getActivePlan,
  getActivePlanId,
  getMinRows
} from "../state.js";
import { bindDebouncedTextInput, flushPendingTextEdits } from "../ui/text-edit.js";
import { showModal } from "../ui/feedback.js";

function updateRangeOutput(outputId, value, suffix) {
  const output = document.getElementById(outputId);
  if (output) {
    output.textContent = value + suffix;
  }
}

function bindAppearanceRange(elementId, field, outputId, suffix) {
  const element = document.getElementById(elementId);
  const updateOutput = () => {
    updateRangeOutput(outputId, element.value, suffix);
    const value = Number(element.value);
    document.querySelectorAll("#pages .page").forEach((page) => {
      if (field === "colorIntensity") {
        page.style.setProperty("--color-intensity", value + "%");
        page.dataset.colorIntensity = String(value);
      } else {
        page.style.setProperty("--title-box-padding-y", value + "px");
        page.style.setProperty("--title-box-padding-y-mobile", Math.round(value * APPEARANCE_LAYOUT_SCALES.titleBoxPaddingMobile) + "px");
        page.style.setProperty("--title-box-padding-y-compact", Math.round(value * APPEARANCE_LAYOUT_SCALES.titleBoxPaddingCompactPrint) + "px");
      }
    });
  };
  element.addEventListener("input", updateOutput);

  const disposeTextInput = bindDebouncedTextInput(element, () => ({
    key: "appearance:" + getActivePlanId() + ":" + field,
    getValue: () => String(getActivePlan().appearance[field]),
    createCommand: (value) => ({
      type: "appearance/set",
      payload: { field, value }
    })
  }));

  return () => {
    disposeTextInput();
    element.removeEventListener("input", updateOutput);
  };
}

function bindAppearanceToggle() {
  const element = document.getElementById("showOccupancy");
  const onChange = () => {
    const result = dispatch({
      type: "appearance/set",
      payload: { field: "showOccupancy", value: element.checked }
    });
    if (!result.ok) {
      element.checked = getActivePlan().appearance.showOccupancy;
    }
  };
  element.addEventListener("change", onChange);
  return () => element.removeEventListener("change", onChange);
}

function bindPlanTextField(elementId, field, maxLength, selector) {
  const element = document.getElementById(elementId);
  if (!element) return () => {};
  element.maxLength = maxLength;
  return bindDebouncedTextInput(element, () => ({
    key: "plan:" + getActivePlanId() + ":" + field,
    getValue: () => selector(getActivePlan()),
    createCommand: (value) => ({
      type: field === "name" ? "plan/nameSet" : "meta/set",
      payload: field === "name" ? { name: value } : { field, value }
    })
  }));
}

export function initialiseEditor() {
  const cleanups = [];
  const planSelect = document.getElementById("planSelect");
  const onPlanChange = (event) => {
    const planId = event.target.value;
    const result = flushPendingTextEdits().ok && dispatch({
      type: "plan/select",
      payload: { planId }
    });
    if (!result?.ok) {
      event.target.value = getActivePlanId();
    }
  };
  planSelect.addEventListener("change", onPlanChange);
  cleanups.push(() => planSelect.removeEventListener("change", onPlanChange));

  cleanups.push(bindPlanTextField(
    "planName",
    "name",
    DATA_LIMITS.planNameLength,
    (plan) => plan.name
  ));
  cleanups.push(bindPlanTextField(
    "metaTitle",
    "title",
    DATA_LIMITS.metadataLength,
    (plan) => plan.meta.title
  ));
  cleanups.push(bindPlanTextField(
    "metaTeacher",
    "teacher",
    DATA_LIMITS.personNameLength,
    (plan) => plan.meta.teacher
  ));
  cleanups.push(bindPlanTextField(
    "metaLocation",
    "location",
    DATA_LIMITS.metadataLength,
    (plan) => plan.meta.location
  ));
  cleanups.push(bindPlanTextField(
    "metaTerm",
    "term",
    DATA_LIMITS.metadataLength,
    (plan) => plan.meta.term
  ));
  for (const [id, field] of [["metaRoom", "room"], ["metaContact", "contact"]]) {
    cleanups.push(bindPlanTextField(id, field, DATA_LIMITS.metadataLength, (plan) => plan.meta[field]));
  }

  const day = document.getElementById("metaDay");
  const targetDay = document.getElementById("conversionDay");
  const consolidate = document.getElementById("consolidateSchedule");
  if (day && targetDay && consolidate) {
    for (const select of [day, targetDay]) {
      WEEKDAYS.forEach((value) => select.add(new window.Option(value)));
      cleanups.push(() => { select.length = 1; });
    }
    const changeDay = () => {
      const result = dispatch({ type: "meta/set", payload: { field: "day", value: day.value } });
      if (!result.ok) day.value = getActivePlan().meta.day;
    };
    const convert = () => {
      if (!flushPendingTextEdits().ok) return;
      const plan = getActivePlan();
      const payload = { day: targetDay.value, room: plan.meta.room };
      if (!payload.day || !payload.room) {
        (payload.day ? document.getElementById("metaRoom") : targetDay).focus();
        return;
      }
      showModal({
        title: "Unterrichtstag umstellen",
        message: plan.groups.length + " Gruppe(n) erhalten " + payload.day + " · " + payload.room + ".",
        type: "confirm",
        confirmLabel: "Umstellen",
        onConfirm: () => dispatch({ type: "plan/consolidateSchedule", payload })
      });
    };
    day.addEventListener("change", changeDay);
    consolidate.addEventListener("click", convert);
    cleanups.push(() => day.removeEventListener("change", changeDay), () => consolidate.removeEventListener("click", convert));
  }

  const minRows = document.getElementById("minRows");
  cleanups.push(bindDebouncedTextInput(minRows, () => ({
    key: "plan:" + getActivePlanId() + ":minRows",
    getValue: () => String(getMinRows()),
    createCommand: (value) => ({
      type: "minRows/set",
      payload: { value }
    })
  })));
  cleanups.push(bindAppearanceRange(
    "colorIntensity",
    "colorIntensity",
    "colorIntensityValue",
    " %"
  ));
  cleanups.push(bindAppearanceRange(
    "titleBoxPadding",
    "titleBoxPadding",
    "titleBoxPaddingValue",
    " px"
  ));
  cleanups.push(bindAppearanceToggle());
  document.querySelectorAll("[data-layout-field]").forEach((element) => {
    const field = element.dataset.layoutField;
    const change = () => {
      const checkbox = element.type === "checkbox";
      const result = dispatch({
        type: "layout/set", payload: { field, value: checkbox ? element.checked : element.value }
      });
      if (!result.ok) element[checkbox ? "checked" : "value"] = getActivePlan().layout[field];
    };
    element.addEventListener("change", change);
    cleanups.push(() => element.removeEventListener("change", change));
  });

  return () => cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
}

