# QC Inspector Assistant — standalone web version

This folder is a self-contained copy of the QC Inspector Assistant
prototype that can be hosted on any static host (it is what a Vercel
project would deploy).

It is the same app as the Muse Space version — same design, same
checklist template, same standard AQL table (ISO 2859-1 / ANSI/ASQ Z1.4,
General Inspection Level II) — with one difference: instead of the Space's
shared server storage, each visitor's inspection jobs and checklist items
are saved in their own browser (localStorage), and evidence photos are
saved in the browser's IndexedDB as data URLs. That makes it safe to share
publicly for testing and feedback: nobody can see anyone else's data, and
the app makes no network calls.

Two clearly-marked DEMO jobs with fictional placeholder data are seeded
the first time the app opens with an empty job list, so the prototype can
be tried immediately.

## Develop

```sh
bun install
bun run dev
```

## Build

```sh
bun run build   # type-checks, then outputs dist/
```

## Vercel

Point a Vercel project at this folder:

- Root Directory: `standalone`
- Framework Preset: Vite
