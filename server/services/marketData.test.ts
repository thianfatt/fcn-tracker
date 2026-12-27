import { describe, expect, it, vi } from 'vitest';
import { MarketDataService } from './marketData.ts';

describe('MarketDataService', () => {
  it('parses Yahoo Finance chart payload and caches results', async () => {
    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  symbol: 'NVDA',
                  currency: 'USD',
                  exchangeName: 'NMS',
                  shortName: 'NVIDIA Corporation',
                  regularMarketPrice: 138.5,
                  chartPreviousClose: 135.0,
                  regularMarketTime: 1735000000,
                },
              },
            ],
            error: null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const service = new MarketDataService({
      fetchFn: mockFetch as unknown as typeof fetch,
      cacheTtlMs: 60_000,
      requestDelayMs: 0,
      retryBaseDelayMs: 0,
    });

    const first = await service.getQuotes(['nvda']);
    expect(first.NVDA.price).toBe(138.5);
    expect(first.NVDA.previousClose).toBe(135);
    expect(first.NVDA.change).toBe(3.5);
    expect(first.NVDA.changePercent).toBeCloseTo(2.59, 2);
    expect(first.NVDA.shortName).toBe('NVIDIA Corporation');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Second call hits cache
    const second = await service.getQuotes(['NVDA']);
    expect(second.NVDA.price).toBe(138.5);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Force refresh bypasses cache
    await service.getQuotes(['NVDA'], true);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('retries HTTP 429 rate-limit responses and fails over between query1 and query2', async () => {
    let calls = 0;
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (url: string | URL) => {
      calls += 1;
      calledUrls.push(String(url));
      if (calls === 1) {
        return new Response('Too Many Requests', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  symbol: 'GOOGL',
                  regularMarketPrice: 292.13,
                  chartPreviousClose: 289.0,
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    });

    const service = new MarketDataService({
      fetchFn: mockFetch as unknown as typeof fetch,
      requestDelayMs: 0,
      retryBaseDelayMs: 0,
      maxRetries: 2,
    });

    const quotes = await service.getQuotes(['GOOGL']);
    expect(quotes.GOOGL.price).toBe(292.13);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(calledUrls[0]).toContain('query1.finance.yahoo.com');
    expect(calledUrls[1]).toContain('query2.finance.yahoo.com');
  });

  it('handles HTTP 404 invalid tickers gracefully without crashing batch', async () => {
    const mockFetch = vi.fn(async (url: string | URL) => {
      if (String(url).includes('BADTICKER')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          chart: {
            result: [
              {
                meta: {
                  symbol: 'D05.SI',
                  regularMarketPrice: 42.1,
                  chartPreviousClose: 41.5,
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    });

    const service = new MarketDataService({
      fetchFn: mockFetch as unknown as typeof fetch,
      requestDelayMs: 0,
      retryBaseDelayMs: 0,
    });

    const quotes = await service.getQuotes(['D05.SI', 'BADTICKER']);
    expect(quotes['D05.SI'].price).toBe(42.1);
    expect(quotes.BADTICKER.price).toBeNull();
    expect(quotes.BADTICKER.error).toContain('404');
  });
});
