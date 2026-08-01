type UpstoxCandle = [string, number, number, number, number, number, number?];

const allowedRanges = new Set(["1y", "3y", "5y"]);

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const instrumentKey = url.searchParams.get("instrumentKey")?.trim() ?? "";
  const range = url.searchParams.get("range")?.toLowerCase() ?? "1y";
  const authorization = request.headers.get("authorization") ?? "";

  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return Response.json({ error: "Paste a valid Upstox access token first." }, { status: 401 });
  }
  if (!/^(NSE_EQ|BSE_EQ)\|[A-Z0-9]+$/i.test(instrumentKey)) {
    return Response.json({ error: "A valid NSE or BSE equity instrument key is required." }, { status: 400 });
  }
  if (!allowedRanges.has(range)) {
    return Response.json({ error: "Range must be 1y, 3y or 5y." }, { status: 400 });
  }

  const years = Number(range[0]);
  const toDate = new Date();
  const fromDate = new Date(toDate);
  fromDate.setUTCFullYear(fromDate.getUTCFullYear() - years);

  const endpoint =
    `https://api.upstox.com/v3/historical-candle/` +
    `${encodeURIComponent(instrumentKey)}/days/1/${formatDate(toDate)}/${formatDate(fromDate)}`;

  try {
    const response = await fetch(endpoint, {
      headers: {
        Accept: "application/json",
        Authorization: authorization,
      },
      cache: "no-store",
    });
    const payload = (await response.json()) as {
      status?: string;
      data?: { candles?: UpstoxCandle[] };
      errors?: Array<{ message?: string }>;
      message?: string;
    };

    if (!response.ok) {
      const message = payload.errors?.[0]?.message || payload.message || "Upstox rejected the chart request.";
      return Response.json({ error: message }, { status: response.status });
    }

    const candles = (payload.data?.candles ?? [])
      .map(([timestamp, open, high, low, close, volume]) => ({
        timestamp,
        open,
        high,
        low,
        close,
        volume,
      }))
      .sort((left, right) => left.timestamp.localeCompare(right.timestamp));

    return Response.json({ instrumentKey, range, candles });
  } catch {
    return Response.json(
      { error: "Could not reach Upstox. Check the internet connection and try again." },
      { status: 502 },
    );
  }
}
