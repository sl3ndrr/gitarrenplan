export const STORAGE_KEY = "gitarrenunterricht_state_v3";

function createStudent(groupIndex, studentIndex, overrides = {}) {
  return {
    id: "student-" + groupIndex + "-" + (studentIndex + 1),
    name: "Person " + (studentIndex + 1),
    className: "Klasse " + ((studentIndex % 4) + 1) + " a",
    ...overrides
  };
}

export function createState(groupCount = 2, options = {}) {
  const {
    longContent = false,
    minRows = 3,
    studentsPerGroup = 2,
    term = "Schuljahr 2026/2027"
  } = options;
  const groups = Array.from({ length: groupCount }, (_, groupIndex) => ({
    id: "group-" + (groupIndex + 1),
    day: groupIndex % 2 ? "Dienstag" : "Montag",
    time: 15 + groupIndex + ":00 Uhr - fortlaufender Kurs",
    students: Array.from({ length: studentsPerGroup }, (_, studentIndex) => (
      createStudent(groupIndex, studentIndex, studentIndex === 0 ? {
        name: "Sehr langer Name mit mehreren Bestandteilen und zusätzlicher Bezeichnung"
      } : {})
    ))
  }));

  if (longContent && groups[0]) {
    groups[0].day = "Außergewöhnlich langer Wochentag mit sicherem Umbruch";
    groups[0].time = "Nachmittagskurs mit besonders langer Gruppenbezeichnung und zusätzlichen Angaben";
    groups[0].students = Array.from({ length: studentsPerGroup }, (_, studentIndex) => (
      createStudent(0, studentIndex, {
        name: "Sehr langer Name mit mehreren Bestandteilen und Zusatz Nummer " + (studentIndex + 1),
        className: "Ausführliche Klassenbezeichnung " + (studentIndex + 1)
      })
    ));
  }

  return {
    version: 3,
    revision: 7,
    updatedAt: "2026-09-04T08:00:00.000Z",
    activePlanId: "plan-1",
    minRows,
    plans: [{
      id: "plan-1",
      name: "Responsiver Testplan",
      meta: {
        title: longContent
          ? "Gitarrenunterricht mit einem sehr langen, sicher umbrechenden Dokumenttitel"
          : "Gitarrenunterricht mit einem langen Titel",
        teacher: longContent
          ? "Lehrkraft mit einem außergewöhnlich langen Namen für die Druckprüfung"
          : "Lehrkraft mit langem Namen",
        location: longContent
          ? "Musikraum im zweiten Obergeschoss mit ausführlicher Ortsbeschreibung"
          : "Musikraum im zweiten Obergeschoss",
        term
      },
      groups
    }]
  };
}

export function createFortyStudentState() {
  const state = createState(1, { studentsPerGroup: 40, minRows: 6 });
  state.plans[0].groups[0].students.forEach((item, index) => {
    item.name = "Person " + String(index + 1).padStart(2, "0");
  });
  return state;
}

const careNames = [
  "Liv Abendroth", "Nils Birk", "Jara Holst", "Timon Wiese", "Ronja Kern", "Jette Kiesel", "Loris Wend",
  "Svea Hain", "Keno Sommerfeld", "Tilda Bergau", "Fiete Lenz", "Isa Klett", "Miko Seidel", "Juno Hartig",
  "Tessa Ried", "Ari Wendt", "Linn Rehberg", "Finnja Mertens", "Matti Funk", "Lene Ahrens", "Lio Wolfert"
];

export function createCareState({ showCareInstructions = true, count = 7, orientation = "portrait" } = {}) {
  const state = createState(0);
  state.version = 5;
  const plan = state.plans[0];
  plan.name = "Gitarrenunterricht Freitag";
  plan.meta = {
    title: "Gitarrenunterricht", teacher: "Alex Fink", contact: "musik@example.invalid",
    location: "Schule am Silberbach", term: "Schuljahr 2026/27",
    scheduleMode: "single", day: "Freitag", room: "Klangraum 4"
  };
  plan.layout = { output: "care", minRows: 12, showCareInstructions, orientation };
  const windows = [
    ["13:10", "13:40"], ["13:45", "14:20"], ["14:25", "14:55"], ["15:00", "15:30"],
    ["15:35", "16:05"], ["16:10", "16:40"], ["16:45", "17:15"]
  ];
  const rules = ["pickup", "send", "independent", "send", "", "pickup", "independent"];
  const exceptions = {
    4: { careRule: "independent" },
    9: { careNote: "Danach Abholung" },
    17: { careNote: "Am Seiteneingang warten" }
  };
  let nameIndex = 0;
  plan.groups = [3, 4, 3, 3, 3, 3, 2].slice(0, count).map((quantity, i) => ({
    id: "care-group-" + i, label: "Gruppe " + "ABCDEFG"[i], start: windows[i][0], end: windows[i][1],
    careRule: rules[i], careNote: i === 3 ? "Treffpunkt am Hof" : "",
    students: Array.from({ length: quantity }, (_, j) => {
      const index = nameIndex++;
      return createStudent(i, j, {
        name: careNames[index], className: (2 + (index % 3)) + "ab"[index % 2],
        ...exceptions[index]
      });
    })
  }));
  return state;
}

export function createCareLongState(orientation) {
  const state = createCareState({ orientation, count: 1 });
  const plan = state.plans[0];
  plan.layout.showUpdatedAt = false;
  plan.layout.showNotes = true;
  plan.meta.contact = "";
  const group = plan.groups[0];
  group.students = Array.from({ length: 40 }, (_, i) => {
    const number = String(i + 1).padStart(2, "0");
    return createStudent(0, i, {
      name: "Fenja-Malin Westerfeld-Rosenbach " + number, className: (2 + (i % 3)) + "a",
      ...(i % 4 === 0 ? {
        careRule: "send", careNote: "Nach dem Unterricht mit dem Instrumentenkoffer vor der Bücherei auf die Abholung warten."
      } : {})
    });
  });
  return state;
}

export async function seedState(page, state) {
  await page.addInitScript(({ key, value }) => {
    localStorage.setItem(key, JSON.stringify(value));
  }, { key: STORAGE_KEY, value: state });
}

export async function replaceState(page, state) {
  await page.evaluate(async ({ key, value }) => {
    const [{ initialiseState }, { render }] = await Promise.all([
      import("/js/state.js"),
      import("/js/render.js")
    ]);
    localStorage.setItem(key, JSON.stringify(value));
    initialiseState(value);
    render();
  }, { key: STORAGE_KEY, value: state });
}
