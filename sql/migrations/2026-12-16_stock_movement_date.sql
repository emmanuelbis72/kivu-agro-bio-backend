BEGIN;

ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS movement_date DATE;

UPDATE stock_movements AS sm
SET movement_date = i.invoice_date
FROM invoice_stock_consumptions AS isc
JOIN invoices AS i ON i.id = isc.invoice_id
WHERE sm.id = isc.movement_id
  AND sm.movement_date IS NULL
  AND isc.reversed_at IS NULL;

UPDATE stock_movements AS sm
SET movement_date = st.transfer_date
FROM stock_transfers AS st
WHERE sm.reference_type = 'transfer'
  AND sm.reference_id = st.id
  AND sm.movement_date IS NULL;

COMMIT;
