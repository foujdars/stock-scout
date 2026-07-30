"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  evaluateScreenerCsv,
  recommendedColumns,
  sampleCsv,
  type Decision,
  type ScreeningResult,
  type ScreeningRunPayload,
} from "../lib/screener";

type View = "import" | "review" | "watchlist" | "rules";
type ResultFilter = "review" | "rejected" | "all";

function formatMetric(value: number | null, suffix = "%") {
  return value == null ? "—" : `${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${suffix}`;
}

function escapeCsv(value: string | number | null) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function resultLabel(result: ScreeningResult) {
  if (result.decision === "approved") return "Approved";
  if (result.decision === "rejected") return "Declined";
  if (result.gateStatus === "review") return "Peer review";
  return "Hard-gate failed";
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>("import");
  const [run, setRun] = useState<ScreeningRunPayload | null>(null);
  const [selected, setSelected] = useState<ScreeningResult | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("review");
  const [query, setQuery] = useState("");
  const [industry, setIndustry] = useState("All industries");
  const [isDragging, setIsDragging] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    fetch("/api/runs")
      .then((response) => {
        if (!response.ok) throw new Error("No saved screening run");
        return response.json();
      })
      .then((data: { run: ScreeningRunPayload | null }) => {
        if (data.run) {
          setRun(data.run);
          setView("review");
        }
      })
      .catch(() => {
        // A first visit has no database rows yet. The import desk remains usable.
      });
  }, []);

  useEffect(() => {
    if (!selected || !run) return;
    const fresh = run.results.find((result) => result.id === selected.id);
    if (fresh) setSelected(fresh);
  }, [run, selected]);

  const counts = useMemo(() => {
    const results = run?.results ?? [];
    return {
      total: results.length,
      review: results.filter((result) => result.gateStatus === "review" && result.decision === "pending").length,
      hardRejected: results.filter((result) => result.gateStatus === "rejected").length,
      approved: results.filter((result) => result.decision === "approved").length,
      financial: results.filter((result) => result.isFinancial).length,
    };
  }, [run]);

  const industries = useMemo(
    () => [
      "All industries",
      ...Array.from(new Set((run?.results ?? []).map((result) => result.industry))).sort(),
    ],
    [run],
  );

  const visibleResults = useMemo(() => {
    const base = run?.results ?? [];
    return base
      .filter((result) => {
        if (view === "watchlist") return result.decision === "approved";
        if (resultFilter === "review") return result.gateStatus === "review" && result.decision !== "rejected";
        if (resultFilter === "rejected") return result.gateStatus === "rejected" || result.decision === "rejected";
        return true;
      })
      .filter((result) => industry === "All industries" || result.industry === industry)
      .filter((result) =>
        `${result.name} ${result.nseCode} ${result.bseCode} ${result.industry}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .sort((left, right) => left.industry.localeCompare(right.industry) || left.name.localeCompare(right.name));
  }, [run, view, resultFilter, industry, query]);

  async function processFile(file: File) {
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setNotice("Please choose the CSV downloaded from Screener.");
      return;
    }

    setNotice("");
    const text = await file.text();
    const evaluated = evaluateScreenerCsv(text, file.name);
    if (!evaluated.results.length) {
      setNotice("The file has headers but no company rows.");
      return;
    }

    setRun(evaluated);
    setView("review");
    setResultFilter("review");
    setSaveState("saving");

    try {
      const form = new FormData();
      form.append("file", file);
      form.append("payload", JSON.stringify(evaluated));
      const response = await fetch("/api/runs", { method: "POST", body: form });
      if (!response.ok) throw new Error("Could not save this run");
      const data = (await response.json()) as { runId: string };
      setRun((current) => (current ? { ...current, id: data.runId } : current));
      setSaveState("saved");
    } catch {
      setSaveState("error");
      setNotice("The analysis is ready, but this run could not be saved online. You can still review and export it now.");
    }
  }

  function loadSample() {
    const file = new File([sampleCsv], "signalist-sample.csv", { type: "text/csv" });
    void processFile(file);
  }

  async function updateDecision(stockId: string, decision: Decision, notes: string) {
    setRun((current) =>
      current
        ? {
            ...current,
            results: current.results.map((result) =>
              result.id === stockId ? { ...result, decision, notes } : result,
            ),
          }
        : current,
    );

    if (!run?.id) return;
    try {
      await fetch("/api/results", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId: run.id, stockId, decision, notes }),
      });
    } catch {
      setNotice("The decision is visible now but could not be saved online.");
    }
  }

  function exportAudit() {
    if (!run) return;
    const headers = [
      "Name",
      "NSE Code",
      "BSE Code",
      "ISIN",
      "Industry",
      "Company Type",
      "Gate Status",
      "Decision",
      "Failure Reasons",
      "Review Warnings",
      "Notes",
    ];
    const lines = [
      headers.map(escapeCsv).join(","),
      ...run.results.map((result) =>
        [
          result.name,
          result.nseCode,
          result.bseCode,
          result.isin,
          result.industry,
          result.isFinancial ? "Financial" : "Non-financial",
          result.gateStatus,
          result.decision,
          result.failures.join(" | "),
          result.warnings.join(" | "),
          result.notes,
        ]
          .map(escapeCsv)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `signalist-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main>
      <header className="app-header">
        <button className="brand" onClick={() => setView("import")} aria-label="Signalist import desk">
          <span className="brand-mark"><i /><i /><i /></span>
          <span>SIGNALIST</span>
          <small>INDIA</small>
        </button>
        <nav aria-label="Primary navigation">
          <button className={view === "import" ? "active" : ""} onClick={() => setView("import")}>Import</button>
          <button className={view === "review" ? "active" : ""} onClick={() => setView("review")}>
            Review {counts.review > 0 && <span>{counts.review}</span>}
          </button>
          <button className={view === "watchlist" ? "active" : ""} onClick={() => setView("watchlist")}>
            Approved {counts.approved > 0 && <span>{counts.approved}</span>}
          </button>
          <button className={view === "rules" ? "active" : ""} onClick={() => setView("rules")}>Rulebook</button>
        </nav>
        <div className="header-meta">
          <i />
          {run ? `${run.results.length} rows loaded` : "Ready for Screener CSV"}
        </div>
      </header>

      {view === "import" && (
        <section className="import-page">
          <div className="import-intro">
            <p className="eyebrow">TRANSCRIPT-BASED INDIAN EQUITY RESEARCH</p>
            <h1>From raw CSV<br />to a <em>defensible list.</em></h1>
            <p>
              Bring your Screener Premium export. Signalist applies the hard gates,
              separates financial businesses, and leaves judgment where it belongs:
              inside a documented peer review.
            </p>
            <div className="pipeline" aria-label="Screening pipeline">
              <div><b>01</b><span>Import</span><small>Screener CSV</small></div>
              <i />
              <div><b>02</b><span>Filter</span><small>Transcript gates</small></div>
              <i />
              <div><b>03</b><span>Review</span><small>Industry peers</small></div>
              <i />
              <div><b>04</b><span>Approve</span><small>Your tracked list</small></div>
            </div>
          </div>

          <div
            className={`upload-desk ${isDragging ? "dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              const file = event.dataTransfer.files[0];
              if (file) void processFile(file);
            }}
          >
            <span className="upload-icon" aria-hidden="true">CSV</span>
            <p className="eyebrow">START A SCREENING RUN</p>
            <h2>Drop your Screener export here</h2>
            <p>Your original file and evaluated run are stored privately for future review.</p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void processFile(file);
              }}
              hidden
            />
            <button className="primary-button" onClick={() => inputRef.current?.click()}>Choose CSV file</button>
            <div className="upload-links">
              <button onClick={() => setShowColumns(true)}>See required columns</button>
              <span>·</span>
              <button onClick={loadSample}>Try a 5-company sample</button>
            </div>
            {notice && <p className="notice">{notice}</p>}
          </div>

          {run && (
            <div className="last-run">
              <div>
                <span>LAST RUN</span>
                <strong>{run.fileName}</strong>
                <small>{new Date(run.importedAt).toLocaleString("en-IN")}</small>
              </div>
              <div><strong>{counts.total}</strong><small>Imported</small></div>
              <div><strong>{counts.review}</strong><small>Awaiting review</small></div>
              <div><strong>{counts.approved}</strong><small>Approved</small></div>
              <button onClick={() => setView("review")}>Open run →</button>
            </div>
          )}
        </section>
      )}

      {(view === "review" || view === "watchlist") && (
        <section className="workspace">
          <div className="workspace-heading">
            <div>
              <p className="eyebrow">{view === "review" ? "SCREENING WORKBENCH" : "APPROVED UNIVERSE"}</p>
              <h1>{view === "review" ? "Every decision has a reason." : "Your tracked Indian equities."}</h1>
              <p>
                {view === "review"
                  ? "Hard gates are automatic. Survivors still require same-industry comparison and chart review."
                  : "Only companies you explicitly approved appear here. Re-run the screen after every result season."}
              </p>
            </div>
            <div className="run-meta">
              <span>{run?.fileName ?? "No CSV imported"}</span>
              <small>{saveState === "saving" ? "Saving…" : saveState === "error" ? "Not saved online" : run ? `Run ${new Date(run.importedAt).toLocaleDateString("en-IN")}` : ""}</small>
            </div>
          </div>

          {!run ? (
            <div className="no-run">
              <h2>No screening run yet</h2>
              <p>Import a Screener CSV before opening the review desk.</p>
              <button className="primary-button" onClick={() => setView("import")}>Go to import</button>
            </div>
          ) : (
            <>
              <div className="stat-strip">
                <div><span>Imported</span><strong>{counts.total}</strong></div>
                <div><span>Peer review</span><strong>{counts.review}</strong></div>
                <div><span>Hard-gate failed</span><strong>{counts.hardRejected}</strong></div>
                <div><span>Financial stream</span><strong>{counts.financial}</strong></div>
                <div className="accent"><span>Approved</span><strong>{counts.approved}</strong></div>
              </div>

              {run.missingColumns.length > 0 && (
                <div className="column-alert">
                  <div>
                    <strong>{run.missingColumns.length} recommended columns were not detected</strong>
                    <p>Missing data is treated as a failed hard gate so the system never silently passes an incomplete company.</p>
                  </div>
                  <button onClick={() => setShowColumns(true)}>Review columns</button>
                </div>
              )}

              {notice && <div className="inline-notice">{notice}</div>}

              <div className="table-tools">
                {view === "review" && (
                  <div className="result-tabs">
                    <button className={resultFilter === "review" ? "selected" : ""} onClick={() => setResultFilter("review")}>Peer review</button>
                    <button className={resultFilter === "rejected" ? "selected" : ""} onClick={() => setResultFilter("rejected")}>Rejected</button>
                    <button className={resultFilter === "all" ? "selected" : ""} onClick={() => setResultFilter("all")}>All rows</button>
                  </div>
                )}
                <div className="search-filter">
                  <label>
                    <span aria-hidden="true">⌕</span>
                    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search company or code" aria-label="Search company or code" />
                  </label>
                  <select value={industry} onChange={(event) => setIndustry(event.target.value)} aria-label="Filter by industry">
                    {industries.map((item) => <option key={item}>{item}</option>)}
                  </select>
                  <button className="export-button" onClick={exportAudit}>Export audit</button>
                </div>
              </div>

              <div className="result-table">
                <div className="result-head">
                  <span>Company</span><span>Stream</span><span>ROE / ROCE</span><span>Growth 3Y</span><span>Outcome</span><span />
                </div>
                {visibleResults.map((result) => (
                  <article className="result-row" key={result.id}>
                    <button className="result-company" onClick={() => setSelected(result)}>
                      <span>{(result.nseCode || result.name).slice(0, 2).toUpperCase()}</span>
                      <div><strong>{result.name}</strong><small>{result.nseCode || "No NSE code"} · {result.industry}</small></div>
                    </button>
                    <span className="stream">{result.isFinancial ? "Financial" : "Non-financial"}</span>
                    <span className="metric-pair"><b>{formatMetric(result.metrics.roe)}</b><small>{formatMetric(result.metrics.roce)}</small></span>
                    <span className="metric-pair"><b>{formatMetric(result.metrics.profit3)}</b><small>{formatMetric(result.metrics.sales3)}</small></span>
                    <span className={`outcome ${result.gateStatus} ${result.decision}`}>
                      <i /> {resultLabel(result)}
                    </span>
                    <button className="inspect-button" onClick={() => setSelected(result)} aria-label={`Inspect ${result.name}`}>→</button>
                  </article>
                ))}
                {!visibleResults.length && (
                  <div className="empty-results">
                    <strong>{view === "watchlist" ? "No companies approved yet" : "No companies match this view"}</strong>
                    <p>{view === "watchlist" ? "Approve companies from the peer-review queue after completing your manual checks." : "Try another industry or search term."}</p>
                  </div>
                )}
              </div>
              <p className="research-note">This is a research workflow, not investment advice. Screener data can contain errors; verify company filings before acting.</p>
            </>
          )}
        </section>
      )}

      {view === "rules" && (
        <section className="rulebook">
          <div className="rulebook-intro">
            <p className="eyebrow">THE TRANSCRIPT RULEBOOK</p>
            <h1>No mystery score.<br /><em>Just visible gates.</em></h1>
            <p>
              The model is deliberately two-stage: automatic exclusion first,
              human peer comparison second. Every threshold remains visible.
            </p>
          </div>

          <div className="rule-grid">
            <article className="rule-card primary-rule">
              <span>STREAM 01</span>
              <h2>Non-financial companies</h2>
              <code>
                Pledged percentage = 0{"\n"}
                AND Return on equity &gt; 8{"\n"}
                AND Average ROE 3Years &gt; 8{"\n"}
                AND Average ROE 5Years &gt; 8{"\n"}
                AND Return on capital employed &gt; 8{"\n"}
                AND Average ROCE 3Years &gt; 8{"\n"}
                AND Average ROCE 5Years &gt; 8{"\n"}
                AND Debt to equity &lt;= 0.5{"\n"}
                AND Net Profit &gt; 100{"\n"}
                AND Price to earning / Industry PE &lt;= 2
              </code>
              <p>Then require positive 3Y/5Y profit growth, positive 3Y/5Y sales growth, positive OPM, and both exchange codes.</p>
            </article>

            <article className="rule-card">
              <span>STREAM 02</span>
              <h2>Banks, NBFCs & financials</h2>
              <ul>
                <li>ROCE at least 8%</li>
                <li>Current, 3Y and 5Y average ROE at least 12%</li>
                <li>Positive 3Y/5Y profit and sales growth</li>
                <li>Both NSE and BSE codes required</li>
                <li>Debt-to-equity is intentionally ignored</li>
                <li>Institutional ownership is manually reviewed</li>
              </ul>
              <p>Financial subtypes must be compared separately. A bank is not a valid peer for a housing financier or AMC.</p>
            </article>

            <article className="rule-card">
              <span>STAGE 03</span>
              <h2>Peer review</h2>
              <ul>
                <li>Compare PEG, current ratio and quick ratio within industry</li>
                <li>Inspect latest quarter and trailing-12-month direction</li>
                <li>Use 1Y chart behaviour for short-term suitability</li>
                <li>Use 3Y/5Y behaviour for longer-term suitability</li>
                <li>Document why a survivor is approved or declined</li>
              </ul>
              <p>Passing hard gates makes a company reviewable—not investable.</p>
            </article>
          </div>
        </section>
      )}

      {selected && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => setSelected(null)}>
          <aside className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="company-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="drawer-top">
              <div>
                <p className="eyebrow">{selected.isFinancial ? "FINANCIAL STREAM" : "NON-FINANCIAL STREAM"}</p>
                <h2 id="company-title">{selected.name}</h2>
                <span>{selected.nseCode || "No NSE"} · {selected.bseCode || "No BSE"} · {selected.industry}</span>
              </div>
              <button onClick={() => setSelected(null)} aria-label="Close company review">×</button>
            </div>

            <div className={`decision-banner ${selected.gateStatus} ${selected.decision}`}>
              <i />
              <div><strong>{resultLabel(selected)}</strong><span>{selected.failures.length ? `${selected.failures.length} hard gates failed` : "Automatic gates passed; peer review remains"}</span></div>
            </div>

            <section className="check-section">
              <div className="drawer-section-title"><h3>Rule audit</h3><span>{selected.checks.filter((check) => check.pass).length}/{selected.checks.length} passed</span></div>
              <div className="check-list">
                {selected.checks.map((check) => (
                  <div className={check.pass ? "pass" : "fail"} key={check.id}>
                    <i>{check.pass ? "✓" : "×"}</i>
                    <span><strong>{check.label}</strong><small>{check.rule}</small></span>
                    <b>{typeof check.value === "number" ? check.value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : check.value ?? "Missing"}</b>
                  </div>
                ))}
              </div>
            </section>

            <section className="check-section">
              <div className="drawer-section-title"><h3>Manual review</h3><span>Required</span></div>
              <div className="warning-list">
                {selected.warnings.map((warning) => <p key={warning}>{warning}</p>)}
              </div>
              <div className="quick-metrics">
                <div><span>PEG</span><strong>{formatMetric(selected.metrics.peg, "")}</strong></div>
                <div><span>Current</span><strong>{formatMetric(selected.metrics.currentRatio, "")}</strong></div>
                <div><span>Quick</span><strong>{formatMetric(selected.metrics.quickRatio, "")}</strong></div>
                <div><span>1Y return</span><strong>{formatMetric(selected.metrics.return1)}</strong></div>
                <div><span>3Y return</span><strong>{formatMetric(selected.metrics.return3)}</strong></div>
                <div><span>5Y return</span><strong>{formatMetric(selected.metrics.return5)}</strong></div>
              </div>
            </section>

            {selected.gateStatus === "review" && (
              <ReviewDecision
                result={selected}
                onSave={(decision, notes) => void updateDecision(selected.id, decision, notes)}
              />
            )}
          </aside>
        </div>
      )}

      {showColumns && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowColumns(false)}>
          <section className="column-modal" role="dialog" aria-modal="true" aria-labelledby="columns-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div><p className="eyebrow">SCREENER → EDIT COLUMNS</p><h2 id="columns-title">Include these columns</h2></div>
              <button onClick={() => setShowColumns(false)} aria-label="Close columns list">×</button>
            </div>
            <p>Use the latest-results checkbox in Screener before exporting. Signalist recognizes common abbreviated column names too.</p>
            <div className="column-list">
              {recommendedColumns.map((column, index) => <span key={column}><b>{String(index + 1).padStart(2, "0")}</b>{column}</span>)}
            </div>
            <button className="primary-button" onClick={() => setShowColumns(false)}>Got it</button>
          </section>
        </div>
      )}
    </main>
  );
}

function ReviewDecision({
  result,
  onSave,
}: {
  result: ScreeningResult;
  onSave: (decision: Decision, notes: string) => void;
}) {
  const [notes, setNotes] = useState(result.notes);

  useEffect(() => setNotes(result.notes), [result.id, result.notes]);

  return (
    <section className="decision-section">
      <label htmlFor="review-notes">Peer-review notes</label>
      <textarea
        id="review-notes"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="Compare direct peers, latest quarter, ownership and chart behaviour. Record why you trust or reject this company."
      />
      <div>
        <button className="decline-button" onClick={() => onSave("rejected", notes)}>Decline</button>
        <button className="approve-button" onClick={() => onSave("approved", notes)}>Approve for watchlist</button>
      </div>
    </section>
  );
}
