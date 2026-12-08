// Standalone build data layer.
//
// The Space version of this app stores its data through the Muse Space
// runtime (server actions + database + blob store). This standalone build
// exposes the exact same action names, argument shapes and response shapes,
// but keeps everything in the visitor's own browser, so the app can run on
// any static host such as Vercel:
//
//   - Jobs and checklist items live in localStorage.
//   - Evidence photos live in IndexedDB as data URLs (they are far too big
//     for localStorage quotas); if IndexedDB is unavailable the app falls
//     back to a localStorage photo map.
//
// Each visitor sees only their own jobs. No network calls are made.

import {
  CHECKLIST_TEMPLATE,
  computeVerdict,
  type AqlVerdict,
} from "./aql";

/* --------------------------------- Types -------------------------------- */

export type JobStatus = "Pending" | "In Progress" | "Completed";
export type ItemResult = "Pass" | "Fail" | "NA";
export type VerdictWord = "ACCEPT" | "REJECT";

export interface JobSummary {
  id: number;
  poNumber: string;
  factoryName: string;
  buyerName: string;
  productDesc: string;
  orderQty: number;
  inspectionDate: string;
  status: JobStatus;
  isDemo: boolean;
  checkedCount: number;
  totalCount: number;
  verdict: VerdictWord | null;
}

export interface ChecklistItemView {
  id: number;
  section: string;
  label: string;
  result: ItemResult | null;
  note: string | null;
  photoUrl: string | null;
}

export interface JobDetail {
  job: JobSummary;
  aqlLotQty: number | null;
  criticalDefects: number;
  majorDefects: number;
  minorDefects: number;
  aql: AqlVerdict | null;
  items: ChecklistItemView[];
}

interface StoredJob {
  id: number;
  poNumber: string;
  factoryName: string;
  buyerName: string;
  productDesc: string;
  orderQty: number;
  inspectionDate: string;
  status: JobStatus;
  isDemo: boolean;
  aqlLotQty: number | null;
  criticalDefects: number;
  majorDefects: number;
  minorDefects: number;
  createdAt: number;
}

interface StoredItem {
  id: number;
  jobId: number;
  section: string;
  label: string;
  result: ItemResult | null;
  note: string | null;
  sortOrder: number;
  // Key into the photo store; the image bytes themselves never live in
  // localStorage records, only this key (same shape as the server's blob key).
  photoKey: string | null;
  photoMime: string | null;
}

/* --------------------------- localStorage store -------------------------- */

const JOBS_KEY = "qci:jobs";
const ITEMS_KEY = "qci:items";
const NEXT_ID_KEY = "qci:nextId";
const PHOTO_FALLBACK_KEY = "qci:photos";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable (private mode): the app keeps working
    // for this session; saving simply will not persist.
  }
}

function loadJobs(): StoredJob[] {
  return read<StoredJob[]>(JOBS_KEY, []);
}

function saveJobs(jobs: StoredJob[]): void {
  write(JOBS_KEY, jobs);
}

function loadItems(): StoredItem[] {
  return read<StoredItem[]>(ITEMS_KEY, []);
}

function saveItems(items: StoredItem[]): void {
  write(ITEMS_KEY, items);
}

// One shared counter for job and item ids, mirroring the server's
// autoincrement ids (unique, ever-increasing, never reused).
function nextId(): number {
  const id = read<number>(NEXT_ID_KEY, 1);
  write(NEXT_ID_KEY, id + 1);
  return id;
}

/* ------------------------------ Photo store ------------------------------ */
// Photos are stored as data URLs in IndexedDB (database
// "qc-inspector-assistant", store "photos"), keyed by the same style of key
// the server used for its blob store: `job-<jobId>/item-<itemId>-<ts>`.

const PHOTO_DB_NAME = "qc-inspector-assistant";
const PHOTO_STORE = "photos";

let dbPromise: Promise<IDBDatabase> | null = null;

function openPhotoDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = window.indexedDB.open(PHOTO_DB_NAME, 1);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(PHOTO_STORE)) {
          request.result.createObjectStore(PHOTO_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () =>
        reject(request.error ?? new Error("Could not open the photo store."));
    });
  }
  return dbPromise;
}

async function idbRun<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openPhotoDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, mode);
    const request = run(tx.objectStore(PHOTO_STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Photo store operation failed."));
  });
}

// Fallback photo map in localStorage, used only when IndexedDB is missing
// or blocked (some private-browsing modes). Same key -> data URL shape.
function fallbackPhotos(): Record<string, string> {
  return read<Record<string, string>>(PHOTO_FALLBACK_KEY, {});
}

