#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

function report(file, validate) {
  if (validate(file.data)) {
    console.log(`Schema validation passed: ${file.name} is valid.`);
    return false;
  }
  console.error(`Schema validation failed: ${file.name}`);
  for (const error of validate.errors) {
    console.error(`  - ${error.instancePath || "/"}: ${error.message}`);
    if (error.params) console.error(`    params: ${JSON.stringify(error.params)}`);
  }
  return true;
}

async function load(name) {
  return { name, data: JSON.parse(await readFile(join(root, name), "utf-8")) };
}

async function main() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const full = ajv.compile(JSON.parse(await readFile(join(root, "schema", "board.schema.json"), "utf-8")));
  const lite = ajv.compile(JSON.parse(await readFile(join(root, "schema", "board-lite.schema.json"), "utf-8")));
  const sample = await load("data/sample.json");
  const lumen = await load("data/lumen.json");
  const home = await load("data/home-demo.json");
  const models = await load("data/models-demo.json");
  const example = await load("data/lite-example.json");
  const group = await load("data/quarry-group.json");
  let failed = false;
  for (const file of [sample, lumen, home, models]) if (report(file, full)) failed = true;
  for (const file of [sample, lumen, home, models, example, group]) if (report(file, lite)) failed = true;
  if (full(example.data)) {
    failed = true;
    console.error("The lite example should not satisfy the full board schema.");
  } else {
    console.log("Schema validation passed: data/lite-example.json is not a full board.");
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
