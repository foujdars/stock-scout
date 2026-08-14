"use client";

import { useMemo, useState } from "react";
import {
  evaluateScreenerCsv,
  recommendedColumns,
  screenerCompanyUrl,
  type ScreeningResult,
} from "../lib/screener";

type Rating = {
  result: ScreeningResult;
  overall: number;
  gateScore: number;
  quality: number;
  growth: number;
  valuation: number;
  balance: number;
  missingFields: string[];
};

const OPTIONAL_COLUMNS = new Set([
  "Return over 1year",
  "Return over 3years",
  "Return over 5years",
]);

const JSON_TEMPLATE = Object.fromEntries([
  ...recommendedColumns.map((column) => [
    column,
    ["Name", "ISIN Code", "NSE Code", "BSE Code", "Industry"].includes(column)
      ? ""
      : null,
  ]),
  ["Data as of", "YYYY-MM-DD"],
  ["Source URL", "https://www.screener.in/company/SYMBOL/consolidated/"],
]);

const AI_PROMPT = `Read the consolidated Screener.in company page and return ONLY one valid JSON object.
Use the exact keys shown in the template below. Do not add commentary or markdown fences.
Use plain numbers only: no %, ₹, commas, "Cr", or other units. Keep codes and ISIN as strings.
Use current consolidated values. "Sales" and "Net Profit" mean current trailing-12-month values.
"Sales last year" and "Net Profit last year" mean the previous completed financial year.
Do not estimate or invent data. If Screener does not show a value, use null.

${JSON.stringify(JSON_TEMPLATE, null, 2)}`;

function clamp(value: number) {
  return Math.min(10, Math.max(0, value));
}

function average(values: number[]) {
  return values.length
    ? values.reduce((total, value) => total + value, 0) / values.length
    : 0;
}

function valueOrZero(value: number | null) {
  return value ?? 0;
}

function qualityMetric(value: number | null, strongValue = 20) {
  return clamp((valueOrZero(value) / strongValue) * 10);
}

function growthMetric(value: number | null) {
  return value == null ? 0 : clamp(5 + value / 4);
}

function ttmGrowth(current: number | null, previous: number | null) {
  if (current == null || previous == null || previous === 0) return null;
  return ((current / previous) - 1) * 100;
}

function peScore(result: ScreeningResult) {
  const { pe, industryPe } = result.metrics;
  if (pe == null || industryPe == null || industryPe <= 0) return 0;
  return clamp(15 - (pe / industryPe) * 5);
}

function pegScore(value: number | null) {
  if (value == null || value <= 0) return 0;
  return clamp(12 - value * 4);
}

function createRating(result: ScreeningResult, missingFields: string[]): Rating {
  const metrics = result.metrics;
  const gateScore = result.checks.length
    ? (result.checks.filter((check) => check.pass).length / result.checks.length) * 10
    : 0;

  const quality = average([
    qualityMetric(metrics.roe),
    qualityMetric(metrics.roe3),
    qualityMetric(metrics.roe5),
    qualityMetric(metrics.roce),
    qualityMetric(metrics.roce3),
    qualityMetric(metrics.roce5),
    qualityMetric(metrics.opm),
  ]);

  const growth = average([
    growthMetric(metrics.profit3),
    growthMetric(metrics.profit5),
    growthMetric(metrics.sales3),
    growthMetric(metrics.sales5),
    growthMetric(metrics.quarterSalesGrowth),
    growthMetric(metrics.quarterProfitGrowth),
    growthMetric(ttmGrowth(metrics.ttmSales, metrics.priorYearSales)),
    growthMetric(ttmGrowth(metrics.ttmProfit, metrics.priorYearProfit)),
  ]);

  const valuation = average([peScore(result), pegScore(metrics.peg)]);
  const balanceInputs = result.isFinancial
    ? [
        metrics.pledged === 0 ? 10 : clamp(10 - valueOrZero(metrics.pledged)),
        clamp((valueOrZero(metrics.currentRatio) / 2) * 10),
        clamp((valueOrZero(metrics.quickRatio) / 1.5) * 10),
      ]
    : [
        metrics.pledged === 0 ? 10 : clamp(10 - valueOrZero(metrics.pledged)),
        clamp(10 - valueOrZero(metrics.debtEquity) * 10),
        clamp((valueOrZero(metrics.currentRatio) / 2) * 10),
        clamp((valueOrZero(metrics.quickRatio) / 1.5) * 10),
      ];
  const balance = average(balanceInputs);

  return {
    result,
    overall: gateScore * 0.5 + quality * 0.15 + growth * 0.15 + valuation * 0.1 + balance * 0.1,
    gateScore,
    quality,
    growth,
    valuation,
    balance,
    missingFields,
  };
}

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function parseJsonRecord(input: string) {
  const cleaned = input
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const parsed = JSON.parse(cleaned) as unknown;
  const record = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new Error("Paste one flat JSON object, not an explanation or list.");
  }
  return record as Record<string, unknown>;
}

function ratingLabel(rating: Rating) {
  if (rating.result.gateStatus === "rejected") return "Hard gates failed";
  if (rating.overall >= 8.5) return "High-rated survivor";
  if (rating.overall >= 7) return "Good survivor";
  if (rating.overall >= 5.5) return "Watch carefully";
  return "Weak survivor";
}

function score(value: number) {
  return value.toFixed(1);
}

