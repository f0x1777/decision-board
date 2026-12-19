#!/usr/bin/env node
import { main } from "../scripts/init/cli.mjs";

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error?.message || error);
    process.exitCode = 1;
  },
);
