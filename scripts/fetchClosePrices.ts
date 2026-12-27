import fs from 'node:fs/promises';
import path from 'node:path';
import type { StockQuote } from '../shared/types.ts';
import { MarketDataService } from '../server/services/marketData.ts';

interface TickersFile {
  tickers: string[];
}

interface PricesSnapshot {
  updatedAt: string;
  source: string;
  quotes: Record<string, StockQuote>;
}

async function readExistingPrices(filePath: string): Promise<Record<string, StockQuote>> {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PricesSnapshot>;
    return parsed.quotes && typeof parsed.quotes === 'object' ? parsed.quotes : {};
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const tickersPath = path.join(rootDir, 'tickers.json');
  const outputPath = path.join(rootDir, 'public', 'prices.json');

  const rawTickers = await fs.readFile(tickersPath, 'utf-8');
  const parsed = JSON.parse(rawTickers) as TickersFile;
  const tickers = Array.isArray(parsed.tickers)
    ? Array.from(new Set(parsed.tickers.map((t) => String(t).trim().toUpperCase()).filter(Boolean)))
    : [];

  if (tickers.length === 0) {
    throw new Error('tickers.json does not contain any ticker symbols.');
  }

  console.log(`Fetching market close prices for ${tickers.length} tickers...`);

  const previousQuotes = await readExistingPrices(outputPath);
  const service = new MarketDataService({
    requestDelayMs: 250,
    retryBaseDelayMs: 600,
    maxRetries: 3,
    timeoutMs: 8_000,
  });

  const fetched = await service.getQuotes(tickers, true);
  const mergedQuotes: Record<string, StockQuote> = {};
  let successCount = 0;
  let fallbackCount = 0;

  for (const ticker of tickers) {
    const fresh = fetched[ticker];
    if (fresh && fresh.price !== null) {
      mergedQuotes[ticker] = fresh;
      successCount += 1;
      console.log(`  ✓ ${ticker}: ${fresh.price} (${fresh.changePercent != null ? `${fresh.changePercent >= 0 ? '+' : ''}${fresh.changePercent}%` : 'n/a'})`);
    } else if (previousQuotes[ticker] && previousQuotes[ticker].price !== null) {
      mergedQuotes[ticker] = previousQuotes[ticker];
      fallbackCount += 1;
      console.warn(`  ! ${ticker}: fetch failed (${fresh?.error ?? 'unknown'}), kept previous price ${previousQuotes[ticker].price}`);
    } else {
      mergedQuotes[ticker] = fresh ?? {
        ticker,
        price: null,
        previousClose: null,
        change: null,
        changePercent: null,
        fetchedAt: new Date().toISOString(),
        error: 'Unavailable',
      };
      console.warn(`  ✗ ${ticker}: unavailable (${fresh?.error ?? 'unknown'})`);
    }
  }

  const snapshot: PricesSnapshot = {
    updatedAt: new Date().toISOString(),
    source: 'Yahoo Finance (Market Close)',
    quotes: mergedQuotes,
  };

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf-8');
  console.log(
    `Saved ${outputPath} (${successCount} fresh, ${fallbackCount} carried over, ${tickers.length - successCount - fallbackCount} unavailable).`
  );
}

main().catch((err) => {
  console.error('Failed to fetch close prices:', err);
  process.exit(1);
});
