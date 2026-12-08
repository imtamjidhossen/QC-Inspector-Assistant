// QC Inspector Assistant schema.
//
// jobs            — one inspection job (PO / factory / buyer) with its AQL inputs.
// checklist_items — per-job checklist rows copied from the default template;
//                   result is null until the inspector marks Pass / Fail / N-A.
//                   A photo is stored as a blob; only its key lives here.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const jobs = sqliteTable("jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  poNumber: text("po_number").notNull(),
  factoryName: text("factory_name").notNull(),
  buyerName: text("buyer_name").notNull(),
  productDesc: text("product_desc").notNull(),
  orderQty: integer("order_qty").notNull(),
  inspectionDate: text("inspection_date").notNull(), // YYYY-MM-DD, plain calendar date
  status: text("status", {
    enum: ["Pending", "In Progress", "Completed"],
  })
    .notNull()
    .default("Pending"),
  isDemo: integer("is_demo").notNull().default(0), // 1 = clearly-marked demo job
  aqlLotQty: integer("aql_lot_qty"), // defaults to orderQty when null
  criticalDefects: integer("critical_defects").notNull().default(0),
  majorDefects: integer("major_defects").notNull().default(0),
  minorDefects: integer("minor_defects").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const checklistItems = sqliteTable("checklist_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  jobId: integer("job_id")
    .notNull()
    .references(() => jobs.id),
  section: text("section").notNull(),
  label: text("label").notNull(),
  result: text("result", { enum: ["Pass", "Fail", "NA"] }), // null = not yet checked
  note: text("note"),
  sortOrder: integer("sort_order").notNull().default(0),
  photoBlobKey: text("photo_blob_key"),
  photoMime: text("photo_mime"),
});
