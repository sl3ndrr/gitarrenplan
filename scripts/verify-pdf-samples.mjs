import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const outputDirectory = path.resolve("output/pdf");
const renderedDirectory = path.join(outputDirectory, "rendered");
const manifest = JSON.parse(readFileSync(path.join(outputDirectory, "manifest.json"), "utf8"));
const results = [];

mkdirSync(renderedDirectory, { recursive: true });

function hasCompletePng(file) {
  const bytes = readFileSync(file);
  const trailer = bytes.subarray(Math.max(0, bytes.length - 12)).toString("hex");
  return trailer === "0000000049454e44ae426082";
}

function words(value) {
  return value.replace(/-\r?\n[\t ]*(?=\p{L})/gu, "-").replace(/\s+/gu, " ").trim();
}

function assertText(text, expected, message) {
  for (const phrase of expected ?? []) {
    if (!text.toLocaleLowerCase("de").includes(phrase.toLocaleLowerCase("de"))) {
      throw new Error(message + ": „" + phrase + "“ fehlt.");
    }
  }
}

for (const sample of manifest.samples) {
  const pdfPath = path.join(outputDirectory, sample.file);
  const info = execFileSync("pdfinfo", [pdfPath], { encoding: "utf8" });
  const pageCount = Number.parseInt(info.match(/^Pages:\s+(\d+)$/m)?.[1] || "0", 10);
  const sizeMatch = info.match(/^Page size:\s+([\d.]+) x ([\d.]+) pts/m);

  if (pageCount !== sample.expectedPages) {
    throw new Error(sample.file + ": erwartet " + sample.expectedPages + " Seiten, erhalten " + pageCount);
  }
  if (!sizeMatch) {
    throw new Error(sample.file + ": Seitengröße konnte nicht gelesen werden.");
  }

  const width = Number.parseFloat(sizeMatch[1]);
  const height = Number.parseFloat(sizeMatch[2]);
  const expectedSize = sample.orientation === "landscape" ? [841.89, 595.28] : [595.28, 841.89];
  if (Math.abs(width - expectedSize[0]) > 1 || Math.abs(height - expectedSize[1]) > 1) {
    throw new Error(sample.file + ": falsches A4-Format (" + width + " x " + height + ").");
  }

  // Raw extraction retains printed hyphens at a wrapped surname.
  const extraction = sample.grid === "care" ? ["-raw"] : [];
  const rawText = execFileSync("pdftotext", [...extraction, "-enc", "UTF-8", pdfPath, "-"], { encoding: "utf8" });
  const pages = rawText.split("\f").slice(0, pageCount).map(words);
  for (const [index, pageText] of pages.entries()) {
    if (!pageText) throw new Error(sample.file + ": Leere Seite " + (index + 1));
    const number = pageCount > 1 ? ["Seite " + (index + 1) + " von " + pageCount] : [];
    assertText(pageText, [...sample.perPage, ...number], sample.file + ", Seite " + (index + 1));
  }
  const text = words(rawText);
  assertText(text, sample.required, sample.file);
  for (const phrase of sample.forbidden ?? []) {
    if (text.includes(phrase)) throw new Error(sample.file + ": unerwarteter Text „" + phrase + "“.");
  }
  for (const phrase of [...(sample.unique ?? []), ...(sample.uniqueHeader ?? [])]) {
    const occurrences = text.split(phrase).length - 1;
    if (occurrences !== 1) throw new Error(sample.file + ": „" + phrase + "“ wurde " + occurrences + "-mal gefunden.");
  }
  const tokens = text.split(" ");
  for (const [label, expected] of Object.entries(sample.classCounts ?? {})) {
    const occurrences = tokens.filter((token) => token === label).length;
    if (occurrences !== expected) throw new Error(sample.file + ": Klasse " + label + " kommt " + occurrences + "-mal statt " + expected + "-mal vor.");
  }

  const outputPrefix = path.join(renderedDirectory, path.basename(sample.file, ".pdf") + "-page");
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const pagePrefix = outputPrefix + "-" + pageNumber;
    const renderArgs = [
      "-f",
      String(pageNumber),
      "-l",
      String(pageNumber),
      "-singlefile",
      "-png",
      "-r",
      "110",
      pdfPath,
      pagePrefix
    ];
    execFileSync("pdftoppm", renderArgs);
    if (!hasCompletePng(pagePrefix + ".png")) {
      throw new Error(sample.file + ": PNG-Seite " + pageNumber + " wurde unvollständig gerendert.");
    }
    if (sample.grayscale) {
      const grayscalePrefix = pagePrefix + "-graustufen";
      execFileSync("pdftoppm", ["-gray", ...renderArgs.slice(0, -1), grayscalePrefix]);
      if (!hasCompletePng(grayscalePrefix + ".png")) throw new Error(sample.file + ": Graustufen-PNG ist unvollständig.");
    }
  }

  results.push({
    file: sample.file,
    pages: pageCount,
    pageSizePoints: { width, height },
    renderedPages: pageCount,
    verified: true
  });
}

const summary = {
  verifiedAt: new Date().toISOString(),
  samples: results
};
writeFileSync(
  path.join(outputDirectory, "verification.json"),
  JSON.stringify(summary, null, 2) + "\n",
  "utf8"
);
console.log("PDF-Prüfung erfolgreich: " + results.length + " Dateien, "
  + results.reduce((sum, item) => sum + item.pages, 0) + " A4-Seiten.");
