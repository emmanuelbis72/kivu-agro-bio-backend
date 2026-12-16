BEGIN;
CREATE TABLE IF NOT EXISTS whatsapp_records (
  kind TEXT NOT NULL CHECK (kind IN ('settings','conversation','message','job','usage','audit','asset','receipt')),
  id TEXT NOT NULL,
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (kind,id)
);
CREATE INDEX IF NOT EXISTS whatsapp_records_payload ON whatsapp_records USING GIN(data jsonb_path_ops);
CREATE INDEX IF NOT EXISTS whatsapp_records_time ON whatsapp_records(kind,(data->>'createdAt'));
CREATE INDEX IF NOT EXISTS whatsapp_jobs_due ON whatsapp_records((data->>'dueAt')) WHERE kind='job';
COMMIT;
