"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { hasCompleteCompanyData, screenerCompanyUrl, type ScreeningResult, type ScreeningRunPayload } from "../lib/screener";

type ChartRange = "1y" | "3y" | "5y";
type PeerTypeFilter = "all" | "non-financial" | "financial";

type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const UPSTOX_TOKEN_STORAGE_KEY = "signalist-upstox-access-token";
const UPSTOX_TV_URL = "https://tv.upstox.com/trading-terminal";

const comparisonFields = [
  { key: "quarterSales", label: "Sales latest quarter" },
  { key: "quarterProfit", label: "Net profit latest quarter" },
  { key: "quarterSalesGrowth", label: "YOY Quarterly sales growth" },
  { key: "quarterProfitGrowth", label: "YOY Quarterly profit growth" },
  { key: "ttmSales", label: "Sales (TTM)" },
  { key: "ttmProfit", label: "Net Profit (TTM)" },
  { key: "priorYearSales", label: "Sales last year" },
  { key: "priorYearProfit", label: "Net Profit last year" },
] as const;

function number(value: number | null, suffix = "") {
  return value == null
    ? "Not in CSV"
    : `${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${suffix}`;
}

function crore(value: number | null) {
  return value == null ? "Not in CSV" : `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`;
}

function growth(current: number | null, previous: number | null) {
  if (current == null || previous == null || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function tone(value: number | null) {
  if (value == null) return "missing";
  return value >= 0 ? "positive" : "negative";
}

function median(values: Array<number | null>) {
  const available = values.filter((value): value is number => value != null).sort((a, b) => a - b);
  if (!available.length) return null;
  const midpoint = Math.floor(available.length / 2);
  return available.length % 2
    ? available[midpoint]
    : (available[midpoint - 1] + available[midpoint]) / 2;
}

function instrumentKey(result: ScreeningResult) {
  if (!result.isin) return "";
  return `${result.nseCode ? "NSE_EQ" : "BSE_EQ"}|${result.isin}`;
}

function upstoxTvChartUrl(result: ScreeningResult) {
  const key = instrumentKey(result);
  return key
    ? `${UPSTOX_TV_URL}/charts/${encodeURIComponent(key)}?isFromPW3=true`
    : UPSTOX_TV_URL;
}

function industryAnchor(industry: string) {
  return `industry-${industry.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`;
}

function PriceChart({ candles, label }: { candles: Candle[]; label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !candles.length) return;

    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(bounds.width * ratio));
      canvas.height = Math.max(1, Math.floor(bounds.height * ratio));
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      const width = bounds.width;
      const height = bounds.height;
      const padding = { top: 18, right: 18, bottom: 26, left: 54 };
      const plotWidth = width - padding.left - padding.right;
      const plotHeight = height - padding.top - padding.bottom;
      const prices = candles.map((candle) => candle.close);
      const low = Math.min(...prices);
      const high = Math.max(...prices);
      const spread = Math.max(high - low, high * 0.01, 1);
      const min = low - spread * 0.08;
      const max = high + spread * 0.08;
      const x = (index: number) => padding.left + (index / Math.max(1, candles.length - 1)) * plotWidth;
      const y = (price: number) => padding.top + ((max - price) / (max - min)) * plotHeight;

      context.clearRect(0, 0, width, height);
      context.strokeStyle = "rgba(20, 47, 44, .12)";
      context.lineWidth = 1;
      context.fillStyle = "#6f7a76";
      context.font = "10px sans-serif";
      context.textAlign = "right";
      for (let index = 0; index <= 4; index += 1) {
        const lineY = padding.top + (plotHeight / 4) * index;
        const price = max - ((max - min) / 4) * index;
        context.beginPath();
        context.moveTo(padding.left, lineY);
        context.lineTo(width - padding.right, lineY);
        context.stroke();
        context.fillText(price.toLocaleString("en-IN", { maximumFractionDigits: 0 }), padding.left - 8, lineY + 3);
      }

      const fill = context.createLinearGradient(0, padding.top, 0, height - padding.bottom);
      fill.addColorStop(0, "rgba(185, 238, 69, .32)");
      fill.addColorStop(1, "rgba(185, 238, 69, .02)");
      context.beginPath();
      candles.forEach((candle, index) => {
        const pointX = x(index);
        const pointY = y(candle.close);
        if (index === 0) context.moveTo(pointX, pointY);
        else context.lineTo(pointX, pointY);
      });
      context.lineTo(x(candles.length - 1), height - padding.bottom);
      context.lineTo(x(0), height - padding.bottom);
      context.closePath();
      context.fillStyle = fill;
      context.fill();

      context.beginPath();
      candles.forEach((candle, index) => {
        const pointX = x(index);
        const pointY = y(candle.close);
        if (index === 0) context.moveTo(pointX, pointY);
        else context.lineTo(pointX, pointY);
      });
      context.strokeStyle = "#315b40";
      context.lineWidth = 2;
      context.stroke();

      context.fillStyle = "#6f7a76";
      context.font = "10px sans-serif";
      context.textAlign = "left";
      context.fillText(new Date(candles[0].timestamp).toLocaleDateString("en-IN"), padding.left, height - 7);
      context.textAlign = "right";
      context.fillText(new Date(candles[candles.length - 1].timestamp).toLocaleDateString("en-IN"), width - padding.right, height - 7);
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [candles]);

  return <canvas ref={canvasRef} className="upstox-canvas" role="img" aria-label={`${label} closing-price chart`} />;
}

