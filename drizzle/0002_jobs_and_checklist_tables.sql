DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  po_number TEXT NOT NULL,
  factory_name TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  product_desc TEXT NOT NULL,
  order_qty INTEGER NOT NULL,
  inspection_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  is_demo INTEGER NOT NULL DEFAULT 0,
  aql_lot_qty INTEGER,
  critical_defects INTEGER NOT NULL DEFAULT 0,
  major_defects INTEGER NOT NULL DEFAULT 0,
  minor_defects INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id),
  section TEXT NOT NULL,
  label TEXT NOT NULL,
  result TEXT,
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  photo_blob_key TEXT,
  photo_mime TEXT
);
--> statement-breakpoint
CREATE INDEX checklist_items_job_idx ON checklist_items (job_id);
