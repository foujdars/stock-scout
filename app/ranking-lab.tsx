"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  screenerCompanyUrl,
  type ScreeningResult,
  type ScreeningRunPayload,
} from "../lib/screener";
import {
  PaperTradingTracker,
  type PaperTradeCandidate,
} from "./paper-trading";

type Horizon = "1m" | "3m" | "6m" | "12m";

type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type FundamentalBreakdown = {
  total: number;
  quality: number;
  growth: number;
  valuation: number;
  balance: number;
  ownership: number;
};

type HorizonSignal = {
  momentum: number;
  trend: number;
  enoughHistory: boolean;
};

type AnalysedStock = {
  result: ScreeningResult;
  fundamentals: FundamentalBreakdown;
  entry: number;
  stop: number;
  stopPercent: number;
  atrPercent: number;
  riskFit: boolean;
  asOf: string;
  signals: Record<Horizon, HorizonSignal>;
};

type RankedStock = AnalysedStock & {
  score: number;
  momentumScore: number;
  horizon: Horizon;
};

const TOKEN_STORAGE_KEY = "signalist-upstox-access-token";
const UPSTOX_TV_URL = "https://tv.upstox.com/trading-terminal";
const RESULT_LIMIT = 15;
const CANDIDATE_LIMIT = 60;
const PER_INDUSTRY_CANDIDATE_LIMIT = 6;

const HORIZONS: Record<
  Horizon,
  {
    label: string;
    lookback: number;
    minimumCandles: number;
    weights: { fundamental: number; momentum: number; trend: number; risk: number };
  }
> = {
  "1m": {
    label: "1 month",
    lookback: 21,
    minimumCandles: 18,
    weights: { fundamental: 0.25, momentum: 0.45, trend: 0.2, risk: 0.1 },
  },
  "3m": {
    label: "3 months",
    lookback: 63,
    minimumCandles: 50,
    weights: { fundamental: 0.35, momentum: 0.35, trend: 0.2, risk: 0.1 },
  },
  "6m": {
    label: "6 months",
    lookback: 126,
    minimumCandles: 100,
    weights: { fundamental: 0.5, momentum: 0.25, trend: 0.15, risk: 0.1 },
  },
  "12m": {
    label: "12 months",
    lookback: 252,
    minimumCandles: 200,
    weights: { fundamental: 0.6, momentum: 0.2, trend: 0.1, risk: 0.1 },
  },
};

function clamp(value: number, minimum = 0, maximum = 100) {
  return Math.min(maximum, Math.max(minimum, value));
}

function scoreHigher(value: number | null, minimum: number, maximum: number) {
  if (value == null) return 45;
  return clamp(((value - minimum) / (maximum - minimum)) * 100);
}

function scoreLower(value: number | null, best: number, worst: number) {
  if (value == null) return 40;
  return clamp(((worst - value) / (worst - best)) * 100);
}

function average(values: number[]) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
}

function fundamentalScore(result: ScreeningResult): FundamentalBreakdown {
  const metrics = result.metrics;
  const ttmSalesGrowth =
    metrics.ttmSales != null && metrics.priorYearSales != null && metrics.priorYearSales !== 0
      ? ((metrics.ttmSales - metrics.priorYearSales) / Math.abs(metrics.priorYearSales)) * 100
      : null;
  const ttmProfitGrowth =
    metrics.ttmProfit != null && metrics.priorYearProfit != null && metrics.priorYearProfit !== 0
      ? ((metrics.ttmProfit - metrics.priorYearProfit) / Math.abs(metrics.priorYearProfit)) * 100
      : null;
  const peRelative =
    metrics.pe != null && metrics.industryPe != null && metrics.industryPe > 0
      ? metrics.pe / metrics.industryPe
      : null;

  const quality = average([
    scoreHigher(metrics.roe, 8, 25),
    scoreHigher(metrics.roe3, 8, 24),
    scoreHigher(metrics.roe5, 8, 22),
    scoreHigher(metrics.roce, 8, 30),
    scoreHigher(metrics.roce3, 8, 28),
    scoreHigher(metrics.roce5, 8, 25),
  ]);
  const growth = average([
    scoreHigher(metrics.profit3, 0, 30),
    scoreHigher(metrics.profit5, 0, 25),
    scoreHigher(metrics.sales3, 0, 25),
    scoreHigher(metrics.sales5, 0, 20),
    scoreHigher(metrics.quarterProfitGrowth, -10, 35),
    scoreHigher(metrics.quarterSalesGrowth, -10, 30),
    scoreHigher(ttmProfitGrowth, -10, 25),
    scoreHigher(ttmSalesGrowth, -10, 20),
  ]);
  const valuation = average([
    scoreLower(peRelative, 0.5, 2),
    metrics.peg != null && metrics.peg > 0 ? scoreLower(metrics.peg, 0.4, 2.2) : 20,
  ]);
  const balance = average([
    scoreLower(metrics.debtEquity, 0, 0.5),
    scoreHigher(metrics.currentRatio, 1, 3),
    scoreHigher(metrics.quickRatio, 0.8, 2.2),
  ]);
  const ownership = average([
    scoreHigher(metrics.promoter, 25, 70),
    scoreHigher((metrics.fii ?? 0) + (metrics.dii ?? 0), 0, 30),
  ]);

  return {
    total: quality * 0.3 + growth * 0.3 + valuation * 0.2 + balance * 0.15 + ownership * 0.05,
    quality,
    growth,
    valuation,
    balance,
    ownership,
  };
}