async function photoPut(key: string, dataUrl: string): Promise<void> {
  try {
    await idbRun("readwrite", (store) => store.put(dataUrl, key));
  } catch {
    const photos = fallbackPhotos();
    photos[key] = dataUrl;
    write(PHOTO_FALLBACK_KEY, photos);
  }
}

async function photoGet(key: string): Promise<string | null> {
  try {
    const value = await idbRun<string | undefined>("readonly", (store) =>
      store.get(key),
    );
    if (typeof value === "string") return value;
  } catch {
    // fall through to the fallback map
  }
  return fallbackPhotos()[key] ?? null;
}

async function photoDelete(key: string): Promise<void> {
  try {
    await idbRun("readwrite", (store) => store.delete(key));
  } catch {
    // ignore — also clear the fallback copy below
  }
  const photos = fallbackPhotos();
  if (key in photos) {
    delete photos[key];
    write(PHOTO_FALLBACK_KEY, photos);
  }
}

/* ------------------------------ Validation ------------------------------- */
// Mirrors the zod schemas in the Space's server actions: strings are
// trimmed before length checks and stored trimmed; numbers must be
// integers inside the same ranges.

function reqTrimmed(value: string, max: number, field: string): string {
  const v = value.trim();
  if (v.length < 1) throw new Error(`${field} is required.`);
  if (v.length > max) throw new Error(`${field} is too long.`);
  return v;
}

