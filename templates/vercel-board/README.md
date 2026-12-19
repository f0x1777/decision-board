# Vercel Board template

A minimal Next.js app that serves the decision board at `/` and stores the answers in
[Vercel Board](https://vercel.com/docs/board) (experimental, free on all plans). The operator
logs in to Vercel once per device; any agent reads the answers with `vercel board` (Vercel CLI 69.4 or later).

```text
board (public/index.html)  --POST /api/entries-->  Next route  --@vercel/board (OIDC)-->  channel thread
board                      <--GET  /api/acks-----  Next route  <--agent replies "ack <id>"--  agent
```

Set `"api": { "base": "/api" }` in `project` of the board JSON (the wizard does it).

## Setup

1. `npm install`, then put the board runtime and your board JSON in `public/` (the wizard does it).
2. Edit `board.config.json`: `projectId` must equal `project.id` in the board JSON; `channel` is the Board channel.
3. Deploy: `vercel deploy --prod` (create the project on first run).
4. **Turn on Vercel Authentication for all deployments** (Project, Settings, Deployment Protection). The default
   leaves the production `.vercel.app` domain public, and this app writes to your board for anyone who can reach it.
   Also check that `Cache-Control: no-store` stays on `/api/*` (see `next.config.mjs`).
5. **Create a private channel and grant this project only**, so the new-board default grant (every project, previews included)
   does not apply:

   ```bash
   vercel board channels create decision-board --private
   vercel board grants                                  # find your grant id, for example g4
   vercel board grants create -p <project> -e production --can 'decision-board=read,post,react,label'
   vercel board grants update <your grant id> --add-user teammate@example.com   # let others in
   ```

   Add `-e preview` only if you want previews to write too.

## Agents

```bash
node scripts/vboard-inbox.mjs --pretty            # new entries and human replies, cursor in .vboard-cursor.json
node scripts/vboard-ack.mjs <entryId> --by run-1 --note "closed the item"
```

Or directly: `vercel board read decision-board --label db-project=<projectId>`.

## Notes and limits

- A message holds 10,000 characters. A large entry is sent compact (big fields cut, their sha256 kept), the same
  convention as the GitHub link channel. Confirmations: compare `objectSha256` with the sha256 of the canonical JSON of the current package object.
- Acks are read from the latest 100 messages of the channel. Ack promptly; an older ack drops out of the page's view.
- `threads.json` maps an item id to the message id of a thread you already opened for it. Without a mapping the app finds or creates a thread labelled `db-item=<id>`.
- Board is experimental and stores data in the United States.
