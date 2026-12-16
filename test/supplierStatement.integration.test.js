import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const pglitePath = process.env.KABOT_TEST_PGLITE_MODULE;

test("supplier statements separate purchase invoices, cash outflows and period balances", {
  skip: !pglitePath
}, async () => {
  const { PGlite } = await import(pathToFileURL(pglitePath).href);
  const db = new PGlite();
  process.env.DATABASE_URL ??= "postgresql://test:test@localhost/kabot_test";
  const { pool } = await import("../config/db.js");
  pool.query = async (sql, values) => values ? db.query(sql, values) : (await db.exec(sql)).at(-1);
  const {
    ensurePurchaseInvoicesSchema, getSupplierAccountStatement
  } = await import("../models/purchaseInvoice.model.js");
  const { ensureExpensesArchiveSchema } = await import("../models/expense.model.js");
  const { createSupplierAccountStatementPdfBuffer } = await import("../services/reportExport.service.js");

  try {
    const schema = await readFile(new URL("../sql/schema_clean.sql", import.meta.url), "utf8");
    await db.exec(schema.replaceAll("\uFEFF", ""));
    await db.exec("SET search_path TO public;");
    await ensurePurchaseInvoicesSchema();
    await ensureExpensesArchiveSchema();
    await db.exec(`
      INSERT INTO suppliers(id, business_name) VALUES (1, 'Fournisseur test'), (2, 'Autre fournisseur');
      INSERT INTO warehouses(id, name, city) VALUES (1, 'Dépôt test', 'Kinshasa');
      INSERT INTO products(id, name, sku) VALUES (1, 'Produit test', 'P1');
      INSERT INTO purchase_invoices(id, purchase_invoice_number, supplier_id, warehouse_id, invoice_date, status, total_amount)
      VALUES
        (1, '2026-01-A', 1, 1, '2026-01-15', 'partial', 120),
        (2, '2026-02-A', 1, 1, '2026-02-28', 'issued', 150),
        (3, '2026-02-C', 1, 1, '2026-02-09', 'cancelled', 500),
        (4, '2026-02-B', 2, 1, '2026-02-12', 'issued', 400);
      INSERT INTO purchase_invoice_items(purchase_invoice_id, product_id, quantity, unit_cost, line_total)
      VALUES (2, 1, 3, 45, 135), (3, 1, 1, 500, 500), (4, 1, 1, 400, 400);
      INSERT INTO supplier_payments(supplier_id, purchase_invoice_id, payment_date, amount)
      VALUES (1, 1, '2026-02-01', 50), (1, 2, '2026-03-01', 30);
      INSERT INTO expenses(expense_date, supplier_id, category, description, amount, archived_at)
      VALUES
        ('2026-02-28', 1, 'transport', 'Livraison', 25, NULL),
        ('2026-02-15', 1, 'transport', 'Supprimée', 80, NOW()),
        ('2026-02-14', 2, 'transport', 'Autre fournisseur', 60, NULL);
    `);
    const data = await getSupplierAccountStatement(1, { startDate: "2026-02-01", endDate: "2026-02-28" });
    assert.deepEqual(data.period_summary, {
      total_purchased: 150,
      total_paid: 50,
      total_direct_expenses: 25,
      total_cash_out: 75,
      opening_balance: 120,
      closing_balance: 220
    });
    assert.deepEqual(data.invoices.map((row) => row.id), [2]);
    assert.deepEqual(data.payments.map((row) => row.purchase_invoice_id), [1]);
    assert.deepEqual(data.expenses.map((row) => row.description), ["Livraison"]);
    assert.deepEqual(data.purchases.map((row) => row.amount), [135]);
    assert.deepEqual(data.movements.map((row) => row.running_balance), [70, 220]);
    const pdf = await createSupplierAccountStatementPdfBuffer(data);
    assert.ok(pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
  } finally {
    await db.close();
  }
});
