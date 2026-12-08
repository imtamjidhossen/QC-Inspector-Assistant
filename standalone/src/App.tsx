import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ApiResponse } from "./api";
import { AQL_TABLE, computeVerdict } from "./aql";

// Standalone build: the Space SDK's field-attribute helper and safe-area
// scrim are replaced with local no-ops (they only added input attributes
// and a notch scrim inside the Space shell).
const SafeAreaTopScrim = (_props: { backgroundColor?: string }) => null;
const FIELDS: Record<string, Record<string, Record<string, unknown>>> =
  new Proxy(
    {},
    {
      get: () =>
        new Proxy({}, { get: () => ({}) }),
    },
  ) as Record<string, Record<string, Record<string, unknown>>>;
const STAMP = "QC Inspector Assistant — Prototype · Build 2026-12-09";

type JobSummary = ApiResponse<typeof api, "listJobs">["jobs"][number];
type JobData = ApiResponse<typeof api, "getJob">;
type Item = JobData["items"][number];
type Result = "Pass" | "Fail" | "NA";
type View =
  | { name: "list" }
  | { name: "job"; id: number }
  | { name: "report"; id: number };

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function groupItems(items: Item[]): { section: string; items: Item[] }[] {
  const groups: { section: string; items: Item[] }[] = [];
  for (const item of items) {
    const g = groups.find((x) => x.section === item.section);
    if (g) g.items.push(item);
    else groups.push({ section: item.section, items: [item] });
  }
  return groups;
}

function StatusPill({ status }: { status: JobSummary["status"] }) {
  const styles =
    status === "Completed"
      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
      : status === "In Progress"
        ? "bg-[var(--warn-soft)] text-[var(--warn)]"
        : "bg-[var(--surface-alt)] text-[var(--dim)]";
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${styles}`}
    >
      {status}
    </span>
  );
}

function VerdictBadge({ verdict }: { verdict: "ACCEPT" | "REJECT" }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold tracking-wide ${
        verdict === "ACCEPT"
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : "bg-[var(--warn)] text-white"
      }`}
    >
      {verdict}
    </span>
  );
}