function instrumentKey(result: ScreeningResult) {
  if (!result.isin) return "";
  return `${result.nseCode ? "NSE_EQ" : "BSE_EQ"}|${result.isin}`;
}

function upstoxTvChartUrl(result: ScreeningResult) {
  const key = instrumentKey(result);
  return key
    ? `${UPSTOX_TV_URL}/charts/${encodeURIComponent(key)}?isFromPW3=true`
    : null;
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function sma(candles: Candle[], periods: number) {
  if (candles.length < periods) return null;
  return mean(candles.slice(-periods).map((candle) => candle.close));
}

function atrPercent(candles: Candle[]) {
  if (candles.length < 21) return null;
  const recent = candles.slice(-21);
  const ranges = recent.slice(1).map((candle, index) => {
    const previousClose = recent[index].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose),
    );
  });
  const latestClose = candles[candles.length - 1].close;
  return latestClose > 0 ? (mean(ranges) / latestClose) * 100 : null;
}

function trendScore(candles: Candle[], horizon: Horizon) {
  const close = candles[candles.length - 1]?.close ?? 0;
  const sma20 = sma(candles, 20);
  const sma50 = sma(candles, 50);
  const sma100 = sma(candles, 100);
  const sma200 = sma(candles, 200);
  const checks =
    horizon === "1m"
      ? [sma20 != null && close > sma20]
      : horizon === "3m"
        ? [sma20 != null && close > sma20, sma50 != null && close > sma50]
        : horizon === "6m"
          ? [sma50 != null && close > sma50, sma100 != null && sma50 > sma100]
          : [sma50 != null && close > sma50, sma200 != null && close > sma200, sma200 != null && sma50 != null && sma50 > sma200];
  return checks.length ? (checks.filter(Boolean).length / checks.length) * 100 : 0;
}

function analyseStock(
  result: ScreeningResult,
  fundamentals: FundamentalBreakdown,
  candles: Candle[],
): AnalysedStock | null {
  if (!candles.length) return null;
  const entry = candles[candles.length - 1].close;
  const atr = atrPercent(candles);
  if (!entry || atr == null) return null;
  const stopPercent = clamp(atr * 2.5, 5, 10);
  const riskFit = atr * 2.5 <= 10;
  const signals = Object.fromEntries(
    (Object.keys(HORIZONS) as Horizon[]).map((horizon) => {
      const settings = HORIZONS[horizon];
      const enoughHistory = candles.length >= settings.minimumCandles;
      const baseIndex = Math.max(0, candles.length - 1 - settings.lookback);
      const base = candles[baseIndex]?.close ?? 0;
      const momentum = enoughHistory && base > 0 ? ((entry - base) / base) * 100 : 0;
      return [
        horizon,
        {
          momentum,
          trend: enoughHistory ? trendScore(candles, horizon) : 0,
          enoughHistory,
        },
      ];
    }),
  ) as Record<Horizon, HorizonSignal>;

  return {
    result,
    fundamentals,
    entry,
    stop: entry * (1 - stopPercent / 100),
    stopPercent,
    atrPercent: atr,
    riskFit,
    asOf: candles[candles.length - 1].timestamp,
    signals,
  };
}

