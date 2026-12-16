BEGIN;

ALTER TABLE stock_movements
ADD COLUMN IF NOT EXISTS supplier_id INTEGER REFERENCES suppliers(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_stock_movements_supplier
ON stock_movements(supplier_id) WHERE supplier_id IS NOT NULL;

UPDATE stock_movements AS sm
SET supplier_id = pi.supplier_id
FROM purchase_invoices AS pi
WHERE sm.reference_type = 'purchase_invoice'
  AND sm.reference_id = pi.id
  AND sm.supplier_id IS NULL;

COMMIT;
