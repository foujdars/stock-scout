"use client";

import { useEffect, useMemo, useState } from "react";

type Stock = {
  ticker: string;
  name: string;
  market: "NASDAQ" | "NYSE" | "NSE";
  sector: string;
  price: number;
  currency: "$" | "₹";
  change: number;
  marketCap: string;
  pe: number;
  dividend: number;
  score: number;
  note: string;
  spark: number[];
  color: string;
};

const stocks: Stock[] = [
  { ticker: "NVDA", name: "NVIDIA", market: "NASDAQ", sector: "Technology", price: 182.14, currency: "$", change: 2.84, marketCap: "4.44T", pe: 52.1, dividend: 0.02, score: 94, note: "AI infrastructure leader with exceptional revenue momentum.", spark: [26, 32, 29, 42, 48, 44, 58, 65, 61, 73, 82, 88], color: "#9bf00b" },
  { ticker: "MSFT", name: "Microsoft", market: "NASDAQ", sector: "Technology", price: 547.82, currency: "$", change: 1.16, marketCap: "4.07T", pe: 38.7, dividend: 0.62, score: 91, note: "Durable cloud growth and expanding AI monetization.", spark: [38, 35, 41, 45, 52, 49, 56, 62, 58, 66, 71, 75], color: "#62d8ff" },
  { ticker: "AMZN", name: "Amazon", market: "NASDAQ", sector: "Consumer", price: 232.41, currency: "$", change: -0.48, marketCap: "2.49T", pe: 35.2, dividend: 0, score: 88, note: "Cloud acceleration offsets a measured retail outlook.", spark: [46, 50, 55, 52, 62, 68, 64, 72, 70, 66, 61, 58], color: "#ffb26b" },
  { ticker: "GOOGL", name: "Alphabet", market: "NASDAQ", sector: "Communication", price: 211.68, currency: "$", change: 1.72, marketCap: "2.55T", pe: 27.4, dividend: 0.39, score: 90, note: "Strong cash generation at a reasonable mega-cap multiple.", spark: [34, 39, 37, 46, 44, 53, 61, 58, 69, 72, 77, 84], color: "#ff6b7a" },
  { ticker: "JPM", name: "JPMorgan Chase", market: "NYSE", sector: "Financials", price: 301.36, currency: "$", change: 0.64, marketCap: "828B", pe: 15.8, dividend: 1.86, score: 86, note: "Best-in-class bank with resilient earnings quality.", spark: [44, 40, 45, 50, 48, 56, 53, 62, 68, 65, 72, 76], color: "#b79cff" },
  { ticker: "LLY", name: "Eli Lilly", market: "NYSE", sector: "Healthcare", price: 779.23, currency: "$", change: -1.24, marketCap: "738B", pe: 43.9, dividend: 0.75, score: 82, note: "Category-leading pipeline, balanced by a premium valuation.", spark: [74, 70, 65, 68, 61, 58, 63, 56, 52, 55, 49, 46], color: "#ffcd4a" },
  { ticker: "V", name: "Visa", market: "NYSE", sector: "Financials", price: 349.52, currency: "$", change: 0.92, marketCap: "680B", pe: 31.2, dividend: 0.68, score: 89, note: "High-margin compounder supported by global payments growth.", spark: [30, 34, 42, 39, 47, 52, 57, 55, 63, 68, 72, 79], color: "#7ee2b8" },
  { ticker: "RELIANCE", name: "Reliance Industries", market: "NSE", sector: "Energy", price: 1496.2, currency: "₹", change: 1.38, marketCap: "20.3L Cr", pe: 25.6, dividend: 0.37, score: 87, note: "Diversified cash flows with optionality across retail and digital.", spark: [41, 46, 43, 50, 55, 52, 60, 67, 64, 72, 78, 82], color: "#6dc7ff" },
  { ticker: "HDFCBANK", name: "HDFC Bank", market: "NSE", sector: "Financials", price: 2047.7, currency: "₹", change: -0.34, marketCap: "15.7L Cr", pe: 21.3, dividend: 1.05, score: 85, note: "Deposit franchise remains the key long-term advantage.", spark: [67, 63, 66, 61, 58, 62, 59, 55, 57, 52, 54, 50], color: "#8b9dff" },
  { ticker: "TCS", name: "Tata Consultancy Services", market: "NSE", sector: "Technology", price: 3184.6, currency: "₹", change: 2.12, marketCap: "11.5L Cr", pe: 24.7, dividend: 1.88, score: 89, note: "Cash-rich IT leader showing early demand stabilization.", spark: [35, 38, 44, 41, 49, 55, 58, 63, 60, 69, 76, 84], color: "#ff8a65" },
  { ticker: "BHARTIARTL", name: "Bharti Airtel", market: "NSE", sector: "Communication", price: 1946.4, currency: "₹", change: 0.78, marketCap: "11.1L Cr", pe: 34.5, dividend: 0.81, score: 88, note: "Pricing power and improving returns support the re-rating.", spark: [42, 47, 45, 53, 58, 63, 61, 68, 72, 70, 78, 81], color: "#ff7396" },
  { ticker: "SUNPHARMA", name: "Sun Pharmaceutical", market: "NSE", sector: "Healthcare", price: 1668.1, currency: "₹", change: -0.82, marketCap: "4.0L Cr", pe: 36.1, dividend: 0.93, score: 80, note: "Specialty portfolio is growing, though near-term momentum cooled.", spark: [76, 72, 68, 70, 64, 59, 62, 57, 54, 58, 51, 47], color: "#ffd166" },
];

