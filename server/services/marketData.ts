import type { StockQuote } from '../../shared/types.ts';

interface CacheEntry {
  quote: StockQuote;
  expiresAt: number;
}

interface YahooChartMeta {
  symbol?: string;
  currency?: string;
  exchangeName?: string;
  shortName?: string;
  longName?: string;
  regularMarketPrice?: number;
  chartPreviousClose?: number;
  previousClose?: number;
  regularMarketTime?: number;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: YahooChartMeta;
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
        }>;
      };
    }> | null;
    error?: {
      code?: string;
      description?: string;
    } | null;
  };
}

export interface MarketDataServiceOptions {
  cacheTtlMs?: number;
  timeoutMs?: number;
  requestDelayMs?: number;
  retryBaseDelayMs?: number;
  maxRetries?: number;
  fetchFn?: typeof fetch;
}

const YAHOO_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'] as const;

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MarketDataService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<StockQuote>>();
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private readonly requestDelayMs: number;
  private readonly retryBaseDelayMs: number;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private hostCursor = 0;

  constructor(options: MarketDataServiceOptions = {}) {
    this.cacheTtlMs = options.cacheTtlMs ?? 120_000;
    this.timeoutMs = options.timeoutMs ?? 6_000;
    this.requestDelayMs = options.requestDelayMs ?? 150;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 450;
    this.maxRetries = options.maxRetries ?? 2;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async getQuotes(
    rawTickers: string[],
    forceRefresh: boolean = false
  ): Promise<Record<string, StockQuote>> {
    const uniqueTickers = Array.from(
      new Set(
        rawTickers
          .map((t) => t.trim().toUpperCase())
          .filter((t) => t.length > 0 && t.length <= 20)
      )
    );

    const results: Record<string, StockQuote> = {};
    const toFetch: string[] = [];
    const now = Date.now();

    for (const ticker of uniqueTickers) {
      const cached = this.cache.get(ticker);
      if (!forceRefresh && cached && cached.expiresAt > now) {
        results[ticker] = cached.quote;
      } else {
        toFetch.push(ticker);
      }
    }

    // Pace requests sequentially to avoid Yahoo Finance HTTP 429 burst rate-limiting
    for (let i = 0; i < toFetch.length; i++) {
      const ticker = toFetch[i];
      const existingPromise = this.inFlight.get(ticker);

      if (existingPromise) {
        results[ticker] = await existingPromise;
        continue;
      }

      if (i > 0) {
        await sleep(this.requestDelayMs);
      }

      const fetchPromise = this.fetchSingleTickerWithRetry(ticker);
      this.inFlight.set(ticker, fetchPromise);

      try {
        const quote = await fetchPromise;
        if (quote.price !== null) {
          this.cache.set(quote.ticker, {
            quote,
            expiresAt: Date.now() + this.cacheTtlMs,
          });
          results[quote.ticker] = quote;
        } else {
          // Fall back to stale cached price if available on temporary rate-limit/network error
          const stale = this.cache.get(ticker);
          results[ticker] = stale ? stale.quote : quote;
        }
      } finally {
        this.inFlight.delete(ticker);
      }
    }

    return results;
  }

  private async fetchSingleTickerWithRetry(ticker: string): Promise<StockQuote> {
    let lastQuote: StockQuote | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const host = YAHOO_HOSTS[this.hostCursor % YAHOO_HOSTS.length];
      this.hostCursor = (this.hostCursor + 1) % YAHOO_HOSTS.length;

      const { quote, retryable } = await this.fetchSingleTicker(ticker, host);
      lastQuote = quote;

      if (quote.price !== null || !retryable || attempt === this.maxRetries) {
        return quote;
      }

      const backoffMs = this.retryBaseDelayMs * Math.pow(2, attempt);
      await sleep(backoffMs);
    }

    return (
      lastQuote ?? {
        ticker,
        price: null,
        previousClose: null,
        change: null,
        changePercent: null,
        fetchedAt: new Date().toISOString(),
        error: 'Failed to fetch quote',
      }
    );
  }

  private async fetchSingleTicker(
    ticker: string,
    host: string
  ): Promise<{ quote: StockQuote; retryable: boolean }> {
    const fetchedAt = new Date().toISOString();
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
      ticker
    )}?range=5d&interval=1d`;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      let response: Response;
      try {
        response = await this.fetchFn(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        return {
          quote: {
            ticker,
            price: null,
            previousClose: null,
            change: null,
            changePercent: null,
            fetchedAt,
            error: `Yahoo Finance HTTP ${response.status}`,
          },
          retryable,
        };
      }

      const data = (await response.json()) as YahooChartResponse;
      const apiError = data.chart?.error;
      if (apiError) {
        return {
          quote: {
            ticker,
            price: null,
            previousClose: null,
            change: null,
            changePercent: null,
            fetchedAt,
            error: apiError.description || apiError.code || 'Ticker not found',
          },
          retryable: false,
        };
      }

      const result = data.chart?.result?.[0];
      const meta = result?.meta;
      if (!meta) {
        return {
          quote: {
            ticker,
            price: null,
            previousClose: null,
            change: null,
            changePercent: null,
            fetchedAt,
            error: 'No market data returned for ticker',
          },
          retryable: false,
        };
      }

      // Prefer regularMarketPrice, fallback to last non-null close
      let price: number | null =
        typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
          ? meta.regularMarketPrice
          : null;

      if (price === null) {
        const closes = result?.indicators?.quote?.[0]?.close ?? [];
        for (let i = closes.length - 1; i >= 0; i--) {
          if (typeof closes[i] === 'number' && Number.isFinite(closes[i])) {
            price = closes[i]!;
            break;
          }
        }
      }

      const previousClose =
        typeof meta.chartPreviousClose === 'number' && Number.isFinite(meta.chartPreviousClose)
          ? meta.chartPreviousClose
          : typeof meta.previousClose === 'number' && Number.isFinite(meta.previousClose)
            ? meta.previousClose
            : null;

      let change: number | null = null;
      let changePercent: number | null = null;
      if (price !== null && previousClose !== null && previousClose > 0) {
        change = Math.round((price - previousClose) * 10000) / 10000;
        changePercent = Math.round(((price - previousClose) / previousClose) * 10000) / 100;
      }

      const marketTime =
        typeof meta.regularMarketTime === 'number'
          ? new Date(meta.regularMarketTime * 1000).toISOString()
          : null;

      return {
        quote: {
          ticker,
          price,
          previousClose,
          change,
          changePercent,
          currency: meta.currency,
          shortName: meta.shortName || meta.longName,
          exchangeName: meta.exchangeName,
          marketTime,
          fetchedAt,
          error: price === null ? 'Price unavailable' : undefined,
        },
        retryable: false,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Quote request timed out'
            : err.message
          : 'Failed to fetch quote';
      return {
        quote: {
          ticker,
          price: null,
          previousClose: null,
          change: null,
          changePercent: null,
          fetchedAt,
          error: message,
        },
        retryable: true,
      };
    }
  }
}
