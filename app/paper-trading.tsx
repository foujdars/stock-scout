"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type Horizon = "1m" | "3m" | "6m" | "12m";

declare global {
  interface Window {
    StockScoutNotifications?: {
      scheduleReview: (id: string, title: string, body: string, atMillis: number) => void;
      cancelReview: (id: string) => void;
      requestPermission: () => void;
    };
  }
}

type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type PaperTradeStatus = "open" | "target-hit" | "stop-hit" | "ambiguous" | "closed";

type PaperTrade = {
  id: string;
  stockId: string;
  name: string;
  isin: string;
  nseCode: string;
  bseCode: string;
  industry: string;
  instrumentKey: string;
  horizon: Horizon;
  rankingScore: number;
  openedAt: string;
  entryPrice: number;
  quantity: number;
  targetPrice: number;
  stopPrice: number;
  currentPrice: number;
  lastCheckedAt: string;
  status: PaperTradeStatus;
  outcomeAt: string;
  outcomePrice: number | null;
};

export type PaperTradeCandidate = {
  stockId: string;
  name: string;
  isin: string;
  nseCode: string;
  bseCode: string;
  industry: string;
  instrumentKey: string;
  horizon: Horizon;
  rankingScore: number;
  entryPrice: number;
  suggestedStop: number;
};

const STORAGE_KEY = "signalist-paper-trades-v1";
const HORIZON_MONTHS: Record<Horizon, number> = { "1m": 1, "3m": 3, "6m": 6, "12m": 12 };
const HORIZON_LABELS: Record<Horizon, string> = { "1m": "1-month", "3m": "3-month", "6m": "6-month", "12m": "12-month" };

function today() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function reviewDate(openedAt: string, horizon: Horizon) {
  const [year, month, day] = openedAt.split("-").map(Number);
  const targetIndex = month - 1 + HORIZON_MONTHS[horizon];
  const targetYear = year + Math.floor(targetIndex / 12);
  const targetMonth = ((targetIndex % 12) + 12) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const date = new Date(targetYear, targetMonth, Math.min(day, lastDay), 9, 0, 0, 0);
  const localMonth = String(date.getMonth() + 1).padStart(2, "0");
  const localDay = String(date.getDate()).padStart(2, "0");
  return {
    date: `${date.getFullYear()}-${localMonth}-${localDay}`,
    timestamp: date.getTime(),
  };
}

function money(value: number) {
  return `Rs ${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function percent(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}%`;
}

function markPrice(trade: PaperTrade) {
  return trade.outcomePrice ?? trade.currentPrice;
}

function tradeReturn(trade: PaperTrade) {
  return trade.entryPrice > 0 ? ((markPrice(trade) / trade.entryPrice) - 1) * 100 : 0;
}

function tradePnl(trade: PaperTrade) {
  return (markPrice(trade) - trade.entryPrice) * trade.quantity;
}

function statusLabel(status: PaperTradeStatus) {
  if (status === "target-hit") return "Target achieved";
  if (status === "stop-hit") return "Stop triggered";
  if (status === "ambiguous") return "Same-day review";
  if (status === "closed") return "Closed manually";
  return "Target pending";
}

function validStoredTrade(value: unknown): value is PaperTrade {
  if (!value || typeof value !== "object") return false;
  const trade = value as Partial<PaperTrade>;
  return Boolean(
    trade.id && trade.name && trade.instrumentKey &&
    typeof trade.entryPrice === "number" &&
    typeof trade.quantity === "number" &&
    typeof trade.targetPrice === "number" &&
    typeof trade.stopPrice === "number",
  );
}

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function companyUrl(trade: PaperTrade) {
  const code = (trade.nseCode || trade.bseCode).trim().replace(/\.0+$/, "");
  return code ? `https://www.screener.in/company/${encodeURIComponent(code)}/consolidated/` : null;
}

