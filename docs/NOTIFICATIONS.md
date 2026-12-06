# Notifications

Two optional ways to hear about a new item that blocks other work. Both stay quiet until someone turns them on. Neither one writes the board JSON.

## In the browser

Sprint settings has **Board pings**. It is off until the operator checks it.

When it is on, and the page loaded the board with `fetch` (the modular page, `?data=`, or `boards.json`), the page reads those same files again every N seconds. N is the number in **Every**, from 15 to 300, default 60.

A new blocking item is one on the current sprint, not done, with a non-empty `blocks` list, whose id was not in the previous read. The page then:

- asks the browser to show a notification, if the operator has allowed notifications
- re-renders, so the tab title count (`(n)` for items that need you) updates

The first read after turning pings on sets the baseline and does not notify.

A single file with the board inlined (`decision-board.html`, a Claude artifact, a canvas) has nothing to poll. The control is disabled there.

## GitHub Action

[`.github/workflows/notify.yml.example`](../.github/workflows/notify.yml.example) does not run. Copy it to `.github/workflows/notify.yml` to turn it on.

It runs on a push that touches `data/**` or `boards.json`. [`scripts/notify-diff.mjs`](../scripts/notify-diff.mjs) diffs the board JSON against the previous commit and lists items that are newly pending (`needs` is `you`, or a confirmation) or newly blocking (`blocks` is non-empty).

Set the repository secret `NOTIFY_WEBHOOK` to one of:

| Host | What is posted |
|---|---|
| `hooks.slack.com` | `{ "text" }` |
| `discord.com` or `discordapp.com` | `{ "content" }` |
| `ntfy.sh` | plain text, title "Decision board" |
| `api.telegram.org` | `{ "chat_id", "text" }`. Also set `TELEGRAM_CHAT_ID`. |
| anything else `http` or `https` | `{ "text" }` |

If `NOTIFY_WEBHOOK` is empty, the script exits without posting. If the diff has no new pending or blocking item, it also posts nothing.
