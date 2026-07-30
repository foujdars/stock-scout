import { and, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { screeningResults } from "../../../db/schema";
import type { Decision } from "../../../lib/screener";

export async function PATCH(request: Request) {
  try {
    const payload = (await request.json()) as {
      runId?: string;
      stockId?: string;
      decision?: Decision;
      notes?: string;
    };

    if (!payload.runId || !payload.stockId) {
      return Response.json({ error: "runId and stockId are required" }, { status: 400 });
    }
    if (!["pending", "approved", "rejected"].includes(payload.decision ?? "")) {
      return Response.json({ error: "A valid decision is required" }, { status: 400 });
    }

    const db = getDb();
    await db
      .update(screeningResults)
      .set({
        decision: payload.decision,
        notes: payload.notes?.trim() ?? "",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(screeningResults.runId, payload.runId),
          eq(screeningResults.stockId, payload.stockId),
        ),
      );

    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save the decision";
    return Response.json({ error: message }, { status: 500 });
  }
}
