#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

async function main() {
  const schemaPath = join(root, "schema", "board.schema.json");
  const files = ["data/sample.json", "data/lumen.json"];
  const schema = JSON.parse(await readFile(schemaPath, "utf-8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  let failed = false;
  for (const file of files) {
    const data = JSON.parse(await readFile(join(root, file), "utf-8"));
    if (validate(data)) {
      console.log(`Schema validation passed: ${file} is valid.`);
      continue;
    }
    failed = true;
    console.error(`Schema validation failed: ${file}`);
    for (const error of validate.errors) {
      console.error(`  - ${error.instancePath || "/"}: ${error.message}`);
      if (error.params) console.error(`    params: ${JSON.stringify(error.params)}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
