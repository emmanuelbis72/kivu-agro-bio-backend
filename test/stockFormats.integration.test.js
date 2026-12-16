import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const pglitePath = process.env.KABOT_TEST_PGLITE_MODULE;

test("bulk and package stock follow invoices and transfers by warehouse", {
  skip: !pglitePath
}, async () => {
  const { PGlite } = await import(pathToFileURL(pglitePath).href);
  const db = new PGlite();
  process.env.DATABASE_URL ??= "postgresql://test:test@localhost/kabot_test";
  const { pool } = await import("../config/db.js");
  const {
    ensureStockSchema,
    performStockEntry,
    performStockTransfer,
    getStockMovements,
    performBulkToPackageTransform,
    getStockInvoiceBulkReconciliation
  } = await import("../models/stock.model.js");
  const {
    createInvoiceWithItems, updateInvoiceWithItems, deleteInvoiceById
  } = await import("../models/invoice.model.js");
  const { createStockEntriesHandler } = await import("../controllers/stock.controller.js");

  const query = async (sql, values) => values ? db.query(sql, values) : (await db.exec(sql)).at(-1);
  pool.query = query;
  pool.connect = async () => ({ query, release() {} });

  async function quantity(warehouseId, productId, form = "bulk") {
    const result = await db.query(
      "SELECT quantity FROM warehouse_stock WHERE warehouse_id = $1 AND product_id = $2 AND stock_form = $3",
      [warehouseId, productId, form]
    );
    return Number(result.rows[0]?.quantity || 0);
  }

  const invoice = (number, warehouse, lines) => ({
    invoice_number: number,
    warehouse_id: warehouse,
    customer_id: 1,
    invoice_date: "2026-11-01",
    status: "issued",
    subtotal: 100,
    discount_amount: 0,
    tax_amount: 0,
    total_amount: 100,
    paid_amount: 0,
    balance_due: 100,
    items: lines.map((line) => ({ unit_price: 10, line_total: 100, ...line }))
  });

  const transfer = (items) => performStockTransfer({
    source_warehouse_id: 1,
    destination_warehouse_id: 2,
    transfer_date: "2026-11-01",
    items
  });

  try {
    const schema = await readFile(new URL("../sql/schema_clean.sql", import.meta.url), "utf8");
    await db.exec(schema.replaceAll("\uFEFF", ""));
    await db.exec("SET search_path TO public;");
    await ensureStockSchema();
    await db.exec(`
      INSERT INTO suppliers(id, business_name) VALUES (1, 'Fournisseur test');
      INSERT INTO warehouses(id, name, city) VALUES (1, 'Source', 'Kinshasa'), (2, 'Destination', 'Kinshasa');
      INSERT INTO customers(id, business_name, warehouse_id) VALUES (1, 'Client test', 2);
      INSERT INTO products(id, name, sku, product_role, stock_unit, pack_size, pack_unit) VALUES
        (1, 'Moringa vrac', 'MOR-B', 'raw_material', 'kg', NULL, NULL),
        (2, 'Moringa 150 g', 'MOR-150', 'finished_product', 'unit', 150, 'g'),
        (3, 'Huile 125 ml', 'H-125', 'finished_product', 'l', 125, 'ml'),
        (4, 'Moringa 100 g', 'MOR-100', 'finished_product', 'unit', 100, 'g');
      INSERT INTO product_recipes(finished_product_id, component_product_id, quantity_required, quantity_unit, unit)
      VALUES (2, 1, 150, 'g', 'g'), (4, 1, 100, 'g', 'g');
    `);
    await performStockEntry({ warehouse_id: 1, product_id: 1, quantity: 10, quantity_unit: "kg" });
    await performStockEntry({ warehouse_id: 2, product_id: 3, quantity: 2, quantity_unit: "l" });
    await transfer([{ product_id: 1, quantity: 2500, quantity_unit: "g", stock_form: "bulk" }]);
    assert.equal(await quantity(1, 1), 7.5);
    assert.equal(await quantity(2, 1), 2.5);

    const sale = await createInvoiceWithItems(invoice("STOCK-TEST-1", 2, [
      { product_id: 2, quantity: 10 },
      { product_id: 3, quantity: 3 },
      { product_id: 4, quantity: 2 }
    ]));
    assert.equal(await quantity(2, 1), 0.8);
    assert.equal(await quantity(2, 3), 1.625);
    const invoiceMovements = await getStockMovements({ warehouseId: 2, startDate: "2026-11-01", endDate: "2026-11-01" });
    assert.equal(invoiceMovements.filter((row) => row.reference_type === "invoice_consumption").length, 3);
    assert.ok(invoiceMovements.every((row) => row.effective_date === "2026-11-01"));

    const reconciliation = await getStockInvoiceBulkReconciliation({ warehouseId: 2 });
    const oil = reconciliation.rows.find((row) => row.product_id === 3);
    assert.equal(oil.recipe_required_quantity, 0.375);
    assert.equal(oil.recorded_invoice_consumption, 0.375);

    await deleteInvoiceById(sale.id);
    assert.equal(await quantity(2, 1), 2.5);
    assert.equal(await quantity(2, 3), 2);

    const variant = { stock_form: "package", package_size: 150, package_unit: "g" };
    await performBulkToPackageTransform({
      warehouse_id: 1,
      source_product_id: 1,
      target_product_id: 2,
      target_quantity: 7,
      package_size: variant.package_size,
      package_unit: variant.package_unit
    });
    assert.equal(await quantity(1, 1), 6.45);
    await transfer([{ product_id: 2, quantity: 4, ...variant }]);
    assert.equal(await quantity(1, 2, "package"), 3);
    assert.equal(await quantity(2, 2, "package"), 4);

    await assert.rejects(transfer([
      { product_id: 1, quantity: 1, quantity_unit: "kg", stock_form: "bulk" },
      { product_id: 2, quantity: 8, ...variant }
    ]), /Stock insuffisant/);
    assert.equal(await quantity(1, 1), 6.45);
    assert.equal(await quantity(2, 1), 2.5);

    const packageSale = await createInvoiceWithItems(invoice("STOCK-TEST-2", 2, [
      { product_id: 2, quantity: 3, ...variant }
    ]));
    assert.equal(await quantity(2, 2, "package"), 1);
    assert.equal(await quantity(2, 1), 2.5);
    await assert.rejects(updateInvoiceWithItems(packageSale.id, invoice("STOCK-TEST-2", 2, [
      { product_id: 2, quantity: 5, ...variant }
    ])), /Stock insuffisant/);
    assert.equal(await quantity(2, 2, "package"), 1);
    await updateInvoiceWithItems(packageSale.id, invoice("STOCK-TEST-2", 2, [
      { product_id: 2, quantity: 2, ...variant }
    ]));
    assert.equal(await quantity(2, 2, "package"), 2);
    await deleteInvoiceById(packageSale.id);
    assert.equal(await quantity(2, 2, "package"), 4);

    async function addEntry(items, details = {}) {
      const response = {
        status(code) {
          this.code = code;
          return this;
        },
        json(body) {
          this.body = body;
        }
      };
      await createStockEntriesHandler({
        body: { warehouse_id: 2, movement_date: "2026-10-01", reference_type: "supply", notes: "BL-024", items, ...details }
      }, response, (error) => { throw error; });
      return response;
    }

    const bulkLine = { product_id: 1, quantity: 2, quantity_unit: "kg", stock_form: "bulk" };
    const packageLine = { product_id: 2, quantity: 6, ...variant };
    const invalidLine = { ...packageLine, quantity: 2.5 };
    const invalidResponse = await addEntry([bulkLine, invalidLine]);
    assert.equal(invalidResponse.code, 400);
    assert.match(invalidResponse.body.errors[0], /Ligne 2/);
    assert.equal(await quantity(2, 1), 2.5);

    await assert.rejects(
      addEntry([bulkLine, { product_id: 3, quantity: 1, quantity_unit: "kg" }]),
      /Ligne 2.*Conversion impossible/
    );
    assert.equal(await quantity(2, 1), 2.5);
    await assert.rejects(addEntry([bulkLine], { supplier_id: 1234 }), /Fournisseur introuvable/);
    assert.equal(await quantity(2, 1), 2.5);

    const saved = await addEntry([packageLine, bulkLine], { supplier_id: 1 });
    assert.equal(saved.code, 201);
    assert.deepEqual(saved.body.data.items.map(({ movement }) => [
      movement.product_id, movement.reference_type, movement.notes
    ]), [[2, "supply", "BL-024"], [1, "supply", "BL-024"]]);
    assert.equal(await quantity(2, 1), 4.5);
    assert.equal(await quantity(2, 2, "package"), 10);
    const historical = await getStockMovements({ startDate: "2026-10-01", endDate: "2026-10-01" });
    assert.equal(historical.length, 2);
    assert.ok(historical.every((row) => row.effective_date === "2026-10-01"));
    assert.ok(historical.every((row) => row.supplier_name === "Fournisseur test"));

    const openingStock = await addEntry([bulkLine], { reference_type: "initial_stock" });
    assert.equal(openingStock.code, 201);
    assert.equal(openingStock.body.data.items[0].movement.supplier_id, null);
    const supplierMovements = await getStockMovements({ supplierId: 1 });
    assert.equal(supplierMovements.length, 2);
    assert.ok(supplierMovements.every((row) => row.supplier_id === 1));
  } finally {
    await db.close();
  }
});
