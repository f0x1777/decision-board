# GitHub Pages template

Static hosting with the tokenless GitHub issue link channel. `npx decision-board init` copies these
files; they also work by hand.

- `.github/workflows/decision-board-pages.yml` publishes the site folder to GitHub Pages. Actions are pinned to commit SHAs.
- `scripts/gh-inbox.mjs` lists new `decision-board-entry` issues opened by the operator.
- `scripts/gh-ack.mjs` records the entries you handled in the board data, comments `decision-board-ack <id>` and closes the issue.
- `scripts/gh-lib.mjs` holds the pure parsing, with tests in `tests/init/github-pages.test.js`.

Replace `__BRANCH__` and `__SITE_DIR__` in the workflow, enable Pages with source "GitHub Actions"
(Settings, Pages), and create the label once: `gh label create decision-board-entry --repo <owner>/<repo>`.
