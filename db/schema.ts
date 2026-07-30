import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const screeningRuns = sqliteTable(
  "screening_runs",
  {
    id: text("id").primaryKey(),
    fileName: text("file_name").notNull(),
    rawKey: text("raw_key").notNull(),
    importedAt: integer("imported_at", { mode: "timestamp_ms" }).notNull(),
    total: integer("total").notNull(),
    reviewCount: integer("review_count").notNull(),
    rejectedCount: integer("rejected_count").notNull(),
    missingColumns: text("missing_columns").notNull().default("[]"),
  },
  (table) => [index("screening_runs_imported_at_idx").on(table.importedAt)],
);

export const screeningResults = sqliteTable(
  "screening_results",
  {
    id: text("id").primaryKey(),
    runId: text("run_id")
      .notNull()
      .references(() => screeningRuns.id, { onDelete: "cascade" }),
    stockId: text("stock_id").notNull(),
    name: text("name").notNull(),
    isin: text("isin").notNull().default(""),
    nseCode: text("nse_code").notNull().default(""),
    bseCode: text("bse_code").notNull().default(""),
    industry: text("industry").notNull(),
    isFinancial: integer("is_financial", { mode: "boolean" }).notNull(),
    gateStatus: text("gate_status").notNull(),
    decision: text("decision").notNull().default("pending"),
    notes: text("notes").notNull().default(""),
    failures: text("failures").notNull(),
    warnings: text("warnings").notNull(),
    checks: text("checks").notNull(),
    metrics: text("metrics").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("screening_results_run_idx").on(table.runId),
    index("screening_results_decision_idx").on(table.decision),
    index("screening_results_industry_idx").on(table.industry),
  ],
);
