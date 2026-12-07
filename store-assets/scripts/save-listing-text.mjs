// Save the text of every Store listing as one Markdown file per language, so the
// repo keeps a readable record of what Partner Center holds.
//
//   node store-assets/scripts/save-listing-text.mjs <export.csv>
//
// <export.csv> is the file from Partner Center > Export listings. Files are
// written to store-assets/listings/. Don't edit them by hand: the import CSV is
// generated from store-assets/listing-source/, not from these.
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve(import.meta.dirname, "../../store-assets/listings");

const source = process.argv[2];
if (!source || !fs.existsSync(source)) {
  console.error("Usage: node store-assets/scripts/save-listing-text.mjs <export.csv>");
  process.exit(1);
}

const [header, ...rows] = parseCsv(fs.readFileSync(source, "utf8"));
const type = header.findIndex((name) => /^Type\b/.test(name));
const text = new Map(rows.filter((row) => row[type] === "Text").map((row) => [row[0], row]));
const locales = header
  .map((name, column) => ({ name, column }))
  .filter(({ name, column }) => column > type && name !== "default");

const SECTIONS = [
  ["Product name", "Title"],
  ["Short title", "ShortTitle"],
  ["Short description", "ShortDescription"],
  ["Description", "Description"],
  ["What's new in this version", "ReleaseNotes"],
  ["Developed by", "DevStudio"],
];
const LISTS = [
  ["Product features", /^Feature\d+$/],
  ["Search terms", /^SearchTerm\d+$/],
];

fs.mkdirSync(OUT, { recursive: true });
for (const { name: locale, column } of locales) {
  const value = (field) => (text.get(field)?.[column] ?? "").replace(/\r\n/g, "\n").trim();
  const used = new Set();
  const out = [`# Microsoft Store listing: ${locale}`];

  for (const [title, field] of SECTIONS) {
    used.add(field);
    if (value(field)) out.push(`## ${title}`, "```text\n" + value(field) + "\n```");
  }
  for (const [title, pattern] of LISTS) {
    const fields = [...text.keys()].filter((field) => pattern.test(field));
    fields.forEach((field) => used.add(field));
    const items = fields.map(value).filter(Boolean);
    if (items.length) out.push(`## ${title}`, items.map((item) => `- ${item}`).join("\n"));
  }
  // Anything else that is filled in, such as captions or the developer name.
  for (const field of text.keys()) {
    if (!used.has(field) && value(field)) out.push(`## ${field}`, "```text\n" + value(field) + "\n```");
  }

  fs.writeFileSync(path.join(OUT, `${locale}.md`), out.join("\n\n") + "\n", "utf8");
  console.log(`store-assets/listings/${locale}.md`);
}

// Minimal RFC4180 reader: handles quoted commas, quotes and newlines.
function parseCsv(input) {
  const data = input.replace(/^﻿/, "");
  const result = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < data.length; i++) {
    const c = data[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (data[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); result.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field.length || row.length) { row.push(field); result.push(row); }
  return result;
}
