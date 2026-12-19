import { postEntry, projectId } from "../../../lib/board.mjs";
import { MAX_BODY_BYTES, checkRequest, validateEntry } from "../../../lib/entries.mjs";

export const dynamic = "force-dynamic";

const reply = (status, body) => Response.json(body, { status });

export async function POST(request) {
  const gate = checkRequest(request.headers);
  if (!gate.ok) return reply(gate.status, { error: gate.error });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) return reply(413, { error: "too_large" });
  let doc;
  try {
    doc = await request.json();
  } catch {
    return reply(400, { error: "bad_json" });
  }
  const checked = validateEntry(doc, { projectId });
  if (!checked.ok) return reply(checked.status, { error: checked.error });
  try {
    await postEntry(checked.doc);
  } catch (error) {
    console.error("decision-board: post failed", error?.code || error?.message);
    return reply(502, { error: "board_unavailable" });
  }
  return reply(200, { ok: true, id: checked.doc.id });
}