function reqPositiveInt(value: number, field: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${field} must be a positive whole number.`);
  }
  return value;
}

function reqIntRange(
  value: number,
  min: number,
  max: number,
  field: string,
): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${field} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

/* ------------------------------- Summaries ------------------------------- */

function verdictFor(job: StoredJob): AqlVerdict | null {
  return computeVerdict(
    job.aqlLotQty ?? job.orderQty,
    job.criticalDefects,
    job.majorDefects,
    job.minorDefects,
  );
}

function summarize(job: StoredJob, items: StoredItem[]): JobSummary {
  const v = verdictFor(job);
  return {
    id: job.id,
    poNumber: job.poNumber,
    factoryName: job.factoryName,
    buyerName: job.buyerName,
    productDesc: job.productDesc,
    orderQty: job.orderQty,
    inspectionDate: job.inspectionDate,
    status: job.status,
    isDemo: job.isDemo,
    checkedCount: items.filter((i) => i.result !== null).length,
    totalCount: items.length,
    verdict: v ? v.verdict : null,
  };
}

function templateItems(jobId: number): StoredItem[] {
  const items: StoredItem[] = [];
  let order = 0;
  for (const group of CHECKLIST_TEMPLATE) {
    for (const label of group.items) {
      items.push({
        id: nextId(),
        jobId,
        section: group.section,
        label,
        result: null,
        note: null,
        sortOrder: order++,
        photoKey: null,
        photoMime: null,
      });
    }
  }
  return items;
}

/* --------------------------------- Actions ------------------------------- */

export const api = {
  async listJobs(_args: Record<string, never>): Promise<{ jobs: JobSummary[] }> {
    const jobs = loadJobs();
    const items = loadItems();
    const byJob = new Map<number, StoredItem[]>();
    for (const item of items) {
      const list = byJob.get(item.jobId) ?? [];
      list.push(item);
      byJob.set(item.jobId, list);
    }
    const sorted = [...jobs].sort((a, b) =>
      a.inspectionDate === b.inspectionDate
        ? b.id - a.id
        : a.inspectionDate < b.inspectionDate
          ? 1
          : -1,
    );
    return { jobs: sorted.map((j) => summarize(j, byJob.get(j.id) ?? [])) };
  },

  async getJob(args: { jobId: number }): Promise<JobDetail> {
    reqPositiveInt(args.jobId, "Job id");
    const job = loadJobs().find((j) => j.id === args.jobId);
    if (!job) throw new Error("Job not found.");
    const items = loadItems()
      .filter((i) => i.jobId === args.jobId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const outItems: ChecklistItemView[] = [];
    for (const item of items) {
      outItems.push({
        id: item.id,
        section: item.section,
        label: item.label,
        result: item.result,
        note: item.note,
        photoUrl: item.photoKey ? await photoGet(item.photoKey) : null,
      });
    }
    return {
      job: summarize(job, items),
      aqlLotQty: job.aqlLotQty,
      criticalDefects: job.criticalDefects,
      majorDefects: job.majorDefects,
      minorDefects: job.minorDefects,
      aql: verdictFor(job),
      items: outItems,
    };
  },

  async createJob(args: {
    poNumber: string;
    factoryName: string;
    buyerName: string;
    productDesc: string;
    orderQty: number;
    inspectionDate: string;
  }): Promise<{ id: number }> {
    const job: StoredJob = {
      id: nextId(),
      poNumber: reqTrimmed(args.poNumber, 60, "PO number"),
      factoryName: reqTrimmed(args.factoryName, 120, "Factory name"),
      buyerName: reqTrimmed(args.buyerName, 120, "Buyer name"),
      productDesc: reqTrimmed(args.productDesc, 200, "Product description"),
      orderQty: reqIntRange(args.orderQty, 1, 100000000, "Order quantity"),
      inspectionDate: args.inspectionDate,
      status: "Pending",
      isDemo: false,
      aqlLotQty: null,
      criticalDefects: 0,
      majorDefects: 0,
      minorDefects: 0,
      createdAt: Date.now(),
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(job.inspectionDate)) {
      throw new Error("Inspection date must be YYYY-MM-DD.");
    }
    const jobs = loadJobs();
    jobs.push(job);
    saveJobs(jobs);
    const items = loadItems();
    items.push(...templateItems(job.id));
    saveItems(items);
    return { id: job.id };
  },

  async setJobStatus(args: {
    jobId: number;
    status: JobStatus;
  }): Promise<{ ok: true }> {
    reqPositiveInt(args.jobId, "Job id");
    if (!["Pending", "In Progress", "Completed"].includes(args.status)) {
      throw new Error("Unknown job status.");
    }
    const jobs = loadJobs();
    const job = jobs.find((j) => j.id === args.jobId);
    if (job) {
      job.status = args.status;
      saveJobs(jobs);
    }
    return { ok: true };
  },

  async deleteJob(args: { jobId: number }): Promise<{ ok: true }> {
    reqPositiveInt(args.jobId, "Job id");
    const items = loadItems();
    for (const item of items) {
      if (item.jobId === args.jobId && item.photoKey) {
        await photoDelete(item.photoKey);
      }
    }
    saveItems(items.filter((i) => i.jobId !== args.jobId));
    saveJobs(loadJobs().filter((j) => j.id !== args.jobId));
    return { ok: true };
  },

  async setItemResult(args: {
    itemId: number;
    result: ItemResult | null;
    note: string | null;
  }): Promise<{ ok: true }> {
    reqPositiveInt(args.itemId, "Item id");
    if (args.result !== null && !["Pass", "Fail", "NA"].includes(args.result)) {
      throw new Error("Unknown checklist result.");
    }
    let note: string | null = null;
    if (args.note !== null) {
      const trimmed = args.note.trim();
      if (trimmed.length > 500) throw new Error("Note is too long.");
      note = trimmed ? trimmed : null;
    }
    const items = loadItems();
    const item = items.find((i) => i.id === args.itemId);
    if (item) {
      item.result = args.result;
      item.note = note;
      saveItems(items);
    }
    return { ok: true };
  },

  async addChecklistItem(args: {
    jobId: number;
    section: string;
    label: string;
  }): Promise<{ id: number }> {
    reqPositiveInt(args.jobId, "Job id");
    const section = reqTrimmed(args.section, 80, "Section");
    const label = reqTrimmed(args.label, 200, "Check point");
    const items = loadItems();
    const maxOrder = items
      .filter((i) => i.jobId === args.jobId)
      .reduce((m, i) => Math.max(m, i.sortOrder), -1);
    const item: StoredItem = {
      id: nextId(),
      jobId: args.jobId,
      section,
      label,
      result: null,
      note: null,
      sortOrder: maxOrder + 1,
      photoKey: null,
      photoMime: null,
    };
    items.push(item);
    saveItems(items);
    return { id: item.id };
  },

  async removeChecklistItem(args: { itemId: number }): Promise<{ ok: true }> {
    reqPositiveInt(args.itemId, "Item id");
    const items = loadItems();
    const item = items.find((i) => i.id === args.itemId);
    if (item?.photoKey) await photoDelete(item.photoKey);
    saveItems(items.filter((i) => i.id !== args.itemId));
    return { ok: true };
  },

  async attachPhoto(args: {
    itemId: number;
    dataBase64: string;
    mimeType: string;
  }): Promise<{ ok: true; photoUrl: string }> {
    reqPositiveInt(args.itemId, "Item id");
    if (!args.dataBase64 || args.dataBase64.length > 14000000) {
      throw new Error("That photo is too large.");
    }
    if (args.mimeType.length > 60) throw new Error("Unknown image type.");
    if (!args.mimeType.startsWith("image/")) {
      throw new Error("Please choose an image file.");
    }
    const items = loadItems();
    const item = items.find((i) => i.id === args.itemId);
    if (!item) throw new Error("Checklist item not found.");
    if (item.photoKey) await photoDelete(item.photoKey);
    const key = `job-${item.jobId}/item-${item.id}-${Date.now()}`;
    const dataUrl = `data:${args.mimeType};base64,${args.dataBase64}`;
    await photoPut(key, dataUrl);
    item.photoKey = key;
    item.photoMime = args.mimeType;
    saveItems(items);
    return { ok: true, photoUrl: dataUrl };
  },

  async removePhoto(args: { itemId: number }): Promise<{ ok: true }> {
    reqPositiveInt(args.itemId, "Item id");
    const items = loadItems();
    const item = items.find((i) => i.id === args.itemId);
    if (item) {
      if (item.photoKey) await photoDelete(item.photoKey);
      item.photoKey = null;
      item.photoMime = null;
      saveItems(items);
    }
    return { ok: true };
  },

  async saveAql(args: {
    jobId: number;
    lotQty: number | null;
    criticalDefects: number;
    majorDefects: number;
    minorDefects: number;
  }): Promise<{ ok: true }> {
    reqPositiveInt(args.jobId, "Job id");
    const lotQty =
      args.lotQty === null
        ? null
        : reqIntRange(args.lotQty, 2, 100000000, "Lot quantity");
    const criticalDefects = reqIntRange(
      args.criticalDefects,
      0,
      100000,
      "Critical defects",
    );
    const majorDefects = reqIntRange(args.majorDefects, 0, 100000, "Major defects");
    const minorDefects = reqIntRange(args.minorDefects, 0, 100000, "Minor defects");
    const jobs = loadJobs();
    const job = jobs.find((j) => j.id === args.jobId);
    if (job) {
      job.aqlLotQty = lotQty;
      job.criticalDefects = criticalDefects;
      job.majorDefects = majorDefects;
      job.minorDefects = minorDefects;
      saveJobs(jobs);
    }
    return { ok: true };
  },

  async seedDemoJobs(
    _args: Record<string, never>,
  ): Promise<{ seeded: boolean }> {
    const jobs = loadJobs();
    if (jobs.some((j) => j.isDemo)) return { seeded: false };

    const demos: {
      poNumber: string;
      factoryName: string;
      buyerName: string;
      productDesc: string;
      orderQty: number;
      inspectionDate: string;
      status: "In Progress" | "Completed";
      critical: number;
      major: number;
      minor: number;
      fill: (index: number) => ItemResult | null;
    }[] = [
      {
        poNumber: "DEMO-PO-1001",
        factoryName: "Demo Apparels Ltd (fictional)",
        buyerName: "Demo Buyer EU (fictional)",
        productDesc: "Men's polo shirt, navy, sizes S–XXL",
        orderQty: 2400,
        inspectionDate: "2026-12-09",
        status: "In Progress",
        critical: 0,
        major: 2,
        minor: 5,
        fill: (i) => (i < 7 ? "Pass" : i === 7 ? "Fail" : null),
      },
      {
        poNumber: "DEMO-PO-1002",
        factoryName: "Demo Apparels Ltd (fictional)",
        buyerName: "Demo Buyer EU (fictional)",
        productDesc: "Ladies' basic tee, assorted colours",
        orderQty: 850,
        inspectionDate: "2026-12-08",
        status: "Completed",
        critical: 0,
        major: 1,
        minor: 3,
        fill: (i) => (i % 9 === 8 ? "NA" : "Pass"),
      },
    ];

    const items = loadItems();
    for (const demo of demos) {
      const job: StoredJob = {
        id: nextId(),
        poNumber: demo.poNumber,
        factoryName: demo.factoryName,
        buyerName: demo.buyerName,
        productDesc: demo.productDesc,
        orderQty: demo.orderQty,
        inspectionDate: demo.inspectionDate,
        status: demo.status,
        isDemo: true,
        aqlLotQty: demo.orderQty,
        criticalDefects: demo.critical,
        majorDefects: demo.major,
        minorDefects: demo.minor,
        createdAt: Date.now(),
      };
      jobs.push(job);
      let order = 0;
      for (const item of templateItems(job.id)) {
        item.result = demo.fill(order);
        order++;
        items.push(item);
      }
    }
    saveJobs(jobs);
    saveItems(items);
    return { seeded: true };
  },
};

// Mirrors the Space SDK's ApiResponse helper: the resolved return type of
// one of the api actions.
export type ApiResponse<
  T,
  K extends keyof T,
> = T[K] extends (...args: never[]) => Promise<infer R> ? R : never;

export type ApiRequest<
  T,
  K extends keyof T,
> = T[K] extends (args: infer A) => Promise<unknown> ? A : never;
