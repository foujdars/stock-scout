"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  evaluateScreenerCsv,
  hasCompleteCompanyData,
  recommendedColumns,
  sampleCsv,
  screenerCompanyUrl,
  type Decision,
  type ScreeningResult,
  type ScreeningRunPayload,
} from "../lib/screener";
import {
  loadLatestLocalRun,
  requestPersistentLocalStorage,
  saveLocalRun,
  updateLocalDecision,
} from "../lib/local-screening-store";
import { PeerComparison } from "./peer-comparison";
import { RankingLab } from "./ranking-lab";
import { CompanyRater } from "./company-rater";

type View = "import" | "review" | "compare" | "rankings" | "rate" | "watchlist" | "rules";
type ResultFilter = "review" | "rejected" | "all";
type CompanyTypeFilter = "all" | "non-financial" | "financial";
type StorageMode = "loading" | "local" | "cloud";

const PAGE_SIZE = 100;
const LOCAL_FILE_LIMIT = 100 * 1024 * 1024;
const CLOUD_FILE_LIMIT = 10 * 1024 * 1024;

function evaluateFileInWorker(
  file: File,
  onStatus: (label: string) => void,
) {
  return new Promise<ScreeningRunPayload>((resolve, reject) => {
    const worker = new Worker(new URL("./screener.worker.ts", import.meta.url), {
      type: "module",
    });

    worker.onmessage = (
      event: MessageEvent<
        | { type: "status"; label: string }
        | { type: "complete"; run: ScreeningRunPayload }
        | { type: "error"; message: string }
      >,
    ) => {
      if (event.data.type === "status") {
        onStatus(event.data.label);
      } else if (event.data.type === "complete") {
        worker.terminate();
        resolve(event.data.run);
      } else {
        worker.terminate();
        reject(new Error(event.data.message));
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "The background screening worker failed"));
    };
    worker.postMessage({ file });
  });
}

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
  if (result.gateStatus === "review") return "Awaiting your review";
  return "Failed automatic checks";
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>("import");
  const [run, setRun] = useState<ScreeningRunPayload | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("review");
  const [companyTypeFilter, setCompanyTypeFilter] = useState<CompanyTypeFilter>("all");
  const [query, setQuery] = useState("");
  const [industry, setIndustry] = useState("All industries");
  const [isDragging, setIsDragging] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [notice, setNotice] = useState("");
  const [storageMode, setStorageMode] = useState<StorageMode>("loading");
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState("");
  const [page, setPage] = useState(1);
  const [hideIncomplete, setHideIncomplete] = useState(false);
  const [hideFinancial, setHideFinancial] = useState(true);

  useEffect(() => {
    const requestedView = new URLSearchParams(window.location.search).get("view");
    const validRequestedView = requestedView === "rankings" ? "rankings" : null;
    const isLocal =
      process.env.NEXT_PUBLIC_STORAGE_MODE === "local" ||
      ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
    queueMicrotask(() => setStorageMode(isLocal ? "local" : "cloud"));
    if (validRequestedView) queueMicrotask(() => setView(validRequestedView));

    if (isLocal) {
      void requestPersistentLocalStorage().catch(() => {
        // Storage persistence is best effort; IndexedDB remains available.
      });
      loadLatestLocalRun()
        .then((savedRun) => {
          if (savedRun) {
            setRun(savedRun);
            setView(validRequestedView ?? "review");
            setSaveState("saved");
          }
        })
        .catch(() => {
          setNotice("Local storage is unavailable in this browser. Use a normal, non-private window.");
        });
      return;
    }

    fetch("/api/runs")
      .then((response) => {
        if (!response.ok) throw new Error("No saved screening run");
        return response.json();
      })
      .then((data: { run: ScreeningRunPayload | null }) => {
        if (data.run) {
          setRun(data.run);
          setView(validRequestedView ?? "review");
          setSaveState("saved");
        }
      })
      .catch(() => {
        // A first visit has no database rows yet. The import desk remains usable.
      });
  }, []);

  const sectorResults = useMemo(
    () => (run?.results ?? []).filter((result) => !hideFinancial || !result.isFinancial),
    [run, hideFinancial],
  );

  const financialCount = useMemo(
    () => (run?.results ?? []).filter((result) => result.isFinancial).length,
    [run],
  );

  const incompleteCount = useMemo(
    () => sectorResults.filter((result) => !hasCompleteCompanyData(result)).length,
    [sectorResults],
  );

  const displayedRun = useMemo(() => {
    if (!run) return run;
    return {
      ...run,
      results: hideIncomplete
        ? sectorResults.filter(hasCompleteCompanyData)
        : sectorResults,
    };
  }, [run, hideIncomplete, sectorResults]);

  const selected = useMemo(
    () => displayedRun?.results.find((result) => result.id === selectedId) ?? null,
    [displayedRun, selectedId],
  );
  const selectedScreenerUrl = selected ? screenerCompanyUrl(selected) : null;

  const counts = useMemo(() => {
    const results = displayedRun?.results ?? [];
    return {
      total: results.length,
      review: results.filter((result) => result.gateStatus === "review" && result.decision === "pending").length,
      hardRejected: results.filter((result) => result.gateStatus === "rejected").length,
      approved: results.filter((result) => result.decision === "approved").length,
      financial: results.filter((result) => result.isFinancial).length,
      nonFinancial: results.filter((result) => !result.isFinancial).length,
      financialReview: results.filter((result) => result.isFinancial && result.gateStatus === "review" && result.decision === "pending").length,
      nonFinancialReview: results.filter((result) => !result.isFinancial && result.gateStatus === "review" && result.decision === "pending").length,
    };
  }, [displayedRun]);

  const industries = useMemo(
    () => [
      "All industries",
      ...Array.from(new Set((displayedRun?.results ?? []).map((result) => result.industry))).sort(),
    ],
    [displayedRun],
  );

  const visibleResults = useMemo(() => {
    const base = displayedRun?.results ?? [];
    return base
      .filter((result) => {
        if (view === "watchlist") return result.decision === "approved";
        if (resultFilter === "review") return result.gateStatus === "review" && result.decision !== "rejected";
        if (resultFilter === "rejected") return result.gateStatus === "rejected" || result.decision === "rejected";
        return true;
      })
      .filter((result) => {
        if (view !== "review" || companyTypeFilter === "all") return true;
        return companyTypeFilter === "financial" ? result.isFinancial : !result.isFinancial;
      })
      .filter((result) => industry === "All industries" || result.industry === industry)
      .filter((result) =>
        `${result.name} ${result.nseCode} ${result.bseCode} ${result.industry}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .sort((left, right) => left.industry.localeCompare(right.industry) || left.name.localeCompare(right.name));
  }, [displayedRun, view, resultFilter, companyTypeFilter, industry, query]);

  const pageCount = Math.max(1, Math.ceil(visibleResults.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const pagedResults = useMemo(
    () =>
      visibleResults.slice(
        (activePage - 1) * PAGE_SIZE,
        activePage * PAGE_SIZE,
      ),
    [visibleResults, activePage],
  );

  async function processFile(file: File) {
    if (storageMode === "loading") {
      setNotice("Signalist is still preparing local storage. Please try again in a moment.");
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setNotice("Please choose the CSV downloaded from Screener.");
      return;
    }
    const fileLimit = storageMode === "local" ? LOCAL_FILE_LIMIT : CLOUD_FILE_LIMIT;
    if (file.size > fileLimit) {
      setNotice(
        storageMode === "local"
          ? "Local mode accepts CSV files up to 100 MB."
          : "The hosted site accepts CSV files up to 10 MB. Use the local version for larger exports.",
      );
      return;
    }

    setNotice("");
    setIsProcessing(true);
    setProcessingLabel("Starting local screening…");
    try {
      let evaluated: ScreeningRunPayload;
      try {
        evaluated = await evaluateFileInWorker(file, setProcessingLabel);
      } catch {
        setProcessingLabel("Applying screening rules…");
        evaluated = evaluateScreenerCsv(await file.text(), file.name);
      }

      if (!evaluated.results.length) {
        setNotice("The file has headers but no company rows.");
        return;
      }

      setRun(evaluated);
      setView("review");
      setResultFilter("review");
      setCompanyTypeFilter("all");
      setPage(1);
      setSaveState("saving");
      setProcessingLabel(
        storageMode === "local"
          ? `Saving ${evaluated.results.length.toLocaleString("en-IN")} rows on this laptop…`
          : "Saving the run privately…",
      );

      if (storageMode === "local") {
        const saved = await saveLocalRun(evaluated, file);
        setRun(saved);
      } else {
        const form = new FormData();
        form.append("file", file);
        form.append("payload", JSON.stringify(evaluated));
        const response = await fetch("/api/runs", { method: "POST", body: form });
        if (!response.ok) throw new Error("Could not save this run");
        const data = (await response.json()) as { runId: string };
        setRun((current) => (current ? { ...current, id: data.runId } : current));
      }
      setSaveState("saved");
    } catch {
      setSaveState("error");
      setNotice(
        storageMode === "local"
          ? "The analysis is ready, but the browser could not save the complete run locally. Check available disk space and use a normal browser window."
          : "The analysis is ready, but this run could not be saved online. You can still review and export it now.",
      );
    } finally {
      setIsProcessing(false);
      setProcessingLabel("");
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
      if (storageMode === "local") {
        await updateLocalDecision(run.id, stockId, decision, notes);
      } else {
        const response = await fetch("/api/results", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runId: run.id, stockId, decision, notes }),
        });
        if (!response.ok) throw new Error("Could not save the decision");
      }
    } catch {
      setNotice(
        storageMode === "local"
          ? "The decision is visible now but could not be saved on this laptop."
          : "The decision is visible now but could not be saved online.",
      );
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

  function openView(nextView: View) {
    setView(nextView);
    setPage(1);
  }

  return (
    <main>
      <header className="app-header">
        <button className="brand" onClick={() => openView("import")} aria-label="Signalist import desk">
          <span className="brand-mark"><i /><i /><i /></span>
          <span>SIGNALIST</span>
          <small>INDIA</small>
        </button>
        <nav aria-label="Primary navigation">
          <button className={view === "import" ? "active" : ""} onClick={() => openView("import")} title="Import a Screener CSV export">Import</button>
          <button className={view === "review" ? "active" : ""} onClick={() => openView("review")} title="Companies that passed every check, waiting for your verdict">
            Review {counts.review > 0 && <span>{counts.review}</span>}
          </button>
          <button className={view === "compare" ? "active" : ""} onClick={() => openView("compare")} title="Compare survivors side by side within each industry">Compare</button>
          <button className={view === "rankings" ? "active" : ""} onClick={() => openView("rankings")} title="Score-based shortlists for 1M / 3M / 6M / 12M horizons">Top stocks</button>
          <button className={view === "rate" ? "active" : ""} onClick={() => openView("rate")} title="Rate a single company from pasted data">Rate company</button>
          <button className={view === "watchlist" ? "active" : ""} onClick={() => openView("watchlist")} title="Companies you explicitly approved">
            Approved {counts.approved > 0 && <span>{counts.approved}</span>}
          </button>
          <button className={view === "rules" ? "active" : ""} onClick={() => openView("rules")} title="Every automatic check, written out in plain language">Rulebook</button>
        </nav>
        <div className="header-meta">
          <i />
          {storageMode === "local"
            ? run
              ? `Local · ${run.results.length.toLocaleString("en-IN")} rows`
              : "Local laptop mode"
            : run
              ? `${run.results.length.toLocaleString("en-IN")} rows loaded`
              : "Ready for Screener CSV"}
        </div>
      </header>

      {view === "import" && (
        <section className="import-page">
          <div className="import-intro">
            <p className="eyebrow">INDIAN EQUITY RESEARCH, AUDITABLE STEP BY STEP</p>
            <h1>From raw CSV<br />to a <em>defensible list.</em></h1>
            <p>
              Paste your Screener Premium export into Signalist. Every company is run
              through visible automatic checks first, then sent for your own
              same-industry comparison — so every decision on your list carries a reason.
            </p>
            <div className="pipeline" aria-label="How Signalist works in four steps">
              <div><b>1</b><span>Import</span><small>Paste a Screener CSV export</small></div>
              <i />
              <div><b>2</b><span>Auto-filter</span><small>Visible checks remove weak companies</small></div>
              <i />
              <div><b>3</b><span>Compare peers</span><small>You judge survivors against industry peers</small></div>
              <i />
              <div><b>4</b><span>Track</span><small>Approved companies join your watchlist</small></div>
            </div>
            <div className="pipeline-note">
              <i aria-hidden="true">!</i>
              <span>Nothing is a recommendation. Signalist filters and documents; the approve-or-decline decision is always yours.</span>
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
            <p>
              {storageMode === "local"
                ? "Large files are processed in the background and stored only in this browser on your laptop."
                : "Your original file and evaluated run are stored privately for future review."}
            </p>
            <div className="upload-steps" aria-label="Three quick steps before results">
              <span><b>1</b> Export all columns from Screener.in — a 30-second setup you only do once</span>
              <span><b>2</b> Drop the downloaded file below; a full-market export takes under a minute</span>
              <span><b>3</b> Companies that pass every check arrive in Review, waiting for your verdict</span>
            </div>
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
            <button
              className="primary-button"
              disabled={isProcessing || storageMode === "loading"}
              onClick={() => inputRef.current?.click()}
            >
              {isProcessing
                ? processingLabel
                : storageMode === "loading"
                  ? "Preparing local mode…"
                  : "Choose CSV file"}
            </button>
            <div className="upload-links">
              <button className="sample-button" disabled={isProcessing} onClick={loadSample}>
                Run a 5-company sample first — no file needed
              </button>
              <span>·</span>
              <button onClick={() => setShowColumns(true)}>See required columns</button>
            </div>
            {storageMode === "local" && (
              <p className="local-mode-note">
                LOCAL MODE · Up to 100 MB · Data never leaves this browser
              </p>
            )}
            {notice && <p className="notice">{notice}</p>}
          </div>

          {run && (
            <div className="last-run">
              <div>
                <span>LAST RUN</span>
                <strong>{run.fileName}</strong>
                <small>{new Date(run.importedAt).toLocaleString("en-IN")}</small>
              </div>
              <div><strong>{run.results.length}</strong><small>Imported</small></div>
              <div><strong>{counts.review}</strong><small>Awaiting your review</small></div>
              <div><strong>{counts.approved}</strong><small>Approved</small></div>
              <button onClick={() => openView("review")}>Continue reviewing →</button>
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
                  ? "Every company below passed every automatic check. What remains is human judgment: compare it against industry peers, look at its latest quarter and chart, then approve or decline."
                  : "Only companies you explicitly approved appear here. Re-run the screen after every result season."}
              </p>
            </div>
            <div className="run-meta">
              <span>{run?.fileName ?? "No CSV imported"}</span>
              <small>
                {saveState === "saving"
                  ? "Saving…"
                  : saveState === "error"
                    ? storageMode === "local"
                      ? "Not saved locally"
                      : "Not saved online"
                    : run
                      ? `${storageMode === "local" ? "Saved on laptop" : "Saved privately"} · ${new Date(run.importedAt).toLocaleDateString("en-IN")}`
                      : ""}
              </small>
            </div>
          </div>

          {!run ? (
            <div className="no-run">
              <h2>No screening run yet</h2>
              <p>Import a Screener CSV before opening the review desk.</p>
              <button className="primary-button" onClick={() => openView("import")}>Go to import</button>
            </div>
          ) : (
            <>
              <div className="filter-bar">
                <strong className="filter-bar-title">Refine this list</strong>
                <label className="filter-toggle">
                  <input
                    type="checkbox"
                    checked={hideFinancial}
                    disabled={financialCount === 0}
                    onChange={(event) => {
                      setHideFinancial(event.target.checked);
                      setCompanyTypeFilter("all");
                      setSelectedId(null);
                      setIndustry("All industries");
                      setPage(1);
                    }}
                    aria-label="Hide banks and NBFCs from this view"
                  />
                  <span aria-hidden="true"><i /></span>
                  <span>{hideFinancial ? `${financialCount.toLocaleString("en-IN")} banks and NBFCs are hidden (their data is preserved)` : `Include ${financialCount.toLocaleString("en-IN")} banks and NBFCs, which use their own checks`}</span>
                </label>
                <label className="filter-toggle">
                  <input
                    type="checkbox"
                    checked={hideIncomplete}
                    disabled={incompleteCount === 0}
                    onChange={(event) => {
                      setHideIncomplete(event.target.checked);
                      setSelectedId(null);
                      setIndustry("All industries");
                      setPage(1);
                    }}
                    aria-label="Hide companies missing required data"
                  />
                  <span aria-hidden="true"><i /></span>
                  <span>{hideIncomplete ? `${incompleteCount.toLocaleString("en-IN")} companies with blank values are hidden — returns are ignored anyway` : `${incompleteCount.toLocaleString("en-IN")} companies have at least one blank value; blank 1Y/3Y/5Y returns are ignored`}</span>
                </label>
              </div>

              <div className="stat-strip">
                <div><span>{hideIncomplete || hideFinancial ? "Visible" : "Imported"}</span><strong>{counts.total}</strong><small>companies</small></div>
                <div><span>Need your review</span><strong>{counts.review}</strong><small>passed checks, awaiting your verdict</small></div>
                <div><span>Failed checks</span><strong>{counts.hardRejected}</strong><small>removed by automatic rules</small></div>
                <div><span>Banks &amp; NBFCs</span><strong>{counts.financial}</strong><small>use their own rules</small></div>
                <div className="accent"><span>Approved</span><strong>{counts.approved}</strong><small>on your watchlist</small></div>
              </div>

              {view === "review" && (
                <div className={`company-type-overview ${hideFinancial ? "without-financial" : ""}`} aria-label="Filter companies by type">
                  <button className={companyTypeFilter === "all" ? "active" : ""} onClick={() => { setCompanyTypeFilter("all"); setPage(1); }}>
                    <span>ALL COMPANIES</span><strong>{counts.total}</strong><small>{counts.review} of them passed every check and are waiting for your review</small><b>View all →</b>
                  </button>
                  <button className={companyTypeFilter === "non-financial" ? "active" : ""} onClick={() => { setCompanyTypeFilter("non-financial"); setPage(1); }}>
                    <span>FACTORIES, TECH &amp; SERVICES</span><strong>{counts.nonFinancial}</strong><small>{counts.nonFinancialReview} passed every check and await your review</small><b>Open non-financial →</b>
                  </button>
                  {!hideFinancial && (
                  <button className={companyTypeFilter === "financial" ? "active" : ""} onClick={() => { setCompanyTypeFilter("financial"); setPage(1); }}>
                    <span>BANKS &amp; NBFCs</span><strong>{counts.financial}</strong><small>{counts.financialReview} banks, NBFCs and financiers awaiting your review</small><b>Open financial →</b>
                  </button>
                  )}
                </div>
              )}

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
                    <button className={resultFilter === "review" ? "selected" : ""} onClick={() => { setResultFilter("review"); setPage(1); }}>Need your review</button>
                    <button className={resultFilter === "rejected" ? "selected" : ""} onClick={() => { setResultFilter("rejected"); setPage(1); }}>Removed by rules</button>
                    <button className={resultFilter === "all" ? "selected" : ""} onClick={() => { setResultFilter("all"); setPage(1); }}>All rows</button>
                  </div>
                )}
                <div className="search-filter">
                  <label>
                    <span aria-hidden="true">⌕</span>
                    <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search company or code" aria-label="Search company or code" />
                  </label>
                  <select value={industry} onChange={(event) => { setIndustry(event.target.value); setPage(1); }} aria-label="Filter by industry">
                    {industries.map((item) => <option key={item}>{item}</option>)}
                  </select>
                  <button className="export-button" onClick={exportAudit}>Export audit</button>
                </div>
              </div>

              <div className="result-table">
                <div className="result-head">
                  <span>Company</span><span>Group</span><span>ROE / ROCE</span><span>Profit &amp; sales growth 3Y</span><span>Outcome</span><span />
                </div>
                {pagedResults.map((result) => (
                  <article className={`result-row ${!hideIncomplete && !hasCompleteCompanyData(result) ? "incomplete-data" : ""}`} key={result.id}>
                    <div className="result-company">
                      <span>{(result.nseCode || result.name).slice(0, 2).toUpperCase()}</span>
                      <div>
                        {screenerCompanyUrl(result) ? (
                          <a className="company-name-link" href={screenerCompanyUrl(result) ?? undefined} target="_blank" rel="noreferrer" title={`Open ${result.name} on Screener`}>
                            <strong>{result.name}</strong>
                          </a>
                        ) : <strong>{result.name}</strong>}
                        <small>{result.nseCode || "No NSE code"} · {result.industry}</small>
                      </div>
                    </div>
                    <span className="stream">{result.isFinancial ? "Financial" : "Non-financial"}</span>
                    <span className="metric-pair"><b title="Return on equity">{formatMetric(result.metrics.roe)}</b><small title="Return on capital employed">{formatMetric(result.metrics.roce)}</small></span>
                    <span className="metric-pair"><b title="Profit growth 3 years">{formatMetric(result.metrics.profit3)}</b><small title="Sales growth 3 years">{formatMetric(result.metrics.sales3)}</small></span>
                    <span className={`outcome ${result.gateStatus} ${result.decision}`}>
                      <i /> {resultLabel(result)}
                    </span>
                    <button className="inspect-button" onClick={() => setSelectedId(result.id)} aria-label={`Inspect ${result.name}`} title={`Open the rule-by-rule review of ${result.name}`}>Inspect</button>
                  </article>
                ))}
                {!visibleResults.length && (
                  <div className="empty-results">
                    <strong>{view === "watchlist" ? "No companies approved yet" : "No companies match this view"}</strong>
                    <p>{view === "watchlist" ? "Companies you approve in Review appear here. Open a company, compare its peers, and record why you trust it." : "Try another industry, search term, or tab above."}</p>
                  </div>
                )}
              </div>
              {visibleResults.length > 0 && (
                <div className="pagination">
                  <span>
                    Showing {((activePage - 1) * PAGE_SIZE + 1).toLocaleString("en-IN")}–
                    {Math.min(activePage * PAGE_SIZE, visibleResults.length).toLocaleString("en-IN")} of{" "}
                    {visibleResults.length.toLocaleString("en-IN")}
                  </span>
                  <div>
                    <button
                      disabled={activePage === 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                    >
                      Previous
                    </button>
                    <b>{activePage} / {pageCount}</b>
                    <button
                      disabled={activePage === pageCount}
                      onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
              <p className="research-note">This is a research workflow, not investment advice. Screener data can contain errors; verify company filings before acting.</p>
            </>
          )}
        </section>
      )}

      {view === "compare" && (
        <PeerComparison
          run={displayedRun}
          onInspect={(stockId) => setSelectedId(stockId)}
        />
      )}

      {view === "rankings" && (
        <RankingLab
          run={displayedRun}
          onInspect={(stockId) => setSelectedId(stockId)}
        />
      )}

      {view === "rate" && <CompanyRater />}

      {view === "rules" && (
        <section className="rulebook">
          <div className="rulebook-intro">
            <p className="eyebrow">THE TRANSCRIPT RULEBOOK</p>
            <h1>No mystery score.<br /><em>Just visible gates.</em></h1>
            <p>
              Signalist works in two stages. First, a fixed checklist removes companies
              that fail clear numerical rules — you can see every rule below. Second,
              the companies that survive are compared against their industry peers by
              a human: you. Nothing passes automatically into your watchlist.
            </p>
          </div>

          <div className="rule-grid">
            <article className="rule-card primary-rule">
              <span>STAGE 02 · REGULAR COMPANIES</span>
              <h2>Factories, tech &amp; services</h2>
              <code>
                Pledged percentage = 0{"\n"}
                AND Return on equity &gt; 8{"\n"}
                AND Average return on equity 3Years &gt; 8{"\n"}
                AND Average return on equity 5Years &gt; 8{"\n"}
                AND Return on capital employed &gt; 8{"\n"}
                AND Average return on capital employed 3Years &gt; 8{"\n"}
                AND Average return on capital employed 5Years &gt; 8{"\n"}
                AND Debt to equity &lt;= 0.5{"\n"}
                AND Net profit &gt; 100{"\n"}
                AND Price to Earning &lt;= 2 * Industry PE{"\n"}
                AND Profit growth 3Years &gt; 0{"\n"}
                AND Profit growth 5Years &gt; 0{"\n"}
                AND Sales growth 3Years &gt; 0{"\n"}
                AND Sales growth 5Years &gt; 0{"\n"}
                AND OPM &gt; 0
              </code>
              <p>CSV checks after export: classify non-financial companies from Industry, then require both NSE and BSE codes.</p>
            </article>

            <article className="rule-card">
              <span>STAGE 02 · FINANCIAL COMPANIES</span>
              <h2>Banks, NBFCs &amp; financiers</h2>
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
              <span>STAGE 03 · HUMAN STAGE</span>
              <h2>Your review</h2>
              <ul>
                <li>Compare PEG, current ratio and quick ratio within industry</li>
                <li>Inspect latest quarter and trailing-12-month direction</li>
                <li>Use 1Y chart behaviour for short-term suitability</li>
                <li>Use 3Y/5Y behaviour for longer-term suitability</li>
                <li>Document why a survivor is approved or declined</li>
              </ul>
              <p>Passing automatic checks makes a company reviewable — never automatically investable. Your judgment is the final gate, and every decision you record stays in the audit export.</p>
            </article>
          </div>
        </section>
      )}

      {selected && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => setSelectedId(null)}>
          <aside className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="company-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="drawer-top">
              <div>
                <p className="eyebrow">{selected.isFinancial ? "BANK / NBFC — OWN RULE SET" : "REGULAR COMPANY"}</p>
                <h2 id="company-title">
                  {selectedScreenerUrl ? (
                    <a className="company-name-link" href={selectedScreenerUrl} target="_blank" rel="noreferrer">
                      {selected.name}
                    </a>
                  ) : selected.name}
                </h2>
                <span>{selected.nseCode || "No NSE"} · {selected.bseCode || "No BSE"} · {selected.industry}</span>
              </div>
              <button onClick={() => setSelectedId(null)} aria-label="Close company review">×</button>
            </div>

            <div className={`decision-banner ${selected.gateStatus} ${selected.decision}`}>
              <i />
              <div><strong>{resultLabel(selected)}</strong><span>{selected.failures.length ? `Failed ${selected.failures.length === 1 ? "one automatic check" : `${selected.failures.length} automatic checks`} — see the audit below` : "Every automatic check passed; only your judgment remains"}</span></div>
            </div>

            {selected.gateStatus === "review" && selected.decision === "pending" && (
              <div className="reviewer-task">
                <strong>Your job as reviewer</strong>
                <ol>
                  <li>Compare this company with its industry peers — use the <b>Compare</b> tab</li>
                  <li>Check its latest quarter and 1Y/3Y/5Y chart behaviour</li>
                  <li>Note anything that worries you in the box below</li>
                  <li>Approve to add it to your watchlist, or decline</li>
                </ol>
              </div>
            )}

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
                key={selected.id}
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

  return (
    <section className="decision-section">
      <label htmlFor="review-notes">
        {result.decision === "pending" ? "Record your reasoning, then decide" : "Notes (editable)"}
      </label>
      <textarea
        id="review-notes"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="How does it compare to direct peers? Any quarter or chart behaviour that worries you? Write the reason you would trust — or reject — this company."
      />
      <div>
        <button className="decline-button" onClick={() => onSave("rejected", notes)}>Decline</button>
        <button className="approve-button" onClick={() => onSave("approved", notes)}>Approve for watchlist</button>
      </div>
      {result.decision !== "pending" && (
        <button className="reset-decision-button" onClick={() => onSave("pending", notes)}>
          Undo my decision — send back to review
        </button>
      )}
    </section>
  );
}
