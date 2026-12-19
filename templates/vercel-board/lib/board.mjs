// Runtime glue to @vercel/board. In a Vercel deployment the SDK authenticates as the
// project through OIDC: no secret is stored. Locally it uses `vercel login`.

import { readFileSync } from "node:fs";
import { board } from "@vercel/board";
import { collectAcks } from "./acks.mjs";
import { PROJECT_THREAD, entryIdempotencyKey, entryMessage, threadIdempotencyKey, threadKey } from "./entries.mjs";

const config = JSON.parse(readFileSync(new URL("../board.config.json", import.meta.url), "utf8"));
const threadMap = JSON.parse(readFileSync(new URL("../threads.json", import.meta.url), "utf8"));

export const projectId = config.projectId;
export const channel = config.channel;

const team = board(config.boardName ? { name: config.boardName } : undefined);
const writer = team.as("decision-board");

/** Message id of the thread for an item: the static map, else a labelled thread, else create it. */
export async function threadFor(key) {
  if (typeof threadMap[key] === "string") return threadMap[key];
  const labels = { "db-project": projectId, "db-item": key };
  const found = await team.threads({ channel, label: labels, limit: 1 });
  const root = found.threads?.[0]?.message;
  if (root?.id) return root.id;
  const text = key === PROJECT_THREAD ? `Decision board "${projectId}": project-level entries` : `Decision board "${projectId}": answers for ${key}`;
  const created = await writer.post(channel, { text, labels, id: threadIdempotencyKey(projectId, key) });
  return created.id;
}

/** Post one validated entry as a reply in its thread. The same entry id never posts twice. */
export async function postEntry(doc) {
  const thread = await threadFor(threadKey(doc));
  await writer.reply(thread, { text: entryMessage(doc), id: entryIdempotencyKey(projectId, doc.id) });
}

/** The acks agents wrote in the channel: the latest 100 messages. */
export async function readAcks() {
  const page = await team.channel(channel).messages({ limit: 100 });
  return collectAcks(page.messages);
}
