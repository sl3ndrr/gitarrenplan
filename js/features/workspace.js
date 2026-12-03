import { renderCareList } from "../care-print.js";
import { setPrintPresentation } from "../render.js";
import { safeGetItem, safeSetItem } from "../persistence.js";
import { getActivePlan } from "../state.js";
import { motionAllowed } from "../ui/motion.js";
import { showModal } from "../ui/feedback.js";
import { initialiseOverview } from "./overview.js";
import { printPlan } from "./lifecycle.js";

const VIEW_KEY = "gitarrenunterricht_vorschau";
const SECTIONS_KEY = "gitarrenunterricht_editor_bereiche";
const ZOOM_LEVELS = [0.75, 1, 1.25, 1.5];
const PAGE_GAP = 24;

function readPreference(key) {
  try {
    return JSON.parse(safeGetItem(key)) || {};
  } catch {
    return {};
  }
}

function initialiseSections() {
  const sections = [...document.querySelectorAll(".editor-grid > details, .danger-zone")];
  const openSections = readPreference(SECTIONS_KEY);
  const keyFor = (section) => section.getAttribute("aria-labelledby") || "danger";
  const rememberSections = () => {
    safeSetItem(SECTIONS_KEY, JSON.stringify(Object.fromEntries(sections.map((section) => [keyFor(section), section.open]))));
  };
  sections.forEach((section) => {
    section.open = openSections[keyFor(section)] ?? section.open;
    section.addEventListener("toggle", rememberSections);
  });
  return () => sections.forEach((section) => section.removeEventListener("toggle", rememberSections));
}

function inputFocused(event) {
  return event.target?.isContentEditable || Boolean(event.target?.closest?.("input, textarea, select"));
}

function focusEditorField(id) {
  document.getElementById("editViewBtn")?.click();
  const field = document.getElementById(id);
  const section = field?.closest("details");
  if (section) section.open = true;
  field?.focus();
}

function help() {
  showModal({
    title: "Tastenkürzel",
    message: "N öffnet Neue Gruppe. S springt zur Namenseingabe. Strg/Cmd+Z macht rückgängig, Umschalt+Strg/Cmd+Z wiederholt. Strg/Cmd+P druckt. Über der Vorschau zoomst du mit Strg/Cmd und Mausrad oder mit Plus und Minus.",
    type: "alert"
  });
}

