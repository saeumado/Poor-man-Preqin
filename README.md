# Preqin GP / LP Dashboard

Local analytics dashboard for `GP.xlsx` and `LP.xlsx`, built with Next.js and a Python ETL pipeline that creates cleaned Parquet outputs plus a DuckDB database.

## Stack

- Next.js + TypeScript
- Tailwind CSS
- Recharts
- TanStack Table
- DuckDB
- Python ETL with pandas

## Project structure

- `app`: Next.js routes and API endpoints
- `components`: overview, explorer, and matchmaker UI
- `etl`: Excel ingestion, cleaning, CSV export, Parquet export, and DuckDB loading
- `data/raw`: source Excel files
- `data/processed`: generated Parquet, DuckDB, metadata, and filter options

## Commands

```bash
npm install
"C:\Users\steve\AppData\Local\Programs\Python\Python312\python.exe" -m pip install -r requirements.txt
npm run data:build
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Passcode protection

Set `SITE_PASSCODE` in your local environment before running the app, and set
the same variable in Vercel for production. When configured, the dashboard UI
and app API routes require the shared passcode.

## V2 Matchmaker

V2 adds a `Matchmaker` page that ranks LP firms for a selected GP using a simple server-side scoring model based on canonical cleaned fields only.

Current MVP weights:

- Geography overlap: `35`
- Asset-class overlap: `25`
- Strategy overlap: `20`
- Investor profile compatibility: `10`
- First-time / first-close compatibility: `10`

The Matchmaker page includes:

- GP search and selection
- ranked LP matches
- score breakdowns
- plain-English reasons
- top LP contacts where available
- CSV export for the current GP match list

To run tests:

```bash
npm run test
```

## Data refresh

1. Replace `data/raw/GP.xlsx` and `data/raw/LP.xlsx`.
2. Run `npm run data:build`.
3. Restart `npm run dev` if the app is already running.

## Notes

- Processed outputs are written to:
  - `data/processed/preqin.duckdb`
  - `data/processed/*.parquet`
  - `data/processed/data-dictionary.md`
  - `data/processed/filter-options.json`