export function CompanyRater() {
  const [input, setInput] = useState("");
  const [rating, setRating] = useState<Rating | null>(null);
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState("Copy AI instructions");

  const requiredColumns = useMemo(
    () => recommendedColumns.filter((column) => !OPTIONAL_COLUMNS.has(column)),
    [],
  );

  function rateCompany() {
    try {
      const record = parseJsonRecord(input);
      const missingFields = requiredColumns.filter((column) => {
        const value = record[column];
        return value == null || String(value).trim() === "" || String(value).toLowerCase() === "na";
      });
      const csv = [
        recommendedColumns.map(csvCell).join(","),
        recommendedColumns.map((column) => csvCell(record[column])).join(","),
      ].join("\n");
      const run = evaluateScreenerCsv(csv, "ai-company-rating.json");
      const result = run.results[0];
      if (!result) throw new Error("No company record was found in the pasted JSON.");
      if (!record.Name || !String(record.Name).trim()) {
        throw new Error('The JSON must contain a company name under the exact key "Name".');
      }
      setRating(createRating(result, missingFields));
      setError("");
    } catch (caught) {
      setRating(null);
      setError(caught instanceof Error ? caught.message : "The pasted JSON could not be read.");
    }
  }

  async function copyInstructions() {
    try {
      await navigator.clipboard.writeText(AI_PROMPT);
      setCopyState("Copied");
      window.setTimeout(() => setCopyState("Copy AI instructions"), 1600);
    } catch {
      setCopyState("Copy failed — select below");
    }
  }

  const companyUrl = rating ? screenerCompanyUrl(rating.result) : null;

  return (
    <section className="workspace company-rater-page">
      <div className="workspace-heading rater-heading">
        <div>
          <p className="eyebrow">ONE-COMPANY FUNDAMENTAL AUDIT</p>
          <h1>Paste facts.<br /><em>Get a visible rating.</em></h1>
          <p>This is for a single company you already have data for. The automatic checks remain absolute — if a company fails a gate, no score can redeem it. The 0–10 score only explains how strong a passing company is relative to others.</p>
        </div>
        <div className="rater-formula">
          <span>Rating formula</span>
          <strong>10.0</strong>
          <small>50% gates · 15% quality · 15% growth · 10% valuation · 10% balance</small>
        </div>
      </div>

      <div className="rater-grid">
        <section className="rater-input-panel">
          <div className="rater-panel-title">
            <div><p className="eyebrow">STEP 01</p><h2>Paste AI-generated JSON</h2></div>
            <button onClick={() => setInput(JSON.stringify(JSON_TEMPLATE, null, 2))}>Load blank template</button>
          </div>
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder='Paste one JSON object beginning with { "Name": ... }'
            spellCheck={false}
            aria-label="AI-generated company data in JSON format"
          />
          {error && <div className="rater-error"><strong>Cannot rate this data</strong><span>{error}</span></div>}
          <button className="rater-submit" onClick={rateCompany}>Rate this company →</button>

          <details className="ai-instructions">
            <summary>Exact instructions to give your AI</summary>
            <div><button onClick={() => void copyInstructions()}>{copyState}</button></div>
            <pre>{AI_PROMPT}</pre>
          </details>
        </section>

        <section className={`rating-output ${rating ? rating.result.gateStatus : "empty"}`}>
          {!rating ? (
            <div className="rating-placeholder">
              <span>0–10</span>
              <h2>Your rating will appear here</h2>
              <p>Paste the JSON your AI produces (instructions below), using the exact field names. A missing value is treated as a failed check — nothing passes silently.</p>
            </div>
          ) : (
            <>
              <div className="rating-hero">
                <div>
                  <p className="eyebrow">{rating.result.isFinancial ? "FINANCIAL — PRELIMINARY" : "NON-FINANCIAL RATING"}</p>
                  <h2>{companyUrl ? <a href={companyUrl} target="_blank" rel="noreferrer">{rating.result.name}</a> : rating.result.name}</h2>
                  <span>{rating.result.nseCode || "No NSE"} · {rating.result.industry}</span>
                </div>
                <div className="rating-number"><strong>{score(rating.overall)}</strong><small>/ 10</small></div>
              </div>

              <div className="gate-verdict">
                <span>{rating.result.gateStatus === "review" ? "PASS" : "FAIL"}</span>
                <div><strong>{ratingLabel(rating)}</strong><small>{rating.result.checks.filter((check) => check.pass).length} of {rating.result.checks.length} automatic gates passed</small></div>
              </div>

              <div className="rating-breakdown">
                <div><span>Hard gates · 50%</span><strong>{score(rating.gateScore)}</strong></div>
                <div><span>Quality · 15%</span><strong>{score(rating.quality)}</strong></div>
                <div><span>Growth · 15%</span><strong>{score(rating.growth)}</strong></div>
                <div><span>Valuation · 10%</span><strong>{score(rating.valuation)}</strong></div>
                <div><span>Balance · 10%</span><strong>{score(rating.balance)}</strong></div>
              </div>

              {rating.missingFields.length > 0 && (
                <div className="rating-missing">
                  <strong>{rating.missingFields.length} required values missing</strong>
                  <p>{rating.missingFields.join(" · ")}</p>
                </div>
              )}

              {rating.result.isFinancial && (
                <div className="rating-warning">Financial companies require banking/NBFC-specific data such as asset quality, capital adequacy and margins before this rating can be treated as complete.</div>
              )}

              <div className="rating-audit">
                <h3>Hard-gate audit</h3>
                {rating.result.checks.map((check) => (
                  <div className={check.pass ? "pass" : "fail"} key={check.id}>
                    <i>{check.pass ? "✓" : "×"}</i>
                    <span><strong>{check.label}</strong><small>{check.rule}</small></span>
                    <b>{check.value == null ? "Missing" : String(check.value)}</b>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      </div>

      <p className="research-note">This is a rule-based research rating, not investment advice or a prediction of return. Verify every AI-extracted value against Screener and company filings.</p>
    </section>
  );
}