export function PaperTradingTracker({
  accessToken,
  candidate,
  onCloseCandidate,
}: {
  accessToken: string;
  candidate: PaperTradeCandidate | null;
  onCloseCandidate: () => void;
}) {
  const [trades, setTrades] = useState<PaperTrade[]>([]);
  const [quantity, setQuantity] = useState("1");
  const [entryPrice, setEntryPrice] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [stopPrice, setStopPrice] = useState("");
  const [openedAt, setOpenedAt] = useState(today());
  const [formError, setFormError] = useState("");
  const [trackerState, setTrackerState] = useState<"idle" | "loading" | "error">("idle");
  const [trackerMessage, setTrackerMessage] = useState("");
  const reminderTimers = useRef<Map<string, number>>(new Map());
  const notificationRefreshStarted = useRef(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
      if (Array.isArray(saved)) {
        const storedTrades = saved.filter(validStoredTrade);
        setTrades(storedTrades);
        syncReviewReminders(storedTrades);
      }
    } catch {
      setTrackerMessage("Saved paper trades could not be read in this browser.");
      setTrackerState("error");
    }
  }, []);

  useEffect(() => () => {
    reminderTimers.current.forEach((timer) => window.clearTimeout(timer));
    reminderTimers.current.clear();
  }, []);

  useEffect(() => {
    if (window.location.hash !== "#paper-tracker") return;
    window.requestAnimationFrame(() => {
      document.getElementById("paper-tracker")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, []);

  useEffect(() => {
    if (
      window.location.hash !== "#paper-tracker" ||
      notificationRefreshStarted.current ||
      !trades.some((trade) => trade.status === "open") ||
      !accessToken.trim()
    ) return;
    notificationRefreshStarted.current = true;
    void refreshTrades();
  }, [accessToken, trades.length]);

  useEffect(() => {
    if (!candidate) return;
    const risk = Math.max(0, candidate.entryPrice - candidate.suggestedStop);
    setQuantity("1");
    setEntryPrice(candidate.entryPrice.toFixed(2));
    setStopPrice(candidate.suggestedStop.toFixed(2));
    setTargetPrice((candidate.entryPrice + risk * 2).toFixed(2));
    setOpenedAt(today());
    setFormError("");
  }, [candidate]);

  const summary = useMemo(() => {
    const open = trades.filter((trade) => trade.status === "open");
    return {
      total: trades.length,
      open: open.length,
      targets: trades.filter((trade) => trade.status === "target-hit").length,
      stopped: trades.filter((trade) => trade.status === "stop-hit").length,
      paperValue: open.reduce((total, trade) => total + trade.currentPrice * trade.quantity, 0),
      totalPnl: trades.reduce((total, trade) => total + tradePnl(trade), 0),
    };
  }, [trades]);

  function reminderId(tradeId: string) {
    return `paper-review-${tradeId}`;
  }

  function clearBrowserReminder(tradeId: string) {
    const timer = reminderTimers.current.get(tradeId);
    if (timer != null) window.clearTimeout(timer);
    reminderTimers.current.delete(tradeId);
  }

  function armBrowserReminder(trade: PaperTrade) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    clearBrowserReminder(trade.id);
    const due = reviewDate(trade.openedAt, trade.horizon).timestamp;
    if (due <= Date.now()) return;

    const checkDue = () => {
      const remaining = due - Date.now();
      if (remaining <= 0) {
        new Notification(`Review ${trade.nseCode || trade.bseCode || trade.name}`, {
          body: `${HORIZON_LABELS[trade.horizon]} simulation has reached its review date. Open Stock Scout and refresh the result.`,
        });
        reminderTimers.current.delete(trade.id);
        return;
      }
      const timer = window.setTimeout(checkDue, Math.min(remaining, 6 * 60 * 60 * 1000));
      reminderTimers.current.set(trade.id, timer);
    };
    checkDue();
  }

  function scheduleReviewReminder(trade: PaperTrade) {
    const due = reviewDate(trade.openedAt, trade.horizon);
    if (due.timestamp <= Date.now()) return;
    const symbol = trade.nseCode || trade.bseCode || trade.name;
    window.StockScoutNotifications?.scheduleReview(
      reminderId(trade.id),
      `Review ${symbol}`,
      `${HORIZON_LABELS[trade.horizon]} simulation has reached its review date. Open Stock Scout and refresh the result.`,
      due.timestamp,
    );
    armBrowserReminder(trade);
  }

  function cancelReviewReminder(tradeId: string) {
    clearBrowserReminder(tradeId);
    window.StockScoutNotifications?.cancelReview(reminderId(tradeId));
  }

  function syncReviewReminders(next: PaperTrade[]) {
    const openIds = new Set(next.filter((trade) => trade.status === "open").map((trade) => trade.id));
    reminderTimers.current.forEach((_timer, tradeId) => {
      if (!openIds.has(tradeId)) clearBrowserReminder(tradeId);
    });
    next.forEach((trade) => {
      if (trade.status === "open") scheduleReviewReminder(trade);
      else cancelReviewReminder(trade.id);
    });
  }

  async function enableReminders() {
    const openTrades = trades.filter((trade) => trade.status === "open");
    if (!openTrades.length) {
      setTrackerMessage("Add an open simulation before enabling a horizon reminder.");
      return;
    }
    if (window.StockScoutNotifications) {
      window.StockScoutNotifications.requestPermission();
      openTrades.forEach(scheduleReviewReminder);
      setTrackerMessage("Android reminders are scheduled for each open simulation's horizon date.");
      return;
    }
    if (!("Notification" in window)) {
      setTrackerMessage("This browser does not support notifications. Review dates remain visible in the tracker.");
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      openTrades.forEach(armBrowserReminder);
      setTrackerMessage("Browser reminders are enabled while Stock Scout remains available in the browser.");
    } else {
      setTrackerMessage("Notification permission was not granted. Review dates remain visible in the tracker.");
    }
  }

  function updateTrades(next: PaperTrade[]) {
    setTrades(next);
    syncReviewReminders(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      setTrackerState("error");
      setTrackerMessage("The paper-trade record could not be saved in this browser.");
    }
  }

  async function addTrade() {
    if (!candidate) return;
    const parsedEntry = Number(entryPrice);
    const parsedTarget = Number(targetPrice);
    const parsedStop = Number(stopPrice);
    const parsedQuantity = Number(quantity);

    if (!Number.isFinite(parsedEntry) || parsedEntry <= 0) return setFormError("Enter a valid simulated entry price.");
    if (!Number.isInteger(parsedQuantity) || parsedQuantity <= 0) return setFormError("Quantity must be a positive whole number.");
    if (!Number.isFinite(parsedTarget) || parsedTarget <= parsedEntry) return setFormError("Target price must be above the entry price.");
    if (!Number.isFinite(parsedStop) || parsedStop >= parsedEntry) return setFormError("Stop price must be below the entry price.");
    if (parsedStop < parsedEntry * 0.9) return setFormError("The stop cannot exceed your maximum 10% downside rule.");
    if (!openedAt) return setFormError("Choose the paper-buy date.");

    const trade: PaperTrade = {
      id: crypto.randomUUID(),
      stockId: candidate.stockId,
      name: candidate.name,
      isin: candidate.isin,
      nseCode: candidate.nseCode,
      bseCode: candidate.bseCode,
      industry: candidate.industry,
      instrumentKey: candidate.instrumentKey,
      horizon: candidate.horizon,
      rankingScore: candidate.rankingScore,
      openedAt,
      entryPrice: parsedEntry,
      quantity: parsedQuantity,
      targetPrice: parsedTarget,
      stopPrice: parsedStop,
      currentPrice: parsedEntry,
      lastCheckedAt: "",
      status: "open",
      outcomeAt: "",
      outcomePrice: null,
    };
    updateTrades([trade, ...trades]);
    if (window.StockScoutNotifications) {
      window.StockScoutNotifications.requestPermission();
      scheduleReviewReminder(trade);
    } else if ("Notification" in window && Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      if (permission === "granted") armBrowserReminder(trade);
    } else {
      armBrowserReminder(trade);
    }
    setTrackerState("idle");
    setTrackerMessage(`${trade.name} added as a simulation only. Review date: ${reviewDate(trade.openedAt, trade.horizon).date}. No order was placed.`);
    onCloseCandidate();
  }

  async function fetchCandles(trade: PaperTrade) {
    const response = await fetch(
      `/api/upstox/candles?instrumentKey=${encodeURIComponent(trade.instrumentKey)}&range=1y`,
      { headers: { Authorization: `Bearer ${accessToken.trim()}` } },
    );
    const payload = (await response.json()) as { candles?: Candle[]; error?: string };
    if (!response.ok) throw new Error(payload.error || "Upstox rejected the price request.");
    return payload.candles ?? [];
  }

  async function refreshTrades() {
    if (!accessToken.trim()) {
      setTrackerState("error");
      setTrackerMessage("Enter the Upstox access token above before refreshing paper positions.");
      return;
    }
    const openTrades = trades.filter((trade) => trade.status === "open");
    if (!openTrades.length) {
      setTrackerState("idle");
      setTrackerMessage("There are no open paper positions to refresh.");
      return;
    }

    setTrackerState("loading");
    setTrackerMessage(`Refreshing ${openTrades.length} paper position${openTrades.length === 1 ? "" : "s"}...`);
    const updates = new Map<string, PaperTrade>();
    let unavailable = 0;

    for (const trade of openTrades) {
      try {
        const candles = await fetchCandles(trade);
        if (!candles.length) {
          unavailable += 1;
          continue;
        }
        const latest = candles[candles.length - 1];
        let status: PaperTradeStatus = "open";
        let outcomeAt = "";
        let outcomePrice: number | null = null;

        for (const candle of candles) {
          const candleDate = candle.timestamp.slice(0, 10);
          if (candleDate <= trade.openedAt) continue;
          const targetHit = candle.high >= trade.targetPrice;
          const stopHit = candle.low <= trade.stopPrice;
          if (targetHit && stopHit) {
            status = "ambiguous";
            outcomeAt = candleDate;
            break;
          }
          if (targetHit) {
            status = "target-hit";
            outcomeAt = candleDate;
            outcomePrice = trade.targetPrice;
            break;
          }
          if (stopHit) {
            status = "stop-hit";
            outcomeAt = candleDate;
            outcomePrice = trade.stopPrice;
            break;
          }
        }

        updates.set(trade.id, {
          ...trade,
          currentPrice: latest.close,
          lastCheckedAt: new Date().toISOString(),
          status,
          outcomeAt,
          outcomePrice,
        });
      } catch {
        unavailable += 1;
      }
    }

    updateTrades(trades.map((trade) => updates.get(trade.id) ?? trade));
    setTrackerState(updates.size ? "idle" : "error");
    setTrackerMessage(`${updates.size} position${updates.size === 1 ? "" : "s"} refreshed${unavailable ? `; ${unavailable} unavailable` : ""}. Daily candles are checked from the session after the paper-buy date.`);
  }

  function closeTrade(id: string) {
    updateTrades(trades.map((trade) => trade.id === id
      ? { ...trade, status: "closed", outcomeAt: today(), outcomePrice: trade.currentPrice }
      : trade));
  }

  function reopenTrade(id: string) {
    updateTrades(trades.map((trade) => trade.id === id
      ? { ...trade, status: "open", outcomeAt: "", outcomePrice: null }
      : trade));
  }

  function exportCsv() {
    const headers = [
      "Simulation ID", "Company", "NSE Code", "BSE Code", "ISIN", "Industry",
      "Horizon", "Ranking Score", "Opened Date", "Entry Price", "Quantity",
      "Paper Investment", "Target Price", "Stop Price", "Last Price", "Status",
      "Review Due Date", "Outcome Date", "Outcome Price", "Return %", "Paper P&L", "Last Checked",
    ];
    const rows = trades.map((trade) => [
      trade.id, trade.name, trade.nseCode, trade.bseCode, trade.isin, trade.industry,
      trade.horizon, trade.rankingScore.toFixed(2), trade.openedAt, trade.entryPrice,
      trade.quantity, (trade.entryPrice * trade.quantity).toFixed(2), trade.targetPrice,
      trade.stopPrice, trade.currentPrice, statusLabel(trade.status), reviewDate(trade.openedAt, trade.horizon).date, trade.outcomeAt,
      trade.outcomePrice ?? "", tradeReturn(trade).toFixed(2), tradePnl(trade).toFixed(2),
      trade.lastCheckedAt,
    ]);
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `signalist-paper-trades-${today()}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="paper-tracker" id="paper-tracker">
      <div className="paper-tracker-heading">
        <div>
          <p className="eyebrow">SIMULATION LEDGER · NO REAL ORDERS</p>
          <h2>Paper positions</h2>
          <p>Track your chosen target and maximum 10% stop using Upstox daily candles. Records stay in this browser.</p>
        </div>
        <div className="paper-tracker-actions">
          <button onClick={() => void enableReminders()} disabled={!trades.some((trade) => trade.status === "open")}>Enable reminders</button>
          <button onClick={() => void refreshTrades()} disabled={trackerState === "loading"}>{trackerState === "loading" ? "Refreshing..." : "Refresh outcomes"}</button>
          <button onClick={exportCsv} disabled={!trades.length}>Export CSV</button>
        </div>
      </div>

      <div className="paper-summary">
        <div><span>Total simulations</span><strong>{summary.total}</strong></div>
        <div><span>Open</span><strong>{summary.open}</strong></div>
        <div><span>Targets achieved</span><strong>{summary.targets}</strong></div>
        <div><span>Stops triggered</span><strong>{summary.stopped}</strong></div>
        <div><span>Open paper value</span><strong>{money(summary.paperValue)}</strong></div>
        <div className={summary.totalPnl >= 0 ? "positive" : "negative"}><span>Total paper P&amp;L</span><strong>{money(summary.totalPnl)}</strong></div>
      </div>

      {trackerMessage && <div className={`paper-message ${trackerState}`}>{trackerMessage}</div>}

      {trades.length ? (
        <div className="paper-table-wrap">
          <table className="paper-table">
            <thead><tr><th>Company</th><th>Paper buy</th><th>Target / stop</th><th>Last / P&amp;L</th><th>Outcome</th><th>Action</th></tr></thead>
            <tbody>
              {trades.map((trade) => {
                const url = companyUrl(trade);
                const pnl = tradePnl(trade);
                return (
                  <tr key={trade.id}>
                    <td>{url ? <a href={url} target="_blank" rel="noreferrer"><strong>{trade.name}</strong></a> : <strong>{trade.name}</strong>}<small>{trade.nseCode || trade.bseCode} · {trade.horizon.toUpperCase()} · score {trade.rankingScore.toFixed(1)}</small><small className="paper-review-date">Review due {reviewDate(trade.openedAt, trade.horizon).date}</small></td>
                    <td><b>{trade.quantity} × {money(trade.entryPrice)}</b><small>{trade.openedAt} · {money(trade.entryPrice * trade.quantity)}</small></td>
                    <td><b className="positive">{money(trade.targetPrice)}</b><small>Target</small><b className="negative">{money(trade.stopPrice)}</b><small>Stop</small></td>
                    <td><b>{money(trade.currentPrice)}</b><small>Last tracked close</small><b className={pnl >= 0 ? "positive" : "negative"}>{percent(tradeReturn(trade))} · {money(pnl)}</b></td>
                    <td><span className={`paper-status ${trade.status}`}>{statusLabel(trade.status)}</span><small>{trade.outcomeAt || (trade.lastCheckedAt ? `Checked ${new Date(trade.lastCheckedAt).toLocaleDateString("en-IN")}` : "Not refreshed yet")}</small></td>
                    <td>{trade.status === "open" ? <button onClick={() => closeTrade(trade.id)}>Close at tracked price</button> : <button onClick={() => reopenTrade(trade.id)}>Reopen</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="paper-empty"><strong>No paper positions yet</strong><p>Generate rankings and use “Simulate buy” beside a stock. This tracker never connects to order placement.</p></div>
      )}

      <p className="paper-disclaimer">Simulation only. No broker order is created. If a daily candle touches both target and stop, the result is marked “Same-day review” because daily data cannot reveal which happened first.</p>

      {candidate && (
        <div className="paper-modal-backdrop" role="presentation" onMouseDown={onCloseCandidate}>
          <section className="paper-modal" role="dialog" aria-modal="true" aria-labelledby="paper-buy-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="paper-modal-heading">
              <div><p className="eyebrow">SIMULATED BUY · NO REAL ORDER</p><h2 id="paper-buy-title">{candidate.name}</h2><span>{candidate.nseCode || candidate.bseCode} · {candidate.horizon.toUpperCase()} ranking</span></div>
              <button onClick={onCloseCandidate} aria-label="Close simulated buy">×</button>
            </div>
            <div className="paper-form-grid">
              <label><span>Paper-buy date</span><input type="date" value={openedAt} max={today()} onChange={(event) => setOpenedAt(event.target.value)} /></label>
              <label><span>Quantity</span><input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
              <label><span>Entry price</span><input type="number" min="0.01" step="0.01" value={entryPrice} onChange={(event) => setEntryPrice(event.target.value)} /></label>
              <label><span>Your target price</span><input type="number" min="0.01" step="0.01" value={targetPrice} onChange={(event) => setTargetPrice(event.target.value)} /></label>
              <label><span>Stop price · maximum 10% fall</span><input type="number" min="0.01" step="0.01" value={stopPrice} onChange={(event) => setStopPrice(event.target.value)} /></label>
            </div>
            <div className="paper-form-summary">
              <span>Paper investment <b>{money((Number(entryPrice) || 0) * (Number(quantity) || 0))}</b></span>
              <span>Target return <b>{Number(entryPrice) > 0 ? percent(((Number(targetPrice) / Number(entryPrice)) - 1) * 100) : "—"}</b></span>
              <span>Stop risk <b>{Number(entryPrice) > 0 ? percent(((Number(stopPrice) / Number(entryPrice)) - 1) * 100) : "—"}</b></span>
            </div>
            <p className="paper-form-note">The default target illustrates a 2:1 reward-to-risk ratio. A review reminder will be scheduled for {reviewDate(openedAt, candidate.horizon).date}.</p>
            {formError && <div className="paper-form-error">{formError}</div>}
            <button className="paper-confirm" onClick={() => void addTrade()}>Save simulated buy →</button>
          </section>
        </div>
      )}
    </section>
  );
}