export function initialiseWorkspace() {
  const get = (id) => document.getElementById(id);
  const pages = get("pages");
  const shell = get("app-shell");
  const stylesheet = get("printLayoutStyles");
  const workspace = document.querySelector(".preview-workspace");
  if (!workspace || !pages || !stylesheet) return () => {};

  const cleanups = [initialiseSections(), initialiseOverview(pages)];
  const listen = (target, type, handler, options) => {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  };
  const select = get("zoomSelect");
  const navigation = get("pageNav");
  const pageControls = navigation.closest(".toolbar-pages");
  const zoomValue = get("zoomValue");
  const careViewSwitch = get("careViewSwitch");
  const careList = get("careList");
  const mobile = window.matchMedia("(max-width: 1049px)");
  const preference = readPreference(VIEW_KEY);
  let zoom = ZOOM_LEVELS.includes(preference.zoom) ? preference.zoom : "fit";
  let spread = typeof preference.spread === "boolean" ? preference.spread : null;
  let proof = false;
  let careMode = preference.careMode === "paper" ? "paper" : "list";
  let listedPage = null;
  let scale = 1;
  let current = 0;
  let navigationUntil = 0;
  let frames = [];
  const save = () => safeSetItem(VIEW_KEY, JSON.stringify({ zoom, spread, careMode }));

  function updateCareView() {
    const page = frames[0]?.firstElementChild;
    const canSwitch = mobile.matches && page?.dataset.grid === "care";
    const list = canSwitch && careMode === "list";
    shell.dataset.careView = list ? "list" : "paper";
    careViewSwitch.hidden = !canSwitch;
    careList.hidden = !list;
    get("careListBtn").setAttribute("aria-pressed", String(list));
    get("carePaperBtn").setAttribute("aria-pressed", String(canSwitch && !list));
    pageControls.hidden = list || frames.length < 2;
    if (!list && listedPage) {
      careList.replaceChildren();
      listedPage = null;
    } else if (list && listedPage !== page) {
      careList.innerHTML = renderCareList(getActivePlan());
      listedPage = page;
    }
  }

  function updateNavigator(index) {
    if (!frames.length) return;
    current = Math.max(0, Math.min(index, frames.length - 1));
    navigation.value = String(current + 1);
    navigation.setAttribute("aria-label", "Seite wählen, aktuell Seite " + (current + 1));
    get("pageCount").textContent = "von " + frames.length;
  }

  function resize() {
    if (!frames.length || !pages.clientWidth) return;
    const paper = frames[0].firstElementChild;
    const fluid = window.innerWidth <= 900 && !proof && zoom === "fit"
      && ["2x2", "2x3"].includes(paper.dataset.grid) && !paper.classList.contains("landscape-page");
    pages.classList.toggle("fluid-page", fluid);
    const available = Math.max(1, pages.clientWidth - 2 * PAGE_GAP);
    const width = fluid ? available : paper.offsetWidth;
    if (!width) return;
    const automaticSpread = zoom === "fit" && window.innerWidth >= 1900 && available >= width * 1.44 + PAGE_GAP;
    const columns = frames.length > 1 && window.innerWidth >= 1180 && (spread ?? automaticSpread) ? 2 : 1;
    const fit = (available - (columns - 1) * PAGE_GAP) / (columns * width);
    scale = fluid ? 1 : zoom === "fit" ? Math.max(0.3, Math.min(1.5, fit)) : zoom;
    pages.style.setProperty("--preview-scale", String(scale));
    pages.style.setProperty("--page-columns", String(columns));
    pages.style.setProperty("--fluid-width", width + "px");
    frames.forEach((frame) => {
      const page = frame.firstElementChild;
      frame.style.width = width * scale + "px";
      frame.style.height = page.offsetHeight * scale + "px";
    });
    select.value = String(zoom);
    zoomValue.textContent = Math.round(scale * 100) + " %";
    get("spreadBtn").setAttribute("aria-pressed", String(columns === 2));
    get("spreadBtn").disabled = frames.length < 2 || window.innerWidth < 1180;
  }

  const visible = new Map();
  const intersection = typeof window.IntersectionObserver === "function" ? new window.IntersectionObserver((entries) => {
    entries.forEach((entry) => visible.set(entry.target, entry.intersectionRatio));
    if (Date.now() < navigationUntil) return;
    const maximum = Math.max(0, ...visible.values());
    if (!maximum || visible.get(frames[current]) === maximum) return;
    updateNavigator(frames.findIndex((frame) => visible.get(frame) === maximum));
  }, { threshold: [0, 0.15, 0.3, 0.5, 0.65, 0.8, 1] }) : null;
  const sizeObserver = typeof window.ResizeObserver === "function" ? new window.ResizeObserver(resize) : null;

  function refresh() {
    frames = [...pages.children];
    navigation.replaceChildren(...frames.map((frame, index) => {
      const option = document.createElement("option");
      option.value = String(index + 1);
      option.textContent = String(index + 1);
      frame.dataset.pageIndex = String(index);
      return option;
    }));
    navigation.disabled = frames.length < 2;
    intersection?.disconnect();
    sizeObserver?.disconnect();
    sizeObserver?.observe(workspace);
    visible.clear();
    frames.forEach((frame) => {
      intersection?.observe(frame);
      sizeObserver?.observe(frame.firstElementChild);
    });
    updateNavigator(current);
    updateCareView();
    resize();
  }

  function switchView(view) {
    shell.dataset.smallView = view;
    get("editViewBtn").setAttribute("aria-pressed", String(view === "edit"));
    get("previewViewBtn").setAttribute("aria-pressed", String(view === "preview"));
    updateCareView();
    resize();
  }

  function setProof(active) {
    proof = active;
    shell.classList.toggle("print-proof", proof);
    get("proofBtn").setAttribute("aria-pressed", String(proof));
    setPrintPresentation("proof", proof);
  }

  function selectCareView(mode) {
    careMode = mode;
    setProof(mode === "paper");
    save();
    switchView("preview");
  }

  function resizeWithMotion() {
    const page = frames[current]?.firstElementChild;
    const before = motionAllowed() && !proof && frames.length <= 30 ? page?.getBoundingClientRect() : null;
    resize();
    if (!before?.width) return;
    const after = page.getBoundingClientRect();
    if (!after.width) return;
    const x = (before.left - after.left) / scale;
    const y = (before.top - after.top) / scale;
    const ratio = before.width / after.width;
    if (Math.abs(x) + Math.abs(y) < 1 && Math.abs(ratio - 1) < 0.01) return;
    page.animate([
      { transformOrigin: "top left", transform: "translate(" + x + "px, " + y + "px) scale(" + ratio + ")", opacity: 0.88 },
      { transformOrigin: "top left", transform: "none", opacity: 1 }
    ], { duration: 200, easing: "cubic-bezier(.16, 1, .3, 1)" });
  }

  function changeZoom(direction) {
    const level = direction > 0 ? ZOOM_LEVELS.find((value) => value > scale + 0.005)
      : ZOOM_LEVELS.findLast((value) => value < scale - 0.005);
    if (!level) return;
    zoom = level;
    save();
    resizeWithMotion();
  }

  const mutations = new window.MutationObserver(refresh);
  mutations.observe(pages, { childList: true });
  listen(window, "resize", resize);
  listen(mobile, "change", () => {
    updateCareView();
    resize();
  });
  listen(get("editViewBtn"), "click", () => switchView("edit"));
  listen(get("previewViewBtn"), "click", () => switchView("preview"));
  listen(get("careListBtn"), "click", () => selectCareView("list"));
  listen(get("carePaperBtn"), "click", () => selectCareView("paper"));
  listen(get("shortcutHelp"), "click", help);
  listen(get("proofBtn"), "click", () => {
    if (shell.dataset.careView === "list") {
      selectCareView("paper");
      return;
    }
    setProof(!proof);
    switchView("preview");
  });
  listen(get("spreadBtn"), "click", () => {
    spread = get("spreadBtn").getAttribute("aria-pressed") !== "true";
    save();
    resizeWithMotion();
  });
  listen(select, "change", () => {
    zoom = select.value === "fit" ? "fit" : Number(select.value);
    if (zoom === "fit") spread = null;
    save();
    resizeWithMotion();
  });
  listen(get("zoomOut"), "click", () => changeZoom(-1));
  listen(get("zoomIn"), "click", () => changeZoom(1));
  const darkMode = get("darkMode");
  const updateTheme = () => {
    shell.dataset.theme = darkMode.checked ? "dark" : "light";
    safeSetItem(VIEW_KEY + "_theme", shell.dataset.theme);
  };
  if (darkMode) {
    darkMode.checked = safeGetItem(VIEW_KEY + "_theme") === "dark";
    updateTheme();
    listen(darkMode, "change", updateTheme);
  }
  listen(navigation, "change", () => {
    navigationUntil = Date.now() + 600;
    updateNavigator(Number(navigation.value) - 1);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    frames[current]?.scrollIntoView({ block: "start", inline: "nearest", behavior: reduce ? "instant" : "smooth" });
  });
  listen(pages, "wheel", (event) => {
    if (!(event.ctrlKey || event.metaKey) || inputFocused(event)) return;
    event.preventDefault();
    changeZoom(event.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  listen(document, "keydown", (event) => {
    if (event.altKey || shell.hasAttribute("inert") || event.defaultPrevented) return;
    const modified = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (modified && key === "p") {
      event.preventDefault();
      printPlan();
      return;
    }
    if (inputFocused(event)) return;
    if (modified && pages.contains(event.target) && ["+", "=", "-"].includes(key)) {
      event.preventDefault();
      changeZoom(key === "-" ? -1 : 1);
    } else if (!modified && key === "n") {
      event.preventDefault();
      focusEditorField("newGroupStart");
    } else if (!modified && key === "s") {
      event.preventDefault();
      focusEditorField("studentName");
    } else if (!modified && key === "?") {
      event.preventDefault();
      help();
    }
  });
  switchView("edit");
  refresh();

  return () => {
    cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
    stylesheet.media = "print";
    shell.classList.remove("print-proof");
    if (proof) setPrintPresentation("proof", false);
    sizeObserver?.disconnect();
    intersection?.disconnect();
    mutations.disconnect();
  };
}