const filters = ["All", "Technology", "Financials", "Healthcare", "Consumer", "Energy"];

function formatPrice(stock: Stock) {
  return `${stock.currency}${stock.price.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function Sparkline({ stock }: { stock: Stock }) {
  const min = Math.min(...stock.spark);
  const max = Math.max(...stock.spark);
  return (
    <div className="spark" aria-label={`${stock.ticker} 12-session price trend`}>
      {stock.spark.slice(1).map((point, index) => {
        const previous = stock.spark[index];
        const rise = point >= previous;
        const height = 8 + ((Math.abs(point - previous) + point - min) / (max - min + 1)) * 19;
        return (
          <span
            key={`${stock.ticker}-${index}`}
            style={{
              height: `${height}px`,
              background: rise ? stock.color : "#e47b80",
              opacity: 0.58 + index * 0.035,
            }}
          />
        );
      })}
    </div>
  );
}

export default function Home() {
  const [query, setQuery] = useState("");
  const [sector, setSector] = useState("All");
  const [market, setMarket] = useState("All markets");
  const [view, setView] = useState<"discover" | "watchlist">("discover");
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [selected, setSelected] = useState<Stock | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("signalist-watchlist");
    setWatchlist(saved ? JSON.parse(saved) : ["NVDA", "TCS", "JPM"]);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) {
      window.localStorage.setItem("signalist-watchlist", JSON.stringify(watchlist));
    }
  }, [watchlist, hydrated]);

  const visibleStocks = useMemo(() => {
    return stocks.filter((stock) => {
      const matchesSearch = `${stock.ticker} ${stock.name}`.toLowerCase().includes(query.toLowerCase());
      const matchesSector = sector === "All" || stock.sector === sector;
      const matchesMarket = market === "All markets" || stock.market === market;
      const matchesView = view === "discover" || watchlist.includes(stock.ticker);
      return matchesSearch && matchesSector && matchesMarket && matchesView;
    });
  }, [query, sector, market, view, watchlist]);

  const trackedStocks = stocks.filter((stock) => watchlist.includes(stock.ticker));
  const avgChange = trackedStocks.length
    ? trackedStocks.reduce((sum, stock) => sum + stock.change, 0) / trackedStocks.length
    : 0;
  const leader = [...trackedStocks].sort((a, b) => b.change - a.change)[0];

  function toggleWatchlist(ticker: string) {
    setWatchlist((current) =>
      current.includes(ticker)
        ? current.filter((item) => item !== ticker)
        : [...current, ticker]
    );
  }

  return (
    <main>
      <header className="site-header">
        <button className="brand" onClick={() => setView("discover")} aria-label="Signalist home">
          <span className="brand-mark"><i /><i /><i /></span>
          <span>SIGNALIST</span>
        </button>
        <nav aria-label="Primary navigation">
          <button className={view === "discover" ? "active" : ""} onClick={() => setView("discover")}>Discover</button>
          <button className={view === "watchlist" ? "active" : ""} onClick={() => setView("watchlist")}>
            Watchlist <span className="nav-count">{watchlist.length}</span>
          </button>
        </nav>
        <div className="market-status"><span /> Markets open</div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">STOCK DISCOVERY, SIMPLIFIED</p>
          <h1>Find conviction.<br /><em>Track the signal.</em></h1>
          <p className="hero-sub">
            Search global leaders, compare the fundamentals that matter,
            and keep your highest-conviction ideas in one focused watchlist.
          </p>
          <label className="search-box">
            <span aria-hidden="true">⌕</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search ticker or company…"
              aria-label="Search ticker or company"
            />
            <kbd>⌘ K</kbd>
          </label>
        </div>

        <aside className="pulse-card" aria-label="Watchlist pulse">
          <div className="pulse-top">
            <span>YOUR PULSE</span>
            <span className="live-dot">LIVE</span>
          </div>
          <div className="pulse-number">
            <strong className={avgChange >= 0 ? "positive" : "negative"}>
              {avgChange >= 0 ? "+" : ""}{avgChange.toFixed(2)}%
            </strong>
            <span>average move today</span>
          </div>
          <div className="pulse-line">
            {[24, 34, 31, 42, 39, 53, 49, 62, 58, 72, 69, 83, 79, 91].map((value, index) => (
              <i key={index} style={{ height: `${value}%` }} />
            ))}
          </div>
          <div className="pulse-bottom">
            <span>{watchlist.length} stocks tracked</span>
            <span>{leader ? `${leader.ticker} leads` : "Build your list"}</span>
          </div>
        </aside>
      </section>

      <section className="explorer">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{view === "discover" ? "MARKET SCOUT" : "YOUR SHORTLIST"}</p>
            <h2>{view === "discover" ? "Stocks worth a closer look" : "Your watchlist"}</h2>
          </div>
          <span className="results-count">{visibleStocks.length} companies</span>
        </div>

        <div className="filters">
          <div className="filter-scroll" aria-label="Filter by sector">
            {filters.map((filter) => (
              <button
                key={filter}
                className={sector === filter ? "selected" : ""}
                onClick={() => setSector(filter)}
              >
                {filter}
              </button>
            ))}
          </div>
          <select value={market} onChange={(event) => setMarket(event.target.value)} aria-label="Filter by market">
            <option>All markets</option>
            <option>NASDAQ</option>
            <option>NYSE</option>
            <option>NSE</option>
          </select>
        </div>

        <div className="stock-table">
          <div className="table-head">
            <span>Company</span><span>Last price</span><span>1D move</span><span>Signal</span><span>Trend</span><span />
          </div>
          {visibleStocks.map((stock, index) => {
            const tracked = watchlist.includes(stock.ticker);
            return (
              <article
                className="stock-row"
                key={stock.ticker}
                style={{ "--row-delay": `${index * 35}ms` } as React.CSSProperties}
              >
                <button className="company" onClick={() => setSelected(stock)} aria-label={`View ${stock.name} details`}>
                  <span className="ticker-icon" style={{ background: stock.color }}>{stock.ticker.slice(0, 2)}</span>
                  <span><strong>{stock.ticker}</strong><small>{stock.name} · {stock.market}</small></span>
                </button>
                <button className="price" onClick={() => setSelected(stock)}>{formatPrice(stock)}<small>{stock.marketCap} cap</small></button>
                <span className={stock.change >= 0 ? "change positive" : "change negative"}>
                  {stock.change >= 0 ? "↗" : "↘"} {Math.abs(stock.change).toFixed(2)}%
                </span>
                <span className="score"><b>{stock.score}</b><i><span style={{ width: `${stock.score}%` }} /></i></span>
                <Sparkline stock={stock} />
                <button
                  className={`track-button ${tracked ? "tracked" : ""}`}
                  onClick={() => toggleWatchlist(stock.ticker)}
                  aria-label={tracked ? `Remove ${stock.ticker} from watchlist` : `Add ${stock.ticker} to watchlist`}
                  aria-pressed={tracked}
                >
                  {tracked ? "✓" : "+"}
                </button>
              </article>
            );
          })}
          {!visibleStocks.length && (
            <div className="empty-state">
              <span>⌕</span>
              <h3>No matching signals</h3>
              <p>Try another ticker, market, or sector.</p>
              <button onClick={() => { setQuery(""); setSector("All"); setMarket("All markets"); }}>Reset filters</button>
            </div>
          )}
        </div>

        <p className="disclaimer">
          Prices are illustrative and may be delayed. Signal scores combine growth,
          quality, valuation, and price momentum for research—not investment advice.
        </p>
      </section>

      {selected && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => setSelected(null)}>
          <aside className="detail-drawer" role="dialog" aria-modal="true" aria-labelledby="detail-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="drawer-header">
              <div className="drawer-company">
                <span className="ticker-icon large" style={{ background: selected.color }}>{selected.ticker.slice(0, 2)}</span>
                <div><p>{selected.market} · {selected.sector}</p><h2 id="detail-title">{selected.name}</h2></div>
              </div>
              <button className="close-button" onClick={() => setSelected(null)} aria-label="Close details">×</button>
            </div>
            <div className="drawer-price">
              <strong>{formatPrice(selected)}</strong>
              <span className={selected.change >= 0 ? "positive" : "negative"}>
                {selected.change >= 0 ? "+" : ""}{selected.change.toFixed(2)}% today
              </span>
            </div>
            <div className="large-chart">
              {selected.spark.map((point, index) => (
                <i key={index} style={{ height: `${point}%`, background: selected.color }} />
              ))}
            </div>
            <div className="thesis">
              <span>THE QUICK TAKE</span>
              <p>{selected.note}</p>
            </div>
            <div className="metrics">
              <div><span>Signal score</span><strong>{selected.score}<small>/100</small></strong></div>
              <div><span>Market cap</span><strong>{selected.marketCap}</strong></div>
              <div><span>P/E ratio</span><strong>{selected.pe.toFixed(1)}×</strong></div>
              <div><span>Dividend yield</span><strong>{selected.dividend.toFixed(2)}%</strong></div>
            </div>
            <button className={`drawer-track ${watchlist.includes(selected.ticker) ? "tracked" : ""}`} onClick={() => toggleWatchlist(selected.ticker)}>
              {watchlist.includes(selected.ticker) ? "✓ Added to watchlist" : "+ Add to watchlist"}
            </button>
          </aside>
        </div>
      )}
    </main>
  );
}
