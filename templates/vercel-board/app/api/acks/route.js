import { readAcks } from "../../../lib/board.mjs";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return Response.json(await readAcks());
  } catch (error) {
    console.error("decision-board: acks failed", error?.code || error?.message);
    return Response.json({ error: "board_unavailable" }, { status: 502 });
  }
}
