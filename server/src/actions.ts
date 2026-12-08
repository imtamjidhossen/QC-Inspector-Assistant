// Actions for the QC Inspector Assistant.
//
// Jobs hold PO / factory / buyer details plus the AQL defect inputs.
// Checklist items are copied from the default template at job creation.
// Photos are stored with ctx.blobs; the DB keeps only the blob key.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";
import { CHECKLIST_TEMPLATE, computeVerdict, type AqlVerdict } from "./aql";

const statusEnum = z.enum(["Pending", "In Progress", "Completed"]);
const resultEnum = z.enum(["Pass", "Fail", "NA"]);

const aqlSchema = z.object({
  lotQty: z.number(),
  sampleSize: z.number(),
  criticalAc: z.number(),
  criticalRe: z.number(),
  majorAc: z.number(),
  majorRe: z.number(),
  minorAc: z.number(),
  minorRe: z.number(),
  criticalDefects: z.number(),
  majorDefects: z.number(),
  minorDefects: z.number(),
  verdict: z.enum(["ACCEPT", "REJECT"]),
});

const jobSummarySchema = z.object({
  id: z.number(),
  poNumber: z.string(),
  factoryName: z.string(),
  buyerName: z.string(),
  productDesc: z.string(),
  orderQty: z.number(),
  inspectionDate: z.string(),
  status: statusEnum,
  isDemo: z.boolean(),
  checkedCount: z.number(),
  totalCount: z.number(),
  verdict: z.enum(["ACCEPT", "REJECT"]).nullable(),
});

const itemSchema = z.object({
  id: z.number(),
  section: z.string(),
  label: z.string(),
  result: resultEnum.nullable(),
  note: z.string().nullable(),
  photoUrl: z.string().nullable(),
});

type JobRow = typeof schema.jobs.$inferSelect;
type ItemRow = typeof schema.checklistItems.$inferSelect;

function verdictFor(job: JobRow): AqlVerdict | null {
  return computeVerdict(
    job.aqlLotQty ?? job.orderQty,
    job.criticalDefects,
    job.majorDefects,
    job.minorDefects,
  );
}

