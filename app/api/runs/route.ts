import { desc, eq } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { getDb } from "../../../db";
import { screeningResults, screeningRuns } from "../../../db/schema";
import type { ScreeningResult, ScreeningRunPayload } from "../../../lib/screener";

type RuntimeEnv = {
  UPLOADS: R2Bucket;
};

function serializeResult(runId: string, result: ScreeningResult) {
  return {
    id: `${runId}:${result.id}`,
    runId,
    stockId: result.id,
    name: result.name,
    isin: result.isin,
    nseCode: result.nseCode,
    bseCode: result.bseCode,
    industry: result.industry,
    isFinancial: result.isFinancial,
    gateStatus: result.gateStatus,
    decision: result.decision,
    notes: result.notes,
    failures: JSON.stringify(result.failures),
    warnings: JSON.stringify(result.warnings),
    checks: JSON.stringify(result.checks),
    metrics: JSON.stringify(result.metrics),
    updatedAt: new Date(),
  };
}

function deserializeResult(row: typeof screeningResults.$inferSelect): ScreeningResult {
  return {
    id: row.stockId,
    name: row.name,
    isin: row.isin,
    nseCode: row.nseCode,
    bseCode: row.bseCode,
    industry: row.industry,
    isFinancial: row.isFinancial,
    gateStatus: row.gateStatus as ScreeningResult["gateStatus"],
    decision: row.decision as ScreeningResult["decision"],
    notes: row.notes,
    failures: JSON.parse(row.failures),
    warnings: JSON.parse(row.warnings),
    checks: JSON.parse(row.checks),
    metrics: JSON.parse(row.metrics),
  };
}

export async function GET() {
  try {
    const db = getDb();
    const [run] = await db
      .select()
      .from(screeningRuns)
      .orderBy(desc(screeningRuns.importedAt))
      .limit(1);

    if (!run) return Response.json({ run: null });
    const rows = await db
      .select()
      .from(screeningResults)
      .where(eq(screeningResults.runId, run.id));

    return Response.json({
      run: {
        id: run.id,
        fileName: run.fileName,
        importedAt: run.importedAt.toISOString(),
        missingColumns: JSON.parse(run.missingColumns),
        results: rows.map(deserializeResult),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load the latest run";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const file = form.get("file");
    const payloadValue = form.get("payload");

    if (!(file instanceof File) || typeof payloadValue !== "string") {
      return Response.json({ error: "CSV file and evaluated payload are required" }, { status: 400 });
    }
    if (file.size > 10 * 1024 * 1024) {
      return Response.json({ error: "CSV files must be smaller than 10 MB" }, { status: 413 });
    }

    const payload = JSON.parse(payloadValue) as ScreeningRunPayload;
    if (!Array.isArray(payload.results) || payload.results.length === 0) {
      return Response.json({ error: "No screening results were provided" }, { status: 400 });
    }

    const runId = crypto.randomUUID();
    const rawKey = `screening-runs/${runId}/${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const runtime = env as unknown as RuntimeEnv;
    await runtime.UPLOADS.put(rawKey, file.stream(), {
      httpMetadata: { contentType: file.type || "text/csv" },
      customMetadata: { originalName: file.name },
    });

    const db = getDb();
    await db.insert(screeningRuns).values({
      id: runId,
      fileName: file.name,
      rawKey,
      importedAt: new Date(payload.importedAt),
      total: payload.results.length,
      reviewCount: payload.results.filter((result) => result.gateStatus === "review").length,
      rejectedCount: payload.results.filter((result) => result.gateStatus === "rejected").length,
      missingColumns: JSON.stringify(payload.missingColumns),
    });

    for (let index = 0; index < payload.results.length; index += 40) {
      const chunk = payload.results.slice(index, index + 40).map((result) => serializeResult(runId, result));
      await db.insert(screeningResults).values(chunk);
    }

    return Response.json({ runId }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save the screening run";
    return Response.json({ error: message }, { status: 500 });
  }
}
