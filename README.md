# FCN Tracker — Fixed Coupon Note Portfolio & Alerts

An installable **Android PWA** and local web application for tracking Fixed Coupon Notes (FCNs), monitoring underlying stock **Strike** and **Knock-Out** barriers, and receiving in-app & browser notifications on monthly coupon distribution dates.

## Features

- **Multi-Stock FCN Tracking**: Track notional, currency (`USD`, `SGD`, `HKD`, `EUR`, `GBP`, `AUD`, `JPY`), issuer/ISIN, annualized coupon rate, monthly coupon amount, non-call period, and multiple underlying stocks per note (preserving 4-decimal strike precision).
- **Daily Market Close Prices (GitHub Pages PWA Mode)** & **Live Quotes (Local Mode)**:
  - **GitHub Pages + GitHub Actions (100% Free, Zero Backend)**: A scheduled GitHub Action fetches daily market close prices after US market close (`22:00 UTC` Mon–Fri / `6:00 AM SGT` Tue–Sat) from Yahoo Finance into `public/prices.json` and redeploys the static Android PWA.
  - **Privacy-First On-Device Storage**: No personal FCN terms, strikes, or notionals are stored in the public repo. Your FCN portfolio lives privately on your phone (`localStorage`) with 1-tap JSON Export/Import backup.
  - **Inline Manual Price Override**: Override any stock's price manually for offline checks or new tickers not yet listed in `tickers.json`.
- **Barrier & Worst-Of Evaluation**:
  - Per-stock **Above Knock-Out**, **In Range**, and **Below Strike** status badges with aligned visual Strike-to-KO gauge bars.
  - Note-level **Autocall Ready** (all stocks ≥ KO) and **Below Strike** (any stock < Strike) indicators highlighting the Worst-Of stock.
- **12-Month Coupon Schedule & Notifications**:
  - Tracks exact observation dates and interest payment dates across all 12 months.
  - Cross-portfolio 12-Month Coupon Calendar view.
  - In-app alert banner + Notification Center + native **Browser Notification API** alerts on coupon distribution dates.

---

## Deploying to GitHub Pages & Installing on Android

1. Push this repository to a **public GitHub repository** (note: `data/` is gitignored so your personal FCN data is never committed).
2. In your GitHub repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The included workflow [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) runs automatically on every push to `main` and every weekday at **6:00 AM SGT** (`22:00 UTC` Mon–Fri) to fetch daily close prices for all tickers in [`tickers.json`](tickers.json) and deploy your PWA.
4. Open your GitHub Pages URL (`https://<your-username>.github.io/<repo-name>/`) in **Chrome on Android**, tap **Install App** (or Chrome menu → **Add to Home screen**), and tap **Import Portfolio JSON** to load your private FCN backup onto your phone.

### Adding New Stock Tickers Later
Edit [`tickers.json`](tickers.json) right in GitHub's web editor to add any Yahoo Finance ticker (e.g., `AAPL`, `0700.HK`, `D05.SI`), commit to `main`, and GitHub Actions will fetch its close price and redeploy within ~1 minute.

---

## Running Locally

```bash
npm install
npm run dev
```

- Frontend: `http://localhost:5173`
- API Server: `http://127.0.0.1:3001`

### Other Useful Scripts

```bash
npm run fetch-prices   # Fetch latest daily close prices into public/prices.json
npm run build:pages    # Build static Android PWA for GitHub Pages
npm run build          # Build standard local Express bundle
npm start              # Run local Express server on port 3001
npm test               # Run Vitest test suite
```