function summarize(job: JobRow, items: ItemRow[]) {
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
    isDemo: job.isDemo === 1,
    checkedCount: items.filter((i) => i.result !== null).length,
    totalCount: items.length,
    verdict: v ? v.verdict : null,
  };
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const Actions = {
  listJobs: defineAction({
    description: "Lists all inspection jobs with checklist progress and AQL verdict, newest inspection first.",
    request: z.object({}),
    response: z.object({ jobs: z.array(jobSummarySchema) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const jobs = await db
        .select()
        .from(schema.jobs)
        .orderBy(desc(schema.jobs.inspectionDate), desc(schema.jobs.id));
      const items = await db.select().from(schema.checklistItems);
      const byJob = new Map<number, ItemRow[]>();
      for (const item of items) {
        const list = byJob.get(item.jobId) ?? [];
        list.push(item);
        byJob.set(item.jobId, list);
      }
      return { jobs: jobs.map((j) => summarize(j, byJob.get(j.id) ?? [])) };
    },
  }),

  getJob: defineAction({
    description: "Returns one job with its full checklist, photo URLs and computed AQL verdict.",
    request: z.object({ jobId: z.number().int().positive() }),
    response: z.object({
      job: jobSummarySchema,
      aqlLotQty: z.number().nullable(),
      criticalDefects: z.number(),
      majorDefects: z.number(),
      minorDefects: z.number(),
      aql: aqlSchema.nullable(),
      items: z.array(itemSchema),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.id, args.jobId))
        .limit(1);
      const job = rows[0];
      if (!job) throw new Error("Job not found.");
      const items = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.jobId, args.jobId))
        .orderBy(asc(schema.checklistItems.sortOrder), asc(schema.checklistItems.id));
      const outItems = [];
      for (const item of items) {
        outItems.push({
          id: item.id,
          section: item.section,
          label: item.label,
          result: item.result,
          note: item.note,
          photoUrl: item.photoBlobKey
            ? await ctx.blobs.getUrl(item.photoBlobKey)
            : null,
        });
      }
      const v = verdictFor(job);
      return {
        job: summarize(job, items),
        aqlLotQty: job.aqlLotQty,
        criticalDefects: job.criticalDefects,
        majorDefects: job.majorDefects,
        minorDefects: job.minorDefects,
        aql: v,
        items: outItems,
      };
    },
  }),

  createJob: defineAction({
    description: "Creates an inspection job and copies the default garment checklist template into it.",
    request: z.object({
      poNumber: z.string().trim().min(1).max(60),
      factoryName: z.string().trim().min(1).max(120),
      buyerName: z.string().trim().min(1).max(120),
      productDesc: z.string().trim().min(1).max(200),
      orderQty: z.number().int().min(1).max(100000000),
      inspectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const inserted = await db
        .insert(schema.jobs)
        .values({
          poNumber: args.poNumber,
          factoryName: args.factoryName,
          buyerName: args.buyerName,
          productDesc: args.productDesc,
          orderQty: args.orderQty,
          inspectionDate: args.inspectionDate,
          status: "Pending",
          isDemo: 0,
        })
        .returning({ id: schema.jobs.id });
      const job = inserted[0];
      if (!job) throw new Error("Could not create the job.");
      let order = 0;
      for (const group of CHECKLIST_TEMPLATE) {
        for (const label of group.items) {
          await db.insert(schema.checklistItems).values({
            jobId: job.id,
            section: group.section,
            label,
            sortOrder: order++,
          });
        }
      }
      ctx.invalidateQueries();
      return { id: job.id };
    },
  }),

  setJobStatus: defineAction({
    description: "Sets a job's status to Pending, In Progress or Completed.",
    request: z.object({
      jobId: z.number().int().positive(),
      status: statusEnum,
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.jobs)
        .set({ status: args.status })
        .where(eq(schema.jobs.id, args.jobId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteJob: defineAction({
    description: "Deletes a job, its checklist items and any attached photos.",
    request: z.object({ jobId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const items = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.jobId, args.jobId));
      for (const item of items) {
        if (item.photoBlobKey) await ctx.blobs.delete(item.photoBlobKey);
      }
      await db
        .delete(schema.checklistItems)
        .where(eq(schema.checklistItems.jobId, args.jobId));
      await db.delete(schema.jobs).where(eq(schema.jobs.id, args.jobId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setItemResult: defineAction({
    description: "Marks a checklist item Pass, Fail or N-A (or clears it) and saves its note.",
    request: z.object({
      itemId: z.number().int().positive(),
      result: resultEnum.nullable(),
      note: z.string().trim().max(500).nullable(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.checklistItems)
        .set({ result: args.result, note: args.note ? args.note : null })
        .where(eq(schema.checklistItems.id, args.itemId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addChecklistItem: defineAction({
    description: "Adds a custom checklist item to a job under the given section.",
    request: z.object({
      jobId: z.number().int().positive(),
      section: z.string().trim().min(1).max(80),
      label: z.string().trim().min(1).max(200),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.jobId, args.jobId));
      const maxOrder = existing.reduce((m, i) => Math.max(m, i.sortOrder), -1);
      const inserted = await db
        .insert(schema.checklistItems)
        .values({
          jobId: args.jobId,
          section: args.section,
          label: args.label,
          sortOrder: maxOrder + 1,
        })
        .returning({ id: schema.checklistItems.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the item.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  removeChecklistItem: defineAction({
    description: "Removes a checklist item from a job, deleting its photo if one is attached.",
    request: z.object({ itemId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.id, args.itemId))
        .limit(1);
      const item = rows[0];
      if (item?.photoBlobKey) await ctx.blobs.delete(item.photoBlobKey);
      await db
        .delete(schema.checklistItems)
        .where(eq(schema.checklistItems.id, args.itemId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  attachPhoto: defineAction({
    description: "Attaches an uploaded photo (base64 JPEG/PNG/WebP) to a checklist item as evidence.",
    request: z.object({
      itemId: z.number().int().positive(),
      dataBase64: z.string().min(1).max(14000000),
      mimeType: z.string().max(60),
    }),
    response: z.object({ ok: z.literal(true), photoUrl: z.string() }),
    async handler(ctx, args): Promise<{ ok: true; photoUrl: string }> {
      if (!args.mimeType.startsWith("image/")) {
        throw new Error("Please choose an image file.");
      }
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.id, args.itemId))
        .limit(1);
      const item = rows[0];
      if (!item) throw new Error("Checklist item not found.");
      if (item.photoBlobKey) await ctx.blobs.delete(item.photoBlobKey);
      const key = `job-${item.jobId}/item-${item.id}-${Date.now()}`;
      await ctx.blobs.put(key, base64ToBytes(args.dataBase64), {
        contentType: args.mimeType,
      });
      await db
        .update(schema.checklistItems)
        .set({ photoBlobKey: key, photoMime: args.mimeType })
        .where(eq(schema.checklistItems.id, args.itemId));
      ctx.invalidateQueries();
      return { ok: true, photoUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  removePhoto: defineAction({
    description: "Removes the evidence photo attached to a checklist item.",
    request: z.object({ itemId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.checklistItems)
        .where(eq(schema.checklistItems.id, args.itemId))
        .limit(1);
      const item = rows[0];
      if (item?.photoBlobKey) await ctx.blobs.delete(item.photoBlobKey);
      await db
        .update(schema.checklistItems)
        .set({ photoBlobKey: null, photoMime: null })
        .where(eq(schema.checklistItems.id, args.itemId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveAql: defineAction({
    description: "Saves a job's AQL inputs: lot quantity and critical, major and minor defect counts.",
    request: z.object({
      jobId: z.number().int().positive(),
      lotQty: z.number().int().min(2).max(100000000).nullable(),
      criticalDefects: z.number().int().min(0).max(100000),
      majorDefects: z.number().int().min(0).max(100000),
      minorDefects: z.number().int().min(0).max(100000),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.jobs)
        .set({
          aqlLotQty: args.lotQty,
          criticalDefects: args.criticalDefects,
          majorDefects: args.majorDefects,
          minorDefects: args.minorDefects,
        })
        .where(eq(schema.jobs.id, args.jobId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  seedDemoJobs: defineAction({
    description: "Seeds two clearly-marked demo jobs with fictional placeholder data, only when no demo jobs exist yet.",
    request: z.object({}),
    response: z.object({ seeded: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.jobs)
        .where(eq(schema.jobs.isDemo, 1))
        .limit(1);
      if (existing.length > 0) return { seeded: false };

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
        fill: (index: number) => "Pass" | "Fail" | "NA" | null;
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

      for (const demo of demos) {
        const inserted = await db
          .insert(schema.jobs)
          .values({
            poNumber: demo.poNumber,
            factoryName: demo.factoryName,
            buyerName: demo.buyerName,
            productDesc: demo.productDesc,
            orderQty: demo.orderQty,
            inspectionDate: demo.inspectionDate,
            status: demo.status,
            isDemo: 1,
            aqlLotQty: demo.orderQty,
            criticalDefects: demo.critical,
            majorDefects: demo.major,
            minorDefects: demo.minor,
          })
          .returning({ id: schema.jobs.id });
        const job = inserted[0];
        if (!job) continue;
        let order = 0;
        for (const group of CHECKLIST_TEMPLATE) {
          for (const label of group.items) {
            await db.insert(schema.checklistItems).values({
              jobId: job.id,
              section: group.section,
              label,
              result: demo.fill(order),
              sortOrder: order,
            });
            order++;
          }
        }
      }
      ctx.invalidateQueries();
      return { seeded: true };
    },
  }),
} satisfies ActionsModule;
