/* Active catalogue contract. This runs without a browser or a user workspace:
   it prevents an accidental legacy import, missing category or malformed
   database spec from shipping in the template picker. */
/* template-kit intentionally shares the production inline-markdown helper.
   That import chain registers a browser unload handler, so provide the tiny
   inert surface it needs while this is running in Node. */
(globalThis as any).window = { addEventListener() {}, removeEventListener() {} };
(globalThis as any).document = { addEventListener() {}, removeEventListener() {} };

const { TEMPLATES, TEMPLATE_CATEGORIES, templateBlocks } = await import("../public/notes/js/templates-data.js");

let failures = 0;
const check = (label: string, pass: unknown, detail?: unknown) => {
  if (pass) console.log(`  ok   ${label}`);
  else { failures += 1; console.error(`  FAIL ${label}${detail === undefined ? "" : ` — ${JSON.stringify(detail)}`}`); }
};

console.log("\n[template library]");
/* The catalogue is the full designed library now (it grew from the original four study templates). */
check("the library is the full designed catalogue", TEMPLATES.length >= 40, TEMPLATES.length);
check("every category is one of the six library categories", JSON.stringify(TEMPLATE_CATEGORIES) === JSON.stringify(["Study & Education", "Résumés & Cover Letters", "Official Documents", "Letters", "Planning & Productivity", "Lists"]), TEMPLATE_CATEGORIES);
check("template ids are unique", new Set(TEMPLATES.map((entry) => entry.id)).size === TEMPLATES.length);
check("templates open at normal document width unless they ask for full width", TEMPLATES.every((entry) => entry.wide !== true), TEMPLATES.filter((entry) => entry.wide === true).map((entry) => entry.id));

for (const entry of TEMPLATES) {
  const blocks = templateBlocks(entry);
  check(`${entry.id} has editable page content`, blocks.length > 0, blocks.length);
  check(`${entry.id} has a meaningful description`, entry.desc.trim().length >= 32, entry.desc);
  const databases = entry.databases || [];
  for (const database of databases) {
    check(`${entry.id}/${database.name} has a title property`, database.properties.some((property: any) => property.type === "title"));
    check(`${entry.id}/${database.name} has a usable view`, database.views?.length > 0, database.views);
    check(`${entry.id}/${database.name} has representative records`, database.records?.length > 0, database.records);
  }
}

if (failures) process.exitCode = 1;
else console.log(`\nVerified ${TEMPLATES.length} templates and ${TEMPLATES.reduce((sum, entry) => sum + (entry.databases?.length || 0), 0)} live databases.`);