function percentile(value: number, values: number[]) {
  if (values.length <= 1) return 50;
  const below = values.filter((candidate) => candidate < value).length;
  const equal = values.filter((candidate) => candidate === value).length;
  return ((below + (equal - 1) / 2) / (values.length - 1)) * 100;
}

function buildRanking(stocks: AnalysedStock[], horizon: Horizon): RankedStock[] {
  const eligible = stocks.filter(
    (stock) => stock.riskFit && stock.signals[horizon].enoughHistory,
  );
  const momentums = eligible.map((stock) => stock.signals[horizon].momentum);
  const weights = HORIZONS[horizon].weights;
  const scored = eligible
    .map((stock): RankedStock => {
      const momentumScore = percentile(stock.signals[horizon].momentum, momentums);
      const riskScore = clamp(100 - stock.atrPercent * 12.5);
      const score =
        stock.fundamentals.total * weights.fundamental +
        momentumScore * weights.momentum +
        stock.signals[horizon].trend * weights.trend +
        riskScore * weights.risk;
      return { ...stock, score, momentumScore, horizon };
    })
    .sort((left, right) => right.score - left.score);

  const industryCounts = new Map<string, number>();
  const diversified: RankedStock[] = [];
  for (const stock of scored) {
    const count = industryCounts.get(stock.result.industry) ?? 0;
    if (count >= 3) continue;
    diversified.push(stock);
    industryCounts.set(stock.result.industry, count + 1);
    if (diversified.length >= RESULT_LIMIT) break;
  }
  return diversified;
}

function preselectCandidates(results: ScreeningResult[]) {
  const scored = results
    .filter(
      (result) =>
        !result.isFinancial &&
        result.gateStatus === "review" &&
        result.decision !== "rejected" &&
        Boolean(instrumentKey(result)),
    )
    .map((result) => ({ result, fundamentals: fundamentalScore(result) }))
    .sort((left, right) => right.fundamentals.total - left.fundamentals.total);
  const industryCounts = new Map<string, number>();
  return scored.filter(({ result }) => {
    const count = industryCounts.get(result.industry) ?? 0;
    if (count >= PER_INDUSTRY_CANDIDATE_LIMIT) return false;
    industryCounts.set(result.industry, count + 1);
    return true;
  }).slice(0, CANDIDATE_LIMIT);
}

