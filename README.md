# QC Inspector Assistant

A mobile-first web app for garment QC inspectors in Bangladesh. An inspector creates an inspection job, works through the buyer's checklist on a phone inside the factory, attaches photo evidence, gets an automatic AQL accept/reject verdict, and produces a clean, buyer-ready inspection report.

**Prototype · Build 2026-12-09**

## What it does

1. **Jobs** — Create and list inspection jobs by PO number, factory, buyer, product/style, order quantity and inspection date, with Pending / In Progress / Completed status.
2. **Checklist** — A default garment-inspection template (Workmanship, Measurement, Packing & Cartons, Labelling & Marking — 18 points) copied into every job. Each point is Pass / Fail / N-A with an optional note; items can be added or removed per job, and progress is shown per job.
3. **Photo evidence** — Attach a photo to any checklist point; photos are stored with the job and shown on the item and in the report.
4. **AQL verdict** — Standard ISO 2859-1 single sampling, General Inspection Level II: critical defects Ac 0, major AQL 2.5, minor AQL 4.0. Enter the defect counts and the app shows the sample size, the accept/reject numbers and a clear ACCEPT or REJECT verdict.
5. **Report** — A buyer-ready report per job: job details, checklist results grouped by section, photos, AQL inputs and verdict. Printable / save-as-PDF, plus a plain-text summary that can be copied.

The app ships with two clearly-marked DEMO jobs using fictional placeholder data so it can be tried immediately.

## Tech

React + TypeScript client, a small TypeScript server with SQLite (Drizzle migrations in `drizzle/`). Built as a prototype for live testing and feedback.

## Status

Prototype. No login system and no payments yet — those come after inspectors have tested the inspection workflow itself.