export function PeerComparison({
  run,
  onInspect,
}: {
  run: ScreeningRunPayload | null;
  onInspect: (stockId: string) => void;
}) {
  const tokenRef = useRef<HTMLInputElement>(null);
  const [accessToken, setAccessToken] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(UPSTOX_TOKEN_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [peerTypeFilter, setPeerTypeFilter] = useState<PeerTypeFilter>("all");
  const [industryFilter, setIndustryFilter] = useState("All industries");
  const [search, setSearch] = useState("");
  const [chartResult, setChartResult] = useState<ScreeningResult | null>(null);
  const [chartRange, setChartRange] = useState<ChartRange>("1y");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartState, setChartState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [chartMessage, setChartMessage] = useState("");

  const reviewableResults = useMemo(
    () => (run?.results ?? []).filter((result) => result.gateStatus === "review" && result.decision !== "rejected"),
    [run],
  );

  const categorizedResults = useMemo(
    () =>
      reviewableResults.filter((result) => {
        if (peerTypeFilter === "all") return true;
        return peerTypeFilter === "financial" ? result.isFinancial : !result.isFinancial;
      }),
    [reviewableResults, peerTypeFilter],
  );

  const peerResults = useMemo(
    () =>
      categorizedResults
        .filter((result) => industryFilter === "All industries" || result.industry === industryFilter)
        .filter((result) =>
          `${result.name} ${result.nseCode} ${result.bseCode} ${result.industry}`
            .toLowerCase()
            .includes(search.toLowerCase()),
        ),
    [categorizedResults, industryFilter, search],
  );

  const industries = useMemo(
    () => Array.from(new Set(categorizedResults.map((result) => result.industry))).sort(),
    [categorizedResults],
  );

  const industryOverview = useMemo(() => {
    const counts = new Map<string, number>();
    categorizedResults.forEach((result) => counts.set(result.industry, (counts.get(result.industry) ?? 0) + 1));
    return Array.from(counts.entries())
      .map(([industry, count]) => ({ industry, count }))
      .sort((left, right) => right.count - left.count || left.industry.localeCompare(right.industry));
  }, [categorizedResults]);

  const typeCounts = useMemo(
    () => ({
      all: reviewableResults.length,
      nonFinancial: reviewableResults.filter((result) => !result.isFinancial).length,
      financial: reviewableResults.filter((result) => result.isFinancial).length,
    }),
    [reviewableResults],
  );

  const groups = useMemo(() => {
    const grouped = new Map<string, ScreeningResult[]>();
    peerResults.forEach((result) => {
      const peers = grouped.get(result.industry) ?? [];
      peers.push(result);
      grouped.set(result.industry, peers);
    });
    return Array.from(grouped.entries())
      .map(([industry, results]) => ({
        industry,
        results: results.sort((left, right) => left.name.localeCompare(right.name)),
      }))
      .sort((left, right) => left.industry.localeCompare(right.industry));
  }, [peerResults]);

  const missingComparisonColumns = useMemo(
    () =>
      comparisonFields
        .filter(({ key }) => (run?.results ?? []).every((result) => result.metrics[key] == null))
        .map(({ label }) => label),
    [run],
  );

  async function loadChart(result: ScreeningResult, range: ChartRange = chartRange) {
    setChartResult(result);
    setChartRange(range);
    setCandles([]);

    if (!accessToken.trim()) {
      setChartState("error");
      setChartMessage("Paste your Upstox access token above, then click the symbol again.");
      queueMicrotask(() => tokenRef.current?.focus());
      return;
    }
    const key = instrumentKey(result);
    if (!key) {
      setChartState("error");
      setChartMessage("This company has no ISIN, so an Upstox instrument key cannot be created.");
      return;
    }

    setChartState("loading");
    setChartMessage("Loading daily candles from Upstox…");
    try {
      const response = await fetch(
        `/api/upstox/candles?instrumentKey=${encodeURIComponent(key)}&range=${range}`,
        { headers: { Authorization: `Bearer ${accessToken.trim()}` } },
      );
      const payload = (await response.json()) as { candles?: Candle[]; error?: string };
      if (!response.ok) throw new Error(payload.error || "Upstox could not load this chart.");
      setCandles(payload.candles ?? []);
      setChartState("ready");
      setChartMessage(payload.candles?.length ? "" : "Upstox returned no candles for this period.");
    } catch (error) {
      setChartState("error");
      setChartMessage(error instanceof Error ? error.message : "Upstox could not load this chart.");
    }
  }

  function saveAccessToken(value: string) {
    setAccessToken(value);
    try {
      if (value) window.localStorage.setItem(UPSTOX_TOKEN_STORAGE_KEY, value);
      else window.localStorage.removeItem(UPSTOX_TOKEN_STORAGE_KEY);
    } catch {
      // Keep the token in component memory if persistent browser storage is blocked.
    }
  }

  function closeChart() {
    setChartResult(null);
    setCandles([]);
    setChartState("idle");
    setChartMessage("");
  }

  function jumpToIndustry(selectedIndustry: string) {
    setIndustryFilter("All industries");
    setSearch("");
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.getElementById(industryAnchor(selectedIndustry))?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  function selectPeerType(type: PeerTypeFilter) {
    setPeerTypeFilter(type);
    setIndustryFilter("All industries");
    setSearch("");
  }

  if (!run) {
    return (
      <section className="workspace comparison-page">
        <div className="no-run"><h2>No screening run yet</h2><p>Import a Screener CSV before comparing industry peers.</p></div>
      </section>
    );
  }

  return (
    <section className="workspace comparison-page">
      <div className="workspace-heading compare-heading">
        <div>
          <p className="eyebrow">SAME-INDUSTRY PEER DESK</p>
          <h1>Compare like with like.</h1>
          <p>Every company that passed the automatic checks is grouped with its direct industry peers. The ratios below only make sense inside each industry — that is exactly what a fair comparison looks like.</p>
        </div>
        <div className="compare-count"><strong>{peerResults.length}</strong><span>reviewable companies</span><small>{groups.length} industries</small></div>
      </div>

      <section className="compare-category-step">
        <div><p className="eyebrow">STEP 01 · CHOOSE COMPANY TYPE</p><h2>Start with the correct group.</h2><p>Banks and NBFCs run on a different rule set than factories, tech and services — never judge them by the same numbers, so pick one group first.</p></div>
        <div className="company-type-overview compare-type-overview" aria-label="Choose comparison company type">
          <button className={peerTypeFilter === "all" ? "active" : ""} onClick={() => selectPeerType("all")}>
            <span>ALL SURVIVORS</span><strong>{typeCounts.all}</strong><small>Both groups, kept visually separate in the tables below</small><b>Show all industries →</b>
          </button>
          <button className={peerTypeFilter === "non-financial" ? "active" : ""} onClick={() => selectPeerType("non-financial")}>
            <span>FACTORIES, TECH &amp; SERVICES</span><strong>{typeCounts.nonFinancial}</strong><small>Non-financial companies</small><b>Choose non-financial →</b>
          </button>
          <button className={peerTypeFilter === "financial" ? "active" : ""} onClick={() => selectPeerType("financial")}>
            <span>BANKS &amp; NBFCs</span><strong>{typeCounts.financial}</strong><small>Banks, NBFCs and financiers</small><b>Choose financial →</b>
          </button>
        </div>
      </section>

      <section className="industry-overview">
        <div className="industry-overview-heading">
          <div><p className="eyebrow">STEP 02 · CHOOSE INDUSTRY</p><h2>Now choose a peer group.</h2><p>Industries are ordered by the number of companies in the selected stream. Click any group to jump to its stock comparison table.</p></div>
          <div><strong>{industryOverview.length}</strong><span>industries</span><strong>{industryOverview.filter((item) => item.count > 1).length}</strong><span>with multiple peers</span></div>
        </div>
        <div className="industry-overview-grid">
          {industryOverview.map((item, index) => (
            <button onClick={() => jumpToIndustry(item.industry)} key={item.industry}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{item.industry}</strong>
              <b>{item.count}</b>
              <small>{item.count === 1 ? "company" : "companies"} ↓</small>
            </button>
          ))}
        </div>
      </section>

      <div className="upstox-connect">
        <div>
          <p className="eyebrow">OPTIONAL · LIVE PRICE CHARTS</p>
          <h2>Paste today’s access token</h2>
          <p>The charts below use live prices from Upstox. To see them, log in at <b>upstox.com</b>, open your profile → <b>APIs</b>, copy the daily access token, and paste it here. Charts are optional — everything else works without it. The token is saved only in this browser and never included in your CSV or screening decisions.</p>
        </div>
        <div className="token-field">
          <label>
            <span>Saved access token</span>
            <input ref={tokenRef} type="password" value={accessToken} onChange={(event) => saveAccessToken(event.target.value)} placeholder="Paste Upstox access token" autoComplete="off" suppressHydrationWarning />
          </label>
          {accessToken && <button onClick={() => saveAccessToken("")}>Clear saved token</button>}
        </div>
        <a href={UPSTOX_TV_URL} target="_blank" rel="noreferrer">Open tv.upstox.com ↗</a>
      </div>

      {missingComparisonColumns.length > 0 && (
        <div className="comparison-alert">
          <strong>Quarter and TTM comparison is waiting for {missingComparisonColumns.length} CSV columns</strong>
          <p>{missingComparisonColumns.join(" · ")}</p>
          <small>Your hard-gate results remain valid. Add these columns to the next Screener export to populate the empty comparison cells.</small>
        </div>
      )}

      <div className="comparison-tools">
        <label><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search company or symbol" aria-label="Search peer comparison" /></label>
        <select value={industryFilter} onChange={(event) => setIndustryFilter(event.target.value)} aria-label="Choose industry group">
          <option>All industries</option>
          {industries.map((industry) => <option key={industry}>{industry}</option>)}
        </select>
      </div>

      {chartResult && (
        <div className="chart-modal-backdrop" role="presentation" onMouseDown={closeChart}>
        <section className="upstox-chart-panel" role="dialog" aria-modal="true" aria-label={`${chartResult.name} Upstox chart`} onMouseDown={(event) => event.stopPropagation()}>
          <div className="chart-panel-heading">
            <div>
              <p className="eyebrow">UPSTOX HISTORICAL DATA</p>
              <h2>
                {screenerCompanyUrl(chartResult) ? (
                  <a className="company-name-link" href={screenerCompanyUrl(chartResult) ?? undefined} target="_blank" rel="noreferrer">
                    {chartResult.name}
                  </a>
                ) : chartResult.name}
              </h2>
              <span>{instrumentKey(chartResult)}</span>
            </div>
            <div className="chart-actions">
              <div>{(["1y", "3y", "5y"] as ChartRange[]).map((range) => <button className={chartRange === range ? "active" : ""} disabled={chartState === "loading"} onClick={() => void loadChart(chartResult, range)} key={range}>{range.toUpperCase()}</button>)}</div>
              <a href={upstoxTvChartUrl(chartResult)} target="_blank" rel="noreferrer">Open selected stock in TV ↗</a>
              <button className="chart-close" onClick={closeChart} aria-label="Close Upstox chart">×</button>
            </div>
          </div>
          {chartState === "ready" && candles.length > 0 ? (
            <>
              <PriceChart candles={candles} label={`${chartResult.name} ${chartRange}`} />
              <div className="chart-summary">
                <span><small>First close</small><strong>₹{candles[0].close.toLocaleString("en-IN")}</strong></span>
                <span><small>Latest close</small><strong>₹{candles[candles.length - 1].close.toLocaleString("en-IN")}</strong></span>
                <span><small>Period change</small><strong className={tone(candles[candles.length - 1].close - candles[0].close)}>{(((candles[candles.length - 1].close / candles[0].close) - 1) * 100).toFixed(1)}%</strong></span>
                <span><small>Daily candles</small><strong>{candles.length.toLocaleString("en-IN")}</strong></span>
              </div>
            </>
          ) : (
            <div className={`chart-status ${chartState}`}><strong>{chartState === "loading" ? "Loading chart…" : "Chart not loaded"}</strong><p>{chartMessage}</p></div>
          )}
        </section>
        </div>
      )}

      <div className="industry-groups">
        {groups.map((group) => {
          const pegMedian = median(group.results.map((result) => result.metrics.peg));
          const currentMedian = median(group.results.map((result) => result.metrics.currentRatio));
          const quickMedian = median(group.results.map((result) => result.metrics.quickRatio));
          return (
            <section className="industry-group" id={industryAnchor(group.industry)} key={group.industry}>
              <div className="industry-group-heading">
                <div><p className="eyebrow">STEP 03 · COMPARE STOCKS</p><h2>{group.industry}</h2><span>{group.results.length} {group.results.length === 1 ? "company — no direct survivor peer" : "companies"}</span></div>
                <div className="peer-medians"><span>Median PEG <b>{number(pegMedian)}</b></span><span>Current <b>{number(currentMedian)}</b></span><span>Quick <b>{number(quickMedian)}</b></span></div>
              </div>
              <div className="peer-table-wrap">
                <table className="peer-table">
                  <thead><tr><th>Company / chart</th><th>PEG</th><th>Current</th><th>Quick</th><th>Latest quarter</th><th>Quarter YoY</th><th>Trailing 12M</th><th>TTM vs last FY</th><th>1Y / 3Y / 5Y</th><th>Review</th></tr></thead>
                  <tbody>
                    {group.results.map((result) => {
                      const salesTrend = growth(result.metrics.ttmSales, result.metrics.priorYearSales);
                      const profitTrend = growth(result.metrics.ttmProfit, result.metrics.priorYearProfit);
                      const incomplete = !hasCompleteCompanyData(result);
                      return (
                        <tr className={incomplete ? "incomplete-data" : ""} key={result.id}>
                          <td className="peer-company">
                            {screenerCompanyUrl(result) ? (
                              <a className="company-name-link" href={screenerCompanyUrl(result) ?? undefined} target="_blank" rel="noreferrer">
                                <strong>{result.name}</strong>
                              </a>
                            ) : <strong>{result.name}</strong>}
                            <button onClick={() => void loadChart(result)}>{result.nseCode || result.bseCode || "No symbol"} · API chart</button>
                            <a href={upstoxTvChartUrl(result)} target="_blank" rel="noreferrer">TV chart ↗</a>
                          </td>
                          <td><b>{number(result.metrics.peg)}</b></td>
                          <td><b>{number(result.metrics.currentRatio)}</b></td>
                          <td><b>{number(result.metrics.quickRatio)}</b></td>
                          <td><b>{crore(result.metrics.quarterSales)}</b><small>Sales</small><b>{crore(result.metrics.quarterProfit)}</b><small>Profit</small></td>
                          <td><b className={tone(result.metrics.quarterSalesGrowth)}>{number(result.metrics.quarterSalesGrowth, "%")}</b><small>Sales</small><b className={tone(result.metrics.quarterProfitGrowth)}>{number(result.metrics.quarterProfitGrowth, "%")}</b><small>Profit</small></td>
                          <td><b>{crore(result.metrics.ttmSales)}</b><small>Sales</small><b>{crore(result.metrics.ttmProfit)}</b><small>Profit</small></td>
                          <td><b className={tone(salesTrend)}>{number(salesTrend, "%")}</b><small>Sales</small><b className={tone(profitTrend)}>{number(profitTrend, "%")}</b><small>Profit</small></td>
                          <td><b className={tone(result.metrics.return1)}>{number(result.metrics.return1, "%")}</b><small>1 year</small><b>{number(result.metrics.return3, "%")} · {number(result.metrics.return5, "%")}</b><small>3Y · 5Y</small></td>
                          <td><button className="peer-review-button" onClick={() => onInspect(result.id)}>Inspect →</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
        {!groups.length && <div className="empty-results"><strong>No peer-review companies match</strong><p>Clear the search or choose another industry.</p></div>}
      </div>
      <p className="research-note">Upstox candles support chart review; they do not replace company filings or same-industry fundamental analysis.</p>
    </section>
  );
}