function formatPrice(value: number) {
  return `Rs ${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function formatPercent(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
}

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function localDateStamp() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function RankingLab({
  run,
  onInspect,
}: {
  run: ScreeningRunPayload | null;
  onInspect: (stockId: string) => void;
}) {
  const candleCache = useRef(new Map<string, Candle[]>());
  const [accessToken, setAccessToken] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(TOKEN_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [activeHorizon, setActiveHorizon] = useState<Horizon>("1m");
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState({ loaded: 0, total: 0 });
  const [rankings, setRankings] = useState<Record<Horizon, RankedStock[]> | null>(null);
  const [paperCandidate, setPaperCandidate] = useState<PaperTradeCandidate | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{ stockId: string; horizon: Horizon } | null>(null);
  const [highlightedStockId, setHighlightedStockId] = useState<string | null>(null);
  const candidates = useMemo(() => preselectCandidates(run?.results ?? []), [run]);
  const commonStocks = useMemo(() => {
    if (!rankings) return [];
    const appearances = new Map<string, {
      result: ScreeningResult;
      horizons: Array<{ horizon: Horizon; rank: number; score: number }>;
    }>();
    for (const horizon of Object.keys(HORIZONS) as Horizon[]) {
      rankings[horizon].forEach((stock, index) => {
        const current = appearances.get(stock.result.id) ?? {
          result: stock.result,
          horizons: [],
        };
        current.horizons.push({ horizon, rank: index + 1, score: stock.score });
        appearances.set(stock.result.id, current);
      });
    }
    return Array.from(appearances.values())
      .filter((stock) => stock.horizons.length > 1)
      .sort((left, right) =>
        right.horizons.length - left.horizons.length ||
        average(right.horizons.map((item) => item.score)) - average(left.horizons.map((item) => item.score)),
      );
  }, [rankings]);
  const commonById = useMemo(
    () => new Map(commonStocks.map((stock) => [stock.result.id, stock.horizons])),
    [commonStocks],
  );

  useEffect(() => {
    if (!jumpTarget || jumpTarget.horizon !== activeHorizon) return;
    let clearHighlight: number | undefined;
    const frame = window.requestAnimationFrame(() => {
      const row = document.getElementById(`ranking-row-${jumpTarget.horizon}-${jumpTarget.stockId}`);
      if (!row) return;
      setHighlightedStockId(jumpTarget.stockId);
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      clearHighlight = window.setTimeout(() => {
        setHighlightedStockId(null);
        setJumpTarget(null);
      }, 2200);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (clearHighlight != null) window.clearTimeout(clearHighlight);
    };
  }, [activeHorizon, jumpTarget]);

  function jumpToRank(stockId: string, horizon: Horizon) {
    setHighlightedStockId(null);
    setActiveHorizon(horizon);
    setJumpTarget({ stockId, horizon });
  }

  function saveToken(value: string) {
    setAccessToken(value);
    try {
      if (value) window.localStorage.setItem(TOKEN_STORAGE_KEY, value);
      else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // The current session can still use the token if browser storage is unavailable.
    }
  }

  async function loadCandles(result: ScreeningResult) {
    const key = instrumentKey(result);
    const cached = candleCache.current.get(key);
    if (cached) return cached;
    const response = await fetch(
      `/api/upstox/candles?instrumentKey=${encodeURIComponent(key)}&range=1y`,
      { headers: { Authorization: `Bearer ${accessToken.trim()}` } },
    );
    const payload = (await response.json()) as { candles?: Candle[]; error?: string };
    if (!response.ok) throw new Error(payload.error || "Upstox rejected the price request.");
    const candles = payload.candles ?? [];
    candleCache.current.set(key, candles);
    return candles;
  }

  async function runRanking() {
    if (!accessToken.trim()) {
      setState("error");
      setMessage("Enter the Upstox access token first. It is saved on this laptop.");
      return;
    }
    if (!candidates.length) {
      setState("error");
      setMessage("No non-financial hard-gate survivors with an Upstox instrument key are available.");
      return;
    }

    setState("loading");
    setMessage("Loading daily prices and applying the 10% risk ceiling...");
    setProgress({ loaded: 0, total: candidates.length });
    const analysed: AnalysedStock[] = [];
    let failures = 0;
    const batchSize = 4;

    for (let index = 0; index < candidates.length; index += batchSize) {
      const batch = candidates.slice(index, index + batchSize);
      const loaded = await Promise.all(
        batch.map(async ({ result, fundamentals }) => {
          try {
            const candles = await loadCandles(result);
            return analyseStock(result, fundamentals, candles);
          } catch {
            failures += 1;
            return null;
          }
        }),
      );
      analysed.push(...loaded.filter((stock): stock is AnalysedStock => stock != null));
      setProgress({ loaded: Math.min(index + batch.length, candidates.length), total: candidates.length });
    }

    if (!analysed.length) {
      setState("error");
      setMessage("No Upstox prices were loaded. The token may be expired or the instruments may be unavailable.");
      return;
    }

    const nextRankings = Object.fromEntries(
      (Object.keys(HORIZONS) as Horizon[]).map((horizon) => [
        horizon,
        buildRanking(analysed, horizon),
      ]),
    ) as Record<Horizon, RankedStock[]>;
    setRankings(nextRankings);
    setState("ready");
    setMessage(
      `${analysed.length} companies analysed${failures ? `; ${failures} price requests unavailable` : ""}. Maximum three selections per industry.`,
    );
  }

  function exportAllRankings() {
    if (!rankings) return;
    const headers = ["Horizon", "Symbol", "Entry", "Momentum %", "Risk Stop"];
    const rows = (Object.keys(HORIZONS) as Horizon[]).flatMap((horizon) =>
      rankings[horizon].map((stock) => [
        HORIZONS[horizon].label,
        stock.result.nseCode || stock.result.bseCode,
        stock.entry.toFixed(2),
        stock.signals[horizon].momentum.toFixed(2),
        stock.stop.toFixed(2),
      ]),
    );
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `signalist-top-stocks-all-horizons-${localDateStamp()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  if (!run) {
    return <section className="workspace ranking-page"><div className="no-run"><h2>No screening run yet</h2><p>Import a Screener CSV before running rankings.</p></div></section>;
  }

  const activeRanking = rankings?.[activeHorizon] ?? [];
  return (
    <section className="workspace ranking-page">
      <div className="workspace-heading ranking-heading">
        <div>
          <p className="eyebrow">NON-FINANCIAL RANKING LAB</p>
          <h1>Four horizons. One visible method.</h1>
          <p>The automatic rules first pick a candidate pool, then each horizon scores those candidates with a visible mix of fundamentals and recent price behaviour — short horizons lean on momentum, long horizons lean on fundamentals. Every shortlist comes with a stop-loss capped at 10% below the latest close.</p>
        </div>
        <div className="ranking-summary"><strong>{candidates.length}</strong><span>diversified candidates</span><small>Top {RESULT_LIMIT} per horizon</small></div>
      </div>

      <div className="ranking-controls">
        <label>
          <span>Upstox access token</span>
          <input type="password" value={accessToken} onChange={(event) => saveToken(event.target.value)} placeholder="Paste token once" autoComplete="off" />
          <small>From upstox.com → profile → APIs. Saved only in this browser and shared with the chart desk. Needed so recent prices can influence the order.</small>
        </label>
        <button onClick={() => void runRanking()} disabled={state === "loading"}>
          {state === "loading" ? `Analysing ${progress.loaded}/${progress.total}` : rankings ? "Refresh rankings" : "Generate top stocks"}
        </button>
      </div>

      {message && <div className={`ranking-message ${state}`}>{message}</div>}

      <div className="ranking-method">
        <div><b>1M</b><span>One-month: mostly recent price momentum (25% fundamentals, 65% momentum, 10% risk)</span></div>
        <div><b>3M</b><span>Three-month: momentum-led (35% fundamentals, 55% momentum, 10% risk)</span></div>
        <div><b>6M</b><span>Six-month: balanced (50% fundamentals, 40% momentum, 10% risk)</span></div>
        <div><b>12M</b><span>Twelve-month: mostly fundamentals (60% fundamentals, 30% momentum, 10% risk)</span></div>
      </div>

      {rankings && (
        <div className="ranking-export-bar">
          <div><strong>All four horizons are ready</strong><small>One CSV includes only horizon, symbol, entry, momentum, and risk stop.</small></div>
          <button onClick={exportAllRankings}>Export all months CSV</button>
        </div>
      )}

      {rankings && (
        <section className="common-stocks-panel">
          <div className="common-stocks-heading">
            <div><p className="eyebrow">CROSS-HORIZON CONVICTION</p><h2>Common across horizons</h2><p>Tap a horizon rank to jump directly to that stock and its simulation action.</p></div>
            <strong>{commonStocks.length}</strong>
          </div>
          {commonStocks.length ? (
            <div className="common-stocks-grid">
              {commonStocks.map((stock) => {
                const url = screenerCompanyUrl(stock.result);
                return (
                  <article key={stock.result.id}>
                    <span>{stock.horizons.length} horizons</span>
                    <h3>{url ? <a href={url} target="_blank" rel="noreferrer">{stock.result.name}</a> : stock.result.name}</h3>
                    <small>{stock.result.nseCode || stock.result.bseCode} · {stock.result.industry}</small>
                    <div>{stock.horizons.map((item) => <button type="button" onClick={() => jumpToRank(stock.result.id, item.horizon)} aria-label={`Open ${stock.result.name} at rank ${item.rank} in ${HORIZONS[item.horizon].label}`} key={item.horizon}>{item.horizon.toUpperCase()} <i>#{item.rank}</i> <em>{item.score.toFixed(1)}</em></button>)}</div>
                  </article>
                );
              })}
            </div>
          ) : <div className="common-stocks-empty">No company currently appears in more than one horizon.</div>}
        </section>
      )}

      <div className="ranking-tabs" role="tablist" aria-label="Ranking horizon">
        {(Object.keys(HORIZONS) as Horizon[]).map((horizon) => (
          <button role="tab" aria-selected={activeHorizon === horizon} className={activeHorizon === horizon ? "active" : ""} onClick={() => setActiveHorizon(horizon)} key={horizon}>
            <span>{HORIZONS[horizon].label}</span>
            <b>{rankings?.[horizon].length ?? 0}</b>
          </button>
        ))}
      </div>

      {rankings ? (
        <div className="ranking-table-wrap">
          <table className="ranking-table">
            <thead><tr><th>Rank</th><th>Company</th><th>Score</th><th>Entry reference</th><th>Risk stop</th><th>{HORIZONS[activeHorizon].label} momentum</th><th>Fundamentals</th><th>ATR risk</th><th>Industry</th><th>Actions</th></tr></thead>
            <tbody>
              {activeRanking.map((stock, index) => {
                const screenerUrl = screenerCompanyUrl(stock.result);
                const tvChartUrl = upstoxTvChartUrl(stock.result);
                const commonHorizons = commonById.get(stock.result.id) ?? [];
                return (
                  <tr id={`ranking-row-${activeHorizon}-${stock.result.id}`} className={[commonHorizons.length > 1 ? "common-stock-row" : "", highlightedStockId === stock.result.id ? "rank-jump-highlight" : ""].filter(Boolean).join(" ")} key={stock.result.id}>
                    <td className="ranking-position" data-label="Rank">{String(index + 1).padStart(2, "0")}</td>
                    <td className="ranking-company" data-label="Company">
                      {screenerUrl ? (
                        <a className="company-name-link" href={screenerUrl} target="_blank" rel="noreferrer">
                          <strong>{stock.result.name}</strong>
                        </a>
                      ) : <strong>{stock.result.name}</strong>}
                      <small>{stock.result.nseCode || stock.result.bseCode}</small>
                      {commonHorizons.length > 1 && <span className="common-stock-badge">Common · {commonHorizons.map((item) => item.horizon.toUpperCase()).join(" · ")}</span>}
                      {tvChartUrl && <a className="ranking-tv-link" href={tvChartUrl} target="_blank" rel="noreferrer">TV chart ↗</a>}
                    </td>
                    <td data-label="Score"><strong className="ranking-score">{stock.score.toFixed(1)}</strong><small>/ 100</small></td>
                    <td data-label="Entry reference"><b>{formatPrice(stock.entry)}</b><small>{new Date(stock.asOf).toLocaleDateString("en-IN")}</small></td>
                    <td data-label="Risk stop"><b className="negative">{formatPrice(stock.stop)}</b><small>-{stock.stopPercent.toFixed(1)}% maximum</small></td>
                    <td data-label={`${HORIZONS[activeHorizon].label} momentum`}><b className={stock.signals[activeHorizon].momentum >= 0 ? "positive" : "negative"}>{formatPercent(stock.signals[activeHorizon].momentum)}</b><small>relative score {stock.momentumScore.toFixed(0)}</small></td>
                    <td data-label="Fundamentals"><b>{stock.fundamentals.total.toFixed(1)}</b><small>Q {stock.fundamentals.quality.toFixed(0)} / G {stock.fundamentals.growth.toFixed(0)} / V {stock.fundamentals.valuation.toFixed(0)}</small></td>
                    <td data-label="ATR risk"><b>{stock.atrPercent.toFixed(2)}%</b><small>2.5 ATR fits inside 10%</small></td>
                    <td data-label="Industry"><span>{stock.result.industry}</span></td>
                    <td className="ranking-actions" data-label="Actions"><button onClick={() => setPaperCandidate({ stockId: stock.result.id, name: stock.result.name, isin: stock.result.isin, nseCode: stock.result.nseCode, bseCode: stock.result.bseCode, industry: stock.result.industry, instrumentKey: instrumentKey(stock.result), horizon: activeHorizon, rankingScore: stock.score, entryPrice: stock.entry, suggestedStop: stock.stop })}>Simulate buy</button><button onClick={() => onInspect(stock.result.id)}>Inspect →</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!activeRanking.length && <div className="empty-results"><strong>No stocks meet this horizon yet</strong><p>Some companies may lack sufficient price history or fail the 10% volatility-adjusted risk ceiling.</p></div>}
        </div>
      ) : (
        <div className="ranking-empty"><strong>Rankings have not been generated</strong><p>Paste the Upstox token above and press <b>Generate top stocks</b>. Fundamentals alone are never enough to order a list — recent price behaviour is required too.</p></div>
      )}

      <PaperTradingTracker
        accessToken={accessToken}
        candidate={paperCandidate}
        onCloseCandidate={() => setPaperCandidate(null)}
      />

      <p className="research-note">Rankings are a research shortlist, not a promise of return. Entry uses the latest Upstox close; verify the live price before acting. A stop can gap below its intended level.</p>
    </section>
  );
}
