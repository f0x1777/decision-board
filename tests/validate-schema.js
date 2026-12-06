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
  const dataPath = join(root, "data", "sample.json");

  const [schemaText, dataText] = await Promise.all([
    readFile(schemaPath, "utf-8"),
    readFile(dataPath, "utf-8"),
  ]);

  const schema = JSON.parse(schemaText);
  const data = JSON.parse(dataText);

  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);

  const validate = ajv.compile(schema);
  const valid = validate(data);

  if (valid) {
    console.log("Schema validation passed: data/sample.json is valid.");
    process.exit(0);
  } else {
    console.error("Schema validation failed:");
    for (const error of validate.errors) {
      console.error(`  - ${error.instancePath || "/"}: ${error.message}`);
      if (error.params) {
        console.error(`    params: ${JSON.stringify(error.params)}`);
      }
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
