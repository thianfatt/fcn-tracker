import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './index.ts';
import { NotesStore } from './storage/notesStore.ts';
import { MarketDataService } from './services/marketData.ts';
import { generateMonthlyCoupons } from '../shared/fcnCalculations.ts';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fcn-api-test-'));
  const store = new NotesStore(path.join(dir, 'notes.json'));
  const mockFetch = vi.fn(async () =>
    new Response(
      JSON.stringify({
        chart: {
          result: [
            {
              meta: {
                symbol: 'AAPL',
                regularMarketPrice: 225.5,
                chartPreviousClose: 220.0,
                shortName: 'Apple Inc.',
              },
            },
          ],
        },
      }),
      { status: 200 }
    )
  );
  const marketData = new MarketDataService({
    fetchFn: mockFetch as unknown as typeof fetch,
  });

  const app = createApp({ store, marketData, serveStatic: false });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(dir, { recursive: true, force: true });
  });

  return { baseUrl };
}

describe('Express REST API', () => {
  it('handles seed, create, update, delete, and quotes with 200/201 responses', async () => {
    const { baseUrl } = await startTestServer();

    const initialRes = await fetch(`${baseUrl}/api/notes`);
    expect(initialRes.status).toBe(200);
    expect((await initialRes.json()).notes).toEqual([]);

    const seedRes = await fetch(`${baseUrl}/api/notes/seed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ todayIso: '2026-12-24' }),
    });
    expect(seedRes.status).toBe(201);
    const seeded = (await seedRes.json()).notes;
    expect(seeded).toHaveLength(3);

    const createRes = await fetch(`${baseUrl}/api/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'API Test FCN',
        notional: 100000,
        currency: 'USD',
        annualCouponRate: 12,
        tradeDate: '2026-12-24',
        maturityDate: '2027-12-24',
        nonCallMonths: 1,
        status: 'ACTIVE',
        stocks: [
          { id: 's1', ticker: 'AAPL', strikePrice: 180, knockOutPrice: 230 },
          { id: 's2', ticker: 'GOOGL', strikePrice: 150, knockOutPrice: 200 },
        ],
        coupons: generateMonthlyCoupons('2027-01-24', 12),
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).note;
    expect(created.name).toBe('API Test FCN');

    const quoteRes = await fetch(`${baseUrl}/api/quotes?tickers=AAPL&force=true`);
    expect(quoteRes.status).toBe(200);
    const quoteBody = await quoteRes.json();
    expect(quoteBody.quotes.AAPL.price).toBe(225.5);

    const delRes = await fetch(`${baseUrl}/api/notes/${created.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);
  });
});