function ProgressBar({ checked, total }: { checked: number; total: number }) {
  const pct = total > 0 ? Math.round((checked / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-[var(--dim)]">
          Checklist · চেকলিস্ট
        </span>
        <span className="text-xs font-semibold text-[var(--text)]">
          {checked} of {total} checked
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--surface-alt)]">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/* ------------------------------- Job list ------------------------------- */

function NewJobForm({ onDone }: { onDone: (id: number) => void }) {
  const queryClient = useQueryClient();
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [poNumber, setPoNumber] = useState("");
  const [factoryName, setFactoryName] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [productDesc, setProductDesc] = useState("");
  const [orderQty, setOrderQty] = useState("");
  const [inspectionDate, setInspectionDate] = useState(todayIso);
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () =>
      await api.createJob({
        poNumber,
        factoryName,
        buyerName,
        productDesc,
        orderQty: Number(orderQty),
        inspectionDate,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      onDone(res.id);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const submit = () => {
    if (!poNumber.trim()) return setError("Enter the PO number.");
    if (!factoryName.trim()) return setError("Enter the factory name.");
    if (!buyerName.trim()) return setError("Enter the buyer name.");
    if (!productDesc.trim()) return setError("Describe the product / style.");
    if (!orderQty || Number(orderQty) < 1)
      return setError("Enter the order quantity.");
    if (!inspectionDate) return setError("Pick the inspection date.");
    setError(null);
    create.mutate();
  };

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
  const labelCls =
    "mb-1.5 block text-sm font-semibold text-[var(--text)]";

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="text-lg font-bold text-[var(--text)]">
        New inspection job
      </h2>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        নতুন কাজ — the default checklist is added automatically.
      </p>
      <div className="mt-4 space-y-4">
        <div>
          <label htmlFor="nj-po" className={labelCls}>PO number</label>
          <input id="nj-po" {...FIELDS.createJob.poNumber} className={inputCls}
            placeholder="e.g. PO-2026-1187" value={poNumber}
            onChange={(e) => setPoNumber(e.target.value)} />
        </div>
        <div>
          <label htmlFor="nj-factory" className={labelCls}>Factory name</label>
          <input id="nj-factory" {...FIELDS.createJob.factoryName} className={inputCls}
            placeholder="Factory name" value={factoryName}
            onChange={(e) => setFactoryName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="nj-buyer" className={labelCls}>Buyer name</label>
          <input id="nj-buyer" {...FIELDS.createJob.buyerName} className={inputCls}
            placeholder="Buyer name" value={buyerName}
            onChange={(e) => setBuyerName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="nj-product" className={labelCls}>Product / style</label>
          <input id="nj-product" {...FIELDS.createJob.productDesc} className={inputCls}
            placeholder="e.g. Men's polo shirt, sizes S–XXL" value={productDesc}
            onChange={(e) => setProductDesc(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="nj-qty" className={labelCls}>Order quantity (pcs)</label>
            <input id="nj-qty" {...FIELDS.createJob.orderQty} className={inputCls}
              inputMode="numeric" placeholder="0" value={orderQty}
              onChange={(e) => setOrderQty(e.target.value)} />
          </div>
          <div>
            <label htmlFor="nj-date" className={labelCls}>Inspection date</label>
            <input id="nj-date" {...FIELDS.createJob.inspectionDate} type="date"
              className={inputCls} value={inspectionDate}
              onChange={(e) => setInspectionDate(e.target.value)} />
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm font-medium text-[var(--warn)]">{error}</p>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={create.isPending}
          className="w-full rounded-xl bg-[var(--accent)] py-3.5 text-base font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          {create.isPending ? "Creating…" : "Create job"}
        </button>
      </div>
    </div>
  );
}

function JobList({ go }: { go: (v: View) => void }) {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const seededRef = useRef(false);
  const jobsQuery = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api.listJobs({}),
  });

  useEffect(() => {
    if (
      jobsQuery.data &&
      jobsQuery.data.jobs.length === 0 &&
      !seededRef.current
    ) {
      seededRef.current = true;
      void api.seedDemoJobs({}).then(() =>
        queryClient.invalidateQueries({ queryKey: ["jobs"] }),
      );
    }
  }, [jobsQuery.data, queryClient]);

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">
            Inspection jobs
          </h1>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            পরিদর্শনের কাজ — tap a job to open its checklist.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="shrink-0 rounded-xl bg-[var(--accent)] px-4 py-3 text-sm font-bold text-[var(--on-accent)]"
        >
          {showForm ? "Close" : "+ New job"}
        </button>
      </div>

      {showForm && (
        <div className="mt-4">
          <NewJobForm
            onDone={(id) => {
              setShowForm(false);
              go({ name: "job", id });
            }}
          />
        </div>
      )}

      <div className="mt-5 space-y-3">
        {jobsQuery.isPending && (
          <p className="py-8 text-center text-sm text-[var(--dim)]">Loading jobs…</p>
        )}
        {jobsQuery.error && (
          <p className="py-8 text-center text-sm text-[var(--warn)]">
            Could not load jobs. Pull to retry by reopening the page.
          </p>
        )}
        {jobsQuery.data && jobsQuery.data.jobs.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--dim)]">
            No jobs yet. Create your first inspection job above.
          </p>
        )}
        {jobsQuery.data?.jobs.map((job) => (
          <button
            key={job.id}
            type="button"
            onClick={() => go({ name: "job", id: job.id })}
            className="block w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-base font-bold text-[var(--text)]">
                {job.poNumber}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {job.isDemo && (
                  <span className="inline-block rounded-full bg-[var(--gold)] px-2.5 py-1 text-xs font-bold text-white">
                    DEMO
                  </span>
                )}
                <StatusPill status={job.status} />
              </div>
            </div>
            <p className="mt-1 text-sm font-medium text-[var(--text)]">
              {job.productDesc}
            </p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {job.factoryName} · Buyer: {job.buyerName}
            </p>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {job.orderQty.toLocaleString()} pcs · {formatDate(job.inspectionDate)}
              {job.verdict && (
                <>
                  {" · "}
                  <span className="font-semibold">AQL: {job.verdict}</span>
                </>
              )}
            </p>
            <div className="mt-3">
              <ProgressBar checked={job.checkedCount} total={job.totalCount} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

/* --------------------------- Photo handling ---------------------------- */

async function fileToScaledBase64(
  file: File,
): Promise<{ dataBase64: string; mimeType: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read that photo."));
      el.src = url;
    });
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const cx = canvas.getContext("2d");
    if (!cx) throw new Error("Could not process that photo.");
    cx.drawImage(img, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const base64 = dataUrl.split(",")[1] ?? "";
    return { dataBase64: base64, mimeType: "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------------------------- Checklist item --------------------------- */

function ChecklistItemRow({ item, jobId }: { item: Item; jobId: number }) {
  const queryClient = useQueryClient();
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(item.note ?? "");
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNoteDraft(item.note ?? "");
  }, [item.note]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["job", jobId] });
    void queryClient.invalidateQueries({ queryKey: ["jobs"] });
  };

  const setResult = useMutation({
    mutationFn: async (vars: { result: Result | null; note: string | null }) =>
      await api.setItemResult({
        itemId: item.id,
        result: vars.result,
        note: vars.note,
      }),
    onSuccess: invalidate,
  });

  const attach = useMutation({
    mutationFn: async (file: File) => {
      const scaled = await fileToScaledBase64(file);
      return await api.attachPhoto({ itemId: item.id, ...scaled });
    },
    onSuccess: () => {
      setPhotoError(null);
      invalidate();
    },
    onError: (e) =>
      setPhotoError(e instanceof Error ? e.message : "Photo upload failed."),
  });

  const removePhoto = useMutation({
    mutationFn: async () => await api.removePhoto({ itemId: item.id }),
    onSuccess: invalidate,
  });

  const removeItem = useMutation({
    mutationFn: async () => await api.removeChecklistItem({ itemId: item.id }),
    onSuccess: invalidate,
  });

  const resultBtn = (r: Result, label: string) => {
    const active = item.result === r;
    const activeCls =
      r === "Pass"
        ? "bg-[var(--accent)] text-[var(--on-accent)] border-[var(--accent)]"
        : r === "Fail"
          ? "bg-[var(--warn)] text-white border-[var(--warn)]"
          : "bg-[var(--text)] text-[var(--bg)] border-[var(--text)]";
    return (
      <button
        type="button"
        aria-label={`${label} — ${item.label}`}
        aria-pressed={active}
        onClick={() =>
          setResult.mutate({
            result: active ? null : r,
            note: item.note,
          })
        }
        className={`min-h-11 flex-1 rounded-xl border px-2 py-2.5 text-sm font-bold ${
          active
            ? activeCls
            : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="border-b border-[var(--border)] py-3.5 last:border-b-0">
      <p className="text-[15px] font-medium leading-snug text-[var(--text)]">
        {item.label}
      </p>
      <div className="mt-2.5 flex gap-2">
        {resultBtn("Pass", "✓ Pass")}
        {resultBtn("Fail", "✗ Fail")}
        {resultBtn("NA", "N/A")}
      </div>

      {item.photoUrl && (
        <div className="mt-3">
          <a href={item.photoUrl} target="_blank" rel="noreferrer">
            <img
              src={item.photoUrl}
              alt={`Evidence photo for: ${item.label}`}
              className="max-h-52 w-full rounded-xl object-cover"
            />
          </a>
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={attach.isPending}
          className="rounded-lg bg-[var(--surface-alt)] px-3 py-2 text-[13px] font-semibold text-[var(--text)] disabled:opacity-50"
        >
          {attach.isPending
            ? "Uploading…"
            : item.photoUrl
              ? "Replace photo"
              : "📷 Add photo"}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          aria-label={`Attach photo to ${item.label}`}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) attach.mutate(f);
            e.target.value = "";
          }}
        />
        {item.photoUrl && (
          <button
            type="button"
            onClick={() => removePhoto.mutate()}
            className="rounded-lg px-3 py-2 text-[13px] font-semibold text-[var(--warn)]"
          >
            Remove photo
          </button>
        )}
        <button
          type="button"
          onClick={() => setNoteOpen((o) => !o)}
          className="rounded-lg px-3 py-2 text-[13px] font-semibold text-[var(--accent)]"
        >
          {item.note ? "Edit note" : "Add note"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirmRemove) removeItem.mutate();
            else {
              setConfirmRemove(true);
              window.setTimeout(() => setConfirmRemove(false), 3000);
            }
          }}
          className="ml-auto rounded-lg px-3 py-2 text-[13px] font-semibold text-[var(--warn)]"
        >
          {confirmRemove ? "Tap again to remove" : "Remove item"}
        </button>
      </div>
      {item.note && !noteOpen && (
        <p className="mt-1.5 text-sm italic text-[var(--dim)]">“{item.note}”</p>
      )}
      {photoError && (
        <p role="alert" className="mt-1.5 text-sm font-medium text-[var(--warn)]">
          {photoError}
        </p>
      )}
      {noteOpen && (
        <div className="mt-2">
          <label htmlFor={`note-${item.id}`} className="sr-only">
            Note for {item.label}
          </label>
          <textarea
            id={`note-${item.id}`}
            {...FIELDS.setItemResult.note}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            rows={2}
            placeholder="Note (optional) — e.g. 2 pcs found with loose threads"
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            onClick={() => {
              setResult.mutate({
                result: item.result,
                note: noteDraft.trim() ? noteDraft.trim() : null,
              });
              setNoteOpen(false);
            }}
            className="mt-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-[var(--on-accent)]"
          >
            Save note
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------ AQL section ---------------------------- */

function AqlSection({ data }: { data: JobData }) {
  const queryClient = useQueryClient();
  const job = data.job;
  const [lotQty, setLotQty] = useState(String(data.aqlLotQty ?? job.orderQty));
  const [critical, setCritical] = useState(String(data.criticalDefects));
  const [major, setMajor] = useState(String(data.majorDefects));
  const [minor, setMinor] = useState(String(data.minorDefects));
  const [showTable, setShowTable] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLotQty(String(data.aqlLotQty ?? data.job.orderQty));
    setCritical(String(data.criticalDefects));
    setMajor(String(data.majorDefects));
    setMinor(String(data.minorDefects));
  }, [data.aqlLotQty, data.job.orderQty, data.criticalDefects, data.majorDefects, data.minorDefects]);

  const live = computeVerdict(
    Number(lotQty) || 0,
    Number(critical) || 0,
    Number(major) || 0,
    Number(minor) || 0,
  );

  const save = useMutation({
    mutationFn: async () =>
      await api.saveAql({
        jobId: job.id,
        lotQty: lotQty ? Number(lotQty) : null,
        criticalDefects: Number(critical) || 0,
        majorDefects: Number(major) || 0,
        minorDefects: Number(minor) || 0,
      }),
    onSuccess: () => {
      setSaved(true);
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["job", job.id] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      window.setTimeout(() => setSaved(false), 2500);
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  const numCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-center text-lg font-bold text-[var(--text)] outline-none focus:border-[var(--accent)]";
  const numLabel = "mb-1 block text-center text-xs font-semibold text-[var(--dim)]";

  return (
    <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <h2 className="text-lg font-bold text-[var(--text)]">
        AQL verdict · মান যাচাই
      </h2>
      <p className="mt-0.5 text-sm text-[var(--dim)]">
        Single sampling, General Level II — Critical Ac 0 · Major AQL 2.5 · Minor AQL 4.0
      </p>

      <div className="mt-4">
        <label htmlFor="aql-lot" className="mb-1.5 block text-sm font-semibold text-[var(--text)]">
          Lot / order quantity (pcs)
        </label>
        <input id="aql-lot" {...FIELDS.saveAql.lotQty} inputMode="numeric"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-base font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)]"
          value={lotQty} onChange={(e) => setLotQty(e.target.value)} />
      </div>

      {live ? (
        <p className="mt-2.5 text-sm text-[var(--dim)]">
          Sample size:{" "}
          <span className="text-base font-bold text-[var(--text)]">
            {live.sampleSize} pcs
          </span>{" "}
          to inspect from this lot.
        </p>
      ) : (
        <p className="mt-2.5 text-sm font-medium text-[var(--warn)]">
          Enter a lot quantity of at least 2 pcs to get a sample size.
        </p>
      )}

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div>
          <label htmlFor="aql-critical" className={numLabel}>
            Critical defects{live ? ` (Ac ${live.criticalAc})` : ""}
          </label>
          <input id="aql-critical" {...FIELDS.saveAql.criticalDefects} inputMode="numeric"
            className={numCls} value={critical} onChange={(e) => setCritical(e.target.value)} />
        </div>
        <div>
          <label htmlFor="aql-major" className={numLabel}>
            Major defects{live ? ` (Ac ${live.majorAc})` : ""}
          </label>
          <input id="aql-major" {...FIELDS.saveAql.majorDefects} inputMode="numeric"
            className={numCls} value={major} onChange={(e) => setMajor(e.target.value)} />
        </div>
        <div>
          <label htmlFor="aql-minor" className={numLabel}>
            Minor defects{live ? ` (Ac ${live.minorAc})` : ""}
          </label>
          <input id="aql-minor" {...FIELDS.saveAql.minorDefects} inputMode="numeric"
            className={numCls} value={minor} onChange={(e) => setMinor(e.target.value)} />
        </div>
      </div>

      {live && (
        <div
          className={`mt-4 rounded-xl p-4 ${
            live.verdict === "ACCEPT"
              ? "bg-[var(--accent-soft)]"
              : "bg-[var(--warn-soft)]"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[var(--text)]">Verdict</span>
            <VerdictBadge verdict={live.verdict} />
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">
            Critical {live.criticalDefects} found (accept ≤ {live.criticalAc}, reject at{" "}
            {live.criticalRe}) · Major {live.majorDefects} found (accept ≤ {live.majorAc},
            reject at {live.majorRe}) · Minor {live.minorDefects} found (accept ≤{" "}
            {live.minorAc}, reject at {live.minorRe}) — from a sample of{" "}
            {live.sampleSize} pcs out of {live.lotQty.toLocaleString()}.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-[var(--warn)]">{error}</p>
      )}
      <button
        type="button"
        onClick={() => save.mutate()}
        disabled={save.isPending}
        className="mt-4 w-full rounded-xl bg-[var(--accent)] py-3.5 text-base font-bold text-[var(--on-accent)] disabled:opacity-50"
      >
        {save.isPending ? "Saving…" : saved ? "Saved ✓" : "Save AQL result"}
      </button>

      <button
        type="button"
        onClick={() => setShowTable((s) => !s)}
        aria-expanded={showTable}
        className="mt-3 w-full rounded-xl border border-[var(--border)] py-3 text-sm font-semibold text-[var(--text)]"
      >
        {showTable ? "Hide the AQL table" : "Show the standard AQL table"}
      </button>
      {showTable && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-[var(--dim)]">
                <th className="py-1.5 pr-2 font-semibold">Lot size</th>
                <th className="py-1.5 pr-2 font-semibold">Sample</th>
                <th className="py-1.5 pr-2 font-semibold">Major 2.5 Ac/Re</th>
                <th className="py-1.5 font-semibold">Minor 4.0 Ac/Re</th>
              </tr>
            </thead>
            <tbody>
              {AQL_TABLE.map((row) => {
                const active = live?.sampleSize === row.sampleSize;
                return (
                  <tr
                    key={row.lotMin}
                    className={active ? "font-bold text-[var(--accent)]" : "text-[var(--text)]"}
                  >
                    <td className="py-1 pr-2">
                      {row.lotMin.toLocaleString()}–
                      {row.lotMax === null ? "over" : row.lotMax.toLocaleString()}
                    </td>
                    <td className="py-1 pr-2">{row.sampleSize}</td>
                    <td className="py-1 pr-2">
                      {row.majorAc} / {row.majorRe}
                    </td>
                    <td className="py-1">
                      {row.minorAc} / {row.minorRe}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-[var(--dim)]">
            ISO 2859-1 / ANSI/ASQ Z1.4, single sampling, General Inspection Level II.
            Critical defects: Ac 0 / Re 1 at every sample size.
          </p>
        </div>
      )}
    </section>
  );
}

/* ------------------------------ Job detail ----------------------------- */

function AddItemForm({ jobId, sections }: { jobId: number; sections: string[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState(sections[0] ?? "Workmanship");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  const add = useMutation({
    mutationFn: async () =>
      await api.addChecklistItem({ jobId, section, label }),
    onSuccess: () => {
      setLabel("");
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["job", jobId] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  });

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 w-full rounded-xl border border-dashed border-[var(--border)] py-3.5 text-sm font-semibold text-[var(--accent)]"
      >
        + Add a checklist item
      </button>
    );
  }
  return (
    <div className="mt-4 rounded-xl border border-[var(--border)] p-3.5">
      <div>
        <label htmlFor="ai-section" className="mb-1.5 block text-sm font-semibold text-[var(--text)]">
          Section
        </label>
        <select
          id="ai-section"
          value={section}
          onChange={(e) => setSection(e.target.value)}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-base text-[var(--text)]"
        >
          {sections.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="mt-3">
        <label htmlFor="ai-label" className="mb-1.5 block text-sm font-semibold text-[var(--text)]">
          Check point
        </label>
        <input
          id="ai-label"
          {...FIELDS.addChecklistItem.label}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Collar shape matches approved sample"
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-[var(--warn)]">{error}</p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={add.isPending}
          onClick={() => {
            if (!label.trim()) return setError("Write the check point first.");
            setError(null);
            add.mutate();
          }}
          className="flex-1 rounded-xl bg-[var(--accent)] py-3 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          Add item
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-xl border border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--text)]"
        >
          Done
        </button>
      </div>
    </div>
  );
}

function JobDetail({ jobId, go }: { jobId: number; go: (v: View) => void }) {
  const queryClient = useQueryClient();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const query = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.getJob({ jobId }),
  });

  const setStatus = useMutation({
    mutationFn: async (status: JobSummary["status"]) =>
      await api.setJobStatus({ jobId, status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["job", jobId] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    },
  });

  const deleteJob = useMutation({
    mutationFn: async () => await api.deleteJob({ jobId }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      go({ name: "list" });
    },
  });

  if (query.isPending)
    return <p className="py-10 text-center text-sm text-[var(--dim)]">Loading job…</p>;
  if (query.error || !query.data)
    return (
      <div className="py-10 text-center">
        <p className="text-sm text-[var(--warn)]">This job could not be loaded.</p>
        <button type="button" onClick={() => go({ name: "list" })}
          className="mt-3 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)]">
          Back to jobs
        </button>
      </div>
    );

  const data = query.data;
  const job = data.job;
  const groups = groupItems(data.items);
  const statuses: JobSummary["status"][] = ["Pending", "In Progress", "Completed"];

  return (
    <div>
      <button
        type="button"
        onClick={() => go({ name: "list" })}
        className="rounded-lg py-2 pr-3 text-sm font-semibold text-[var(--accent)]"
      >
        ← All jobs
      </button>

      <div className="mt-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-start justify-between gap-2">
          <h1 className="text-xl font-bold text-[var(--text)]">{job.poNumber}</h1>
          {job.isDemo && (
            <span className="inline-block shrink-0 rounded-full bg-[var(--gold)] px-2.5 py-1 text-xs font-bold text-white">
              DEMO
            </span>
          )}
        </div>
        <p className="mt-1 text-[15px] font-medium text-[var(--text)]">{job.productDesc}</p>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          <div>
            <dt className="text-[var(--dim)]">Factory</dt>
            <dd className="font-semibold text-[var(--text)]">{job.factoryName}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Buyer</dt>
            <dd className="font-semibold text-[var(--text)]">{job.buyerName}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Order quantity</dt>
            <dd className="font-semibold text-[var(--text)]">{job.orderQty.toLocaleString()} pcs</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Inspection date</dt>
            <dd className="font-semibold text-[var(--text)]">{formatDate(job.inspectionDate)}</dd>
          </div>
        </dl>
        <div className="mt-4">
          <ProgressBar checked={job.checkedCount} total={job.totalCount} />
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-xs font-semibold text-[var(--dim)]">Status · অবস্থা</p>
          <div className="flex gap-2" role="group" aria-label="Job status">
            {statuses.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={job.status === s}
                onClick={() => setStatus.mutate(s)}
                className={`min-h-11 flex-1 rounded-xl border px-1 py-2.5 text-[13px] font-bold ${
                  job.status === s
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="text-lg font-bold text-[var(--text)]">
          Checklist · চেকলিস্ট
        </h2>
        {groups.map((group) => {
          const done = group.items.filter((i) => i.result !== null).length;
          return (
            <div key={group.section} className="mt-3">
              <div className="flex items-baseline justify-between rounded-lg bg-[var(--surface-alt)] px-3 py-2">
                <h3 className="text-sm font-bold text-[var(--text)]">{group.section}</h3>
                <span className="text-xs font-semibold text-[var(--dim)]">
                  {done} / {group.items.length}
                </span>
              </div>
              <div>
                {group.items.map((item) => (
                  <ChecklistItemRow key={item.id} item={item} jobId={jobId} />
                ))}
              </div>
            </div>
          );
        })}
        <AddItemForm jobId={jobId} sections={groups.map((g) => g.section)} />
      </section>

      <AqlSection data={data} />

      <div className="mt-4 space-y-2.5 pb-2">
        <button
          type="button"
          onClick={() => go({ name: "report", id: jobId })}
          className="w-full rounded-xl bg-[var(--accent)] py-3.5 text-base font-bold text-[var(--on-accent)]"
        >
          View report · রিপোর্ট
        </button>
        <button
          type="button"
          onClick={() => {
            if (confirmDelete) deleteJob.mutate();
            else {
              setConfirmDelete(true);
              window.setTimeout(() => setConfirmDelete(false), 3000);
            }
          }}
          className="w-full rounded-xl border border-[var(--border)] py-3 text-sm font-semibold text-[var(--warn)]"
        >
          {confirmDelete ? "Tap again to delete this job" : "Delete job"}
        </button>
      </div>
    </div>
  );
}

/* -------------------------------- Report ------------------------------- */

function buildSummary(data: JobData): string {
  const job = data.job;
  const lines: string[] = [
    "FINAL INSPECTION REPORT",
    `PO: ${job.poNumber}`,
    `Factory: ${job.factoryName}`,
    `Buyer: ${job.buyerName}`,
    `Product: ${job.productDesc}`,
    `Order quantity: ${job.orderQty.toLocaleString()} pcs`,
    `Inspection date: ${formatDate(job.inspectionDate)}`,
    `Status: ${job.status}`,
    "",
    "CHECKLIST",
  ];
  for (const group of groupItems(data.items)) {
    const pass = group.items.filter((i) => i.result === "Pass").length;
    const fail = group.items.filter((i) => i.result === "Fail").length;
    const na = group.items.filter((i) => i.result === "NA").length;
    lines.push(`${group.section}: ${pass} pass, ${fail} fail, ${na} N/A`);
    for (const item of group.items) {
      const r =
        item.result === "Pass" ? "PASS" : item.result === "Fail" ? "FAIL" : item.result === "NA" ? "N/A" : "NOT CHECKED";
      lines.push(`  [${r}] ${item.label}${item.note ? ` — ${item.note}` : ""}`);
    }
  }
  lines.push("", "AQL (Level II, single sampling)");
  if (data.aql) {
    const a = data.aql;
    lines.push(`Lot quantity: ${a.lotQty.toLocaleString()} pcs · Sample size: ${a.sampleSize} pcs`);
    lines.push(`Critical defects: ${a.criticalDefects} (Ac ${a.criticalAc} / Re ${a.criticalRe})`);
    lines.push(`Major defects (AQL 2.5): ${a.majorDefects} (Ac ${a.majorAc} / Re ${a.majorRe})`);
    lines.push(`Minor defects (AQL 4.0): ${a.minorDefects} (Ac ${a.minorAc} / Re ${a.minorRe})`);
    lines.push(`VERDICT: ${a.verdict}`);
  } else {
    lines.push("Not calculated — lot quantity below 2 pcs.");
  }
  lines.push("", STAMP);
  return lines.join("\n");
}

function ReportView({ jobId, go }: { jobId: number; go: (v: View) => void }) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["job", jobId],
    queryFn: () => api.getJob({ jobId }),
  });

  if (query.isPending)
    return <p className="py-10 text-center text-sm text-[var(--dim)]">Loading report…</p>;
  if (query.error || !query.data)
    return (
      <p className="py-10 text-center text-sm text-[var(--warn)]">
        This report could not be loaded.
      </p>
    );

  const data = query.data;
  const job = data.job;
  const groups = groupItems(data.items);
  const photos = data.items.filter((i) => i.photoUrl);
  const aql = data.aql;

  const copySummary = async () => {
    const text = buildSummary(data);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setCopyError(null);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopyError("Copy was blocked here — use Print / Save as PDF instead.");
    }
  };

  const resultLabel = (r: Item["result"]) =>
    r === "Pass" ? "PASS" : r === "Fail" ? "FAIL" : r === "NA" ? "N/A" : "—";

  return (
    <div>
      <div className="no-print flex items-center justify-between">
        <button
          type="button"
          onClick={() => go({ name: "job", id: jobId })}
          className="rounded-lg py-2 pr-3 text-sm font-semibold text-[var(--accent)]"
        >
          ← Back to job
        </button>
      </div>

      <div className="report-sheet rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[var(--text)]">
              Final Inspection Report
            </h1>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              চূড়ান্ত পরিদর্শন প্রতিবেদন
            </p>
          </div>
          {aql && <VerdictBadge verdict={aql.verdict} />}
        </div>
        {job.isDemo && (
          <p className="mt-2 inline-block rounded-full bg-[var(--gold)] px-2.5 py-1 text-xs font-bold text-white">
            DEMO JOB — fictional placeholder data
          </p>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5 text-sm">
          <div>
            <dt className="text-[var(--dim)]">PO number</dt>
            <dd className="font-bold text-[var(--text)]">{job.poNumber}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Inspection date</dt>
            <dd className="font-semibold text-[var(--text)]">{formatDate(job.inspectionDate)}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Factory</dt>
            <dd className="font-semibold text-[var(--text)]">{job.factoryName}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Buyer</dt>
            <dd className="font-semibold text-[var(--text)]">{job.buyerName}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Product / style</dt>
            <dd className="font-semibold text-[var(--text)]">{job.productDesc}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Order quantity</dt>
            <dd className="font-semibold text-[var(--text)]">{job.orderQty.toLocaleString()} pcs</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Status</dt>
            <dd className="font-semibold text-[var(--text)]">{job.status}</dd>
          </div>
          <div>
            <dt className="text-[var(--dim)]">Checklist progress</dt>
            <dd className="font-semibold text-[var(--text)]">
              {job.checkedCount} of {job.totalCount} checked
            </dd>
          </div>
        </dl>

        <h2 className="mt-6 text-base font-bold text-[var(--text)]">
          Checklist results
        </h2>
        {groups.map((group) => {
          const pass = group.items.filter((i) => i.result === "Pass").length;
          const fail = group.items.filter((i) => i.result === "Fail").length;
          const na = group.items.filter((i) => i.result === "NA").length;
          return (
            <div key={group.section} className="mt-3">
              <p className="text-sm font-bold text-[var(--text)]">
                {group.section}{" "}
                <span className="font-semibold text-[var(--dim)]">
                  — {pass} pass · {fail} fail · {na} N/A
                </span>
              </p>
              <ul className="mt-1.5 space-y-1">
                {group.items.map((item) => (
                  <li key={item.id} className="flex items-baseline gap-2 text-sm">
                    <span
                      className={`w-14 shrink-0 font-bold ${
                        item.result === "Fail"
                          ? "text-[var(--warn)]"
                          : item.result === "Pass"
                            ? "text-[var(--accent)]"
                            : "text-[var(--dim)]"
                      }`}
                    >
                      {resultLabel(item.result)}
                    </span>
                    <span className="text-[var(--text)]">
                      {item.label}
                      {item.note && (
                        <span className="text-[var(--dim)]"> — {item.note}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}

        {photos.length > 0 && (
          <>
            <h2 className="mt-6 text-base font-bold text-[var(--text)]">
              Photo evidence
            </h2>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {photos.map((item) => (
                <figure key={item.id}>
                  <img
                    src={item.photoUrl ?? ""}
                    alt={`Evidence photo for: ${item.label}`}
                    className="h-32 w-full rounded-lg object-cover"
                  />
                  <figcaption className="mt-1 text-xs text-[var(--dim)]">
                    {item.section} — {item.label}
                  </figcaption>
                </figure>
              ))}
            </div>
          </>
        )}

        <h2 className="mt-6 text-base font-bold text-[var(--text)]">
          AQL result
        </h2>
        {aql ? (
          <div className="mt-2 text-sm leading-relaxed text-[var(--text)]">
            <p>
              Lot quantity {aql.lotQty.toLocaleString()} pcs · Sample size{" "}
              {aql.sampleSize} pcs (General Level II, single sampling)
            </p>
            <p>
              Critical: {aql.criticalDefects} found (Ac {aql.criticalAc} / Re{" "}
              {aql.criticalRe}) · Major (AQL 2.5): {aql.majorDefects} found (Ac{" "}
              {aql.majorAc} / Re {aql.majorRe}) · Minor (AQL 4.0): {aql.minorDefects}{" "}
              found (Ac {aql.minorAc} / Re {aql.minorRe})
            </p>
            <p className="mt-2 text-base font-bold">
              Verdict: {aql.verdict}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-[var(--dim)]">
            Not calculated — lot quantity below 2 pcs.
          </p>
        )}
        <p className="mt-6 border-t border-[var(--border)] pt-3 text-xs text-[var(--dim)]">
          {STAMP}
        </p>
      </div>

      <div className="no-print mt-4 space-y-2.5 pb-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="w-full rounded-xl bg-[var(--accent)] py-3.5 text-base font-bold text-[var(--on-accent)]"
        >
          Print / Save as PDF
        </button>
        <button
          type="button"
          onClick={() => void copySummary()}
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3.5 text-base font-bold text-[var(--text)]"
        >
          {copied ? "Summary copied ✓" : "Copy plain summary"}
        </button>
        {copyError && (
          <p role="alert" className="text-center text-sm font-medium text-[var(--warn)]">
            {copyError}
          </p>
        )}
      </div>
    </div>
  );
}

/* --------------------------------- App --------------------------------- */

export function App() {
  const [view, setView] = useState<View>({ name: "list" });
  const go = (v: View) => {
    setView(v);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4">
        {view.name === "list" && <JobList go={go} />}
        {view.name === "job" && <JobDetail jobId={view.id} go={go} />}
        {view.name === "report" && <ReportView jobId={view.id} go={go} />}
        <footer className="no-print mt-8 pb-safe text-center text-xs text-[var(--dim)]">
          {STAMP}
        </footer>
      </main>
    </div>
  );
}
