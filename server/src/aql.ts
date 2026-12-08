// Standard AQL single-sampling plans — ISO 2859-1 / ANSI/ASQ Z1.4,
// General Inspection Level II. These are the published table values,
// embedded as constants so the verdict is auditable offline.
//
// Garment-industry application used here:
//   Critical defects — zero tolerance: Ac 0 / Re 1 at every sample size.
//   Major defects    — AQL 2.5 column.
//   Minor defects    — AQL 4.0 column.

export interface AqlRow {
  lotMin: number;
  lotMax: number | null; // null = and over
  sampleSize: number;
  majorAc: number;
  majorRe: number;
  minorAc: number;
  minorRe: number;
}

export const AQL_TABLE: AqlRow[] = [
  { lotMin: 2, lotMax: 8, sampleSize: 2, majorAc: 0, majorRe: 1, minorAc: 0, minorRe: 1 },
  { lotMin: 9, lotMax: 15, sampleSize: 3, majorAc: 0, majorRe: 1, minorAc: 0, minorRe: 1 },
  { lotMin: 16, lotMax: 25, sampleSize: 5, majorAc: 0, majorRe: 1, minorAc: 0, minorRe: 1 },
  { lotMin: 26, lotMax: 50, sampleSize: 8, majorAc: 0, majorRe: 1, minorAc: 1, minorRe: 2 },
  { lotMin: 51, lotMax: 90, sampleSize: 13, majorAc: 0, majorRe: 1, minorAc: 1, minorRe: 2 },
  { lotMin: 91, lotMax: 150, sampleSize: 20, majorAc: 1, majorRe: 2, minorAc: 2, minorRe: 3 },
  { lotMin: 151, lotMax: 280, sampleSize: 32, majorAc: 1, majorRe: 2, minorAc: 3, minorRe: 4 },
  { lotMin: 281, lotMax: 500, sampleSize: 50, majorAc: 2, majorRe: 3, minorAc: 5, minorRe: 6 },
  { lotMin: 501, lotMax: 1200, sampleSize: 80, majorAc: 3, majorRe: 4, minorAc: 7, minorRe: 8 },
  { lotMin: 1201, lotMax: 3200, sampleSize: 125, majorAc: 5, majorRe: 6, minorAc: 10, minorRe: 11 },
  { lotMin: 3201, lotMax: 10000, sampleSize: 200, majorAc: 7, majorRe: 8, minorAc: 14, minorRe: 15 },
  { lotMin: 10001, lotMax: 35000, sampleSize: 315, majorAc: 10, majorRe: 11, minorAc: 21, minorRe: 22 },
  { lotMin: 35001, lotMax: 150000, sampleSize: 500, majorAc: 14, majorRe: 15, minorAc: 21, minorRe: 22 },
  { lotMin: 150001, lotMax: 500000, sampleSize: 800, majorAc: 21, majorRe: 22, minorAc: 21, minorRe: 22 },
  { lotMin: 500001, lotMax: null, sampleSize: 1250, majorAc: 21, majorRe: 22, minorAc: 21, minorRe: 22 },
];

export const CRITICAL_AC = 0;
export const CRITICAL_RE = 1;

export function aqlRowForLot(lotQty: number): AqlRow | null {
  if (!Number.isFinite(lotQty) || lotQty < 2) return null;
  for (const row of AQL_TABLE) {
    if (lotQty >= row.lotMin && (row.lotMax === null || lotQty <= row.lotMax)) {
      return row;
    }
  }
  return null;
}

export interface AqlVerdict {
  lotQty: number;
  sampleSize: number;
  criticalAc: number;
  criticalRe: number;
  majorAc: number;
  majorRe: number;
  minorAc: number;
  minorRe: number;
  criticalDefects: number;
  majorDefects: number;
  minorDefects: number;
  verdict: "ACCEPT" | "REJECT";
}

export function computeVerdict(
  lotQty: number,
  criticalDefects: number,
  majorDefects: number,
  minorDefects: number,
): AqlVerdict | null {
  const row = aqlRowForLot(lotQty);
  if (!row) return null;
  const pass =
    criticalDefects <= CRITICAL_AC &&
    majorDefects <= row.majorAc &&
    minorDefects <= row.minorAc;
  return {
    lotQty,
    sampleSize: row.sampleSize,
    criticalAc: CRITICAL_AC,
    criticalRe: CRITICAL_RE,
    majorAc: row.majorAc,
    majorRe: row.majorRe,
    minorAc: row.minorAc,
    minorRe: row.minorRe,
    criticalDefects,
    majorDefects,
    minorDefects,
    verdict: pass ? "ACCEPT" : "REJECT",
  };
}

// Default garment final-inspection checklist template, grouped by section.
// Copied into each new job; the inspector can add or remove items per job.
export const CHECKLIST_TEMPLATE: { section: string; items: string[] }[] = [
  {
    section: "Workmanship",
    items: [
      "Stitching neat, no skipped or broken stitches",
      "No loose threads or untrimmed ends",
      "Seams straight and securely joined",
      "No stains, oil marks or dirt",
      "No holes, cuts or fabric defects",
      "Buttons, snaps and zips secure and working",
    ],
  },
  {
    section: "Measurement",
    items: [
      "Key measurements within buyer tolerance",
      "Left and right sides symmetrical",
      "Measurement chart matches the approved sample",
    ],
  },
  {
    section: "Packing & Cartons",
    items: [
      "Folding and packing as per buyer instruction",
      "Poly bag size, thickness and warning text correct",
      "Ratio / assortment in each carton correct",
      "Carton size, ply and gross weight as specified",
      "Carton marking and shipping marks correct",
    ],
  },
  {
    section: "Labelling & Marking",
    items: [
      "Main label and care label correct and readable",
      "Size label matches the garment size",
      "Hangtag and price ticket attached correctly",
      "Barcode scans and matches the PO",
    ],
  },
];
