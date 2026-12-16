import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgresql://test:test@localhost/kabot_test";

const { pool } = await import("../config/db.js");
const { createStockAdjustmentHandler } = await import("../controllers/stock.controller.js");

async function submitAdjustment(body) {
  const response = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
    }
  };

  await createStockAdjustmentHandler(
    { body: { warehouse_id: 1, product_id: 1, ...body } },
    response,
    (error) => { throw error; }
  );
  return response;
}

test("stock adjustment rejects empty or nonnumeric quantities before accessing the database", async (t) => {
  const lookup = t.mock.method(pool, "query", () => assert.fail("Unexpected database lookup"));
  const connect = t.mock.method(pool, "connect", () => assert.fail("Unexpected database connection"));

  for (const quantity of [undefined, null, "", "  ", false, true, [], [0], {}, "texte", -1]) {
    const response = await submitAdjustment({ new_quantity: quantity });
    assert.equal(response.statusCode, 400);
    assert.match(response.payload.errors[0], /nouveau stock est obligatoire/);
  }
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
});

test("an explicit zero replaces the stock and records an adjustment", async (t) => {
  t.mock.method(pool, "query", async () => ({ rows: [{ id: 1 }] }));
  t.mock.method(pool, "connect", async () => ({
    async query(sql, values) {
      if (sql.includes("FROM warehouse_stock")) {
        return { rows: [{ id: 1, quantity: 12, stock_form: "bulk" }] };
      }
      if (sql.includes("UPDATE warehouse_stock")) {
        return { rows: [{ id: 1, quantity: values[0] }] };
      }
      if (sql.includes("INSERT INTO stock_movements")) {
        return { rows: [{ movement_type: values[2], quantity: values[3] }] };
      }
      assert.match(sql, /^(BEGIN|COMMIT)$/);
    },
    release() {}
  }));

  const response = await submitAdjustment({ new_quantity: 0 });
  assert.equal(response.statusCode, 201);
  assert.equal(response.payload.data.stock.quantity, 0);
  assert.deepEqual(response.payload.data.movement, { movement_type: "ADJUSTMENT", quantity: 0 });
});
