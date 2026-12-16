import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Optional isolated PostgreSQL/WASM runner. No connection to DATABASE_URL is made.
const pglitePath = process.env.KABOT_TEST_PGLITE_MODULE;
test('delivery stock and accounting lifecycle in isolated PostgreSQL', {skip:!pglitePath}, async t => {
  const { PGlite } = await import(pathToFileURL(pglitePath).href);
  const db = new PGlite();
  const { pool } = await import('../config/db.js');
  const originalQuery=pool.query, originalConnect=pool.connect;
  const query=async (sql,values)=>values ? db.query(sql,values) : (await db.exec(sql)).at(-1);
  pool.query=query;
  pool.connect=async()=>({query,release(){}});
  const {saveHomeDelivery,getHomeDelivery,cancelHomeDelivery,ensureHomeDeliverySchema}=await import('../models/homeDelivery.model.js');
  const {ensureStockSchema}=await import('../models/stock.model.js');
  const {normalizeDeliveryDay}=await import('../utils/homeDelivery.util.js');
  try {
    const schema=await fs.readFile(new URL('../sql/schema_clean.sql',import.meta.url),'utf8');
    await db.exec(schema.replaceAll('\uFEFF',''));
    await db.exec(`SET search_path TO public; ALTER TABLE customers ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;`);
    await db.exec(`CREATE TABLE expense_category_accounts(category VARCHAR(100) PRIMARY KEY,expense_account_id INTEGER REFERENCES accounts(id));
      CREATE TABLE payment_method_accounts(payment_method VARCHAR(100) PRIMARY KEY,treasury_account_id INTEGER REFERENCES accounts(id));`);
    await ensureHomeDeliverySchema();await ensureStockSchema();
    await db.exec(`INSERT INTO accounts(id,account_number,account_name,account_class,account_type) VALUES
      (1,'411100','Livraisons à recevoir',4,'asset'),(2,'701000','Ventes',7,'income'),
      (3,'625200','Commissions',6,'expense'),(4,'612000','Transport',6,'expense'),
      (5,'531000','Caisse',5,'asset'),(6,'542000','Mobile Money',5,'asset'),
      (7,'708000','Frais de livraison',7,'income'),(8,'658000','Divers',6,'expense');
      INSERT INTO warehouses(id,name,city) VALUES(6,'Dépôt Kinshasa','Kinshasa');
      INSERT INTO customers(id,business_name,warehouse_id,receivable_account_id) VALUES(21,'LIVRAISON A DOMICILE KINSHASA',6,1);
      INSERT INTO products(id,name,sku,cost_price,selling_price,sales_account_id) VALUES(1,'Produit test','TEST',2,10,2);
      INSERT INTO products(id,name,sku,product_role,stock_unit,cost_price) VALUES(2,'Matière test','RAW','raw_material','kg',5);`);
    async function reset(){await db.exec(`TRUNCATE journal_entry_lines,journal_entries,home_delivery_days,stock_movements,warehouse_stock,product_recipes RESTART IDENTITY CASCADE;
      INSERT INTO warehouse_stock(warehouse_id,product_id,quantity) VALUES(6,1,100),(6,2,1);`);}
    function input(overrides={}){return normalizeDeliveryDay({customer_id:21,warehouse_id:6,courier_name:'Adolphe',delivery_date:'2026-01-01',
      sales:[{items:[{product_id:1,quantity:10,unit_price:10}]}],expenses:[{category:'transport',amount:10}],...overrides});}
    const scalar=async sql=>Object.values((await db.query(sql)).rows[0])[0];
    const stock=async id=>Number(await scalar(`SELECT quantity FROM warehouse_stock WHERE product_id=${id}`));
    const receivable=async()=>Number(await scalar('SELECT COALESCE(SUM(debit-credit),0) FROM journal_entry_lines WHERE account_id=1'));
    const journalBalanced=async()=>assert.equal(Number(await scalar(`SELECT COUNT(*) FROM
      (SELECT journal_entry_id FROM journal_entry_lines GROUP BY journal_entry_id HAVING SUM(debit)<>SUM(credit)) x`)),0);

    await t.test('sale, separate partial remittances and links are saved atomically',async()=>{
      await reset();
      const saved=await saveHomeDelivery(input({remittances:[
        {amount:20,currency:'USD',method:'cash',date:'2026-01-02'},
        {amount:30,currency:'USD',method:'mobile_money',date:'2026-01-03',reference:'TX-2'}]}));
      const day=await getHomeDelivery(saved.id);
      assert.equal(await stock(1),90);assert.equal(day.accounting_entries.length,3);
      assert.equal(day.totals.USD.outstanding,25);assert.equal(await receivable(),25);
      const dates=(await db.query(`SELECT entry_date::text FROM journal_entries ORDER BY id`)).rows.map(r=>r.entry_date);
      assert.deepEqual(dates,['2026-01-01','2026-01-02','2026-01-03']);await journalBalanced();
    });
    await t.test('correction restores old stock and reverses old entries before replacement',async()=>{
      await reset();const first=await saveHomeDelivery(input());
      await saveHomeDelivery(input({sales:[{items:[{product_id:1,quantity:20,unit_price:10}]}]}),{id:first.id,version:first.version});
      assert.equal(await stock(1),80);assert.equal(await receivable(),160);
      assert.equal(Number(await scalar(`SELECT COUNT(*) FROM journal_entries WHERE reference_type='home_delivery_reversal'`)),1);
      await assert.rejects(saveHomeDelivery(input(),{id:first.id,version:1}),/modifiée ailleurs/);
      assert.equal(await stock(1),80);await journalBalanced();
    });
    await t.test('cancellation restores inventory and leaves an auditable zero accounting balance',async()=>{
      await reset();const first=await saveHomeDelivery(input());
      await cancelHomeDelivery(first.id,first.version,null);
      const cancelled=await getHomeDelivery(first.id);
      assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.stock_applied,false);
      assert.equal(await stock(1),100);assert.equal(await receivable(),0);
      await cancelHomeDelivery(first.id,cancelled.version,null);
      assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entries')),2);await journalBalanced();
    });
    await t.test('insufficient inventory rolls back the entire day',async()=>{
      await reset();await assert.rejects(saveHomeDelivery(input({sales:[{items:[{product_id:1,quantity:101,unit_price:10}]}]})),/insuffisant/);
      assert.equal(await stock(1),100);assert.equal(Number(await scalar('SELECT COUNT(*) FROM home_delivery_days')),0);
      assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entries')),0);
    });
    await t.test('missing accounting configuration rolls back inventory and day',async()=>{
      await reset();await db.exec('UPDATE accounts SET is_active=FALSE WHERE id=3');
      try{await assert.rejects(saveHomeDelivery(input()),/Paramétrage comptable incomplet/);
        assert.equal(await stock(1),100);assert.equal(Number(await scalar('SELECT COUNT(*) FROM home_delivery_days')),0);
      }finally{await db.exec('UPDATE accounts SET is_active=TRUE WHERE id=3');}
    });
    await t.test('closed fiscal periods reject posting and roll back stock',async()=>{
      await reset();await db.exec(`INSERT INTO fiscal_periods(code,label,start_date,end_date,status) VALUES('CLOSED','Clôturée','2026-01-01','2026-01-31','closed')`);
      try{await assert.rejects(saveHomeDelivery(input()),/clôturée/);assert.equal(await stock(1),100);}
      finally{await db.exec('DELETE FROM fiscal_periods');}
    });
    await t.test('a late remittance account failure rolls back already inserted sale and receipt entries',async()=>{
      await reset();await db.exec('UPDATE accounts SET is_active=FALSE WHERE id=6');
      try {
        await assert.rejects(saveHomeDelivery(input({remittances:[
          {amount:20,currency:'USD',date:'2026-01-02',method:'cash'},
          {amount:10,currency:'USD',date:'2026-01-03',method:'mobile_money'}]})),/Paramétrage comptable incomplet/);
        assert.equal(await stock(1),100);assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entries')),0);
        assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entry_lines')),0);
      } finally {await db.exec('UPDATE accounts SET is_active=TRUE WHERE id=6');}
    });
    await t.test('FC conversion is posted in USD and missing rates leave no stock movements',async()=>{
      await reset();const sale={sales:[{currency:'CDF',items:[{product_id:1,quantity:10,unit_price:20000}]}],expenses:[]};
      await assert.rejects(saveHomeDelivery(input(sale)),/taux/);assert.equal(await stock(1),100);
      const first=await saveHomeDelivery(input({...sale,cdf_per_usd:2000,
        remittances:[{amount:100000,currency:'CDF',date:'2026-01-02',method:'cash'}]}));
      assert.equal(await receivable(),35);assert.equal(first.totals.CDF.outstanding,70000);await journalBalanced();
    });
    await t.test('recipe units are converted and exact quantities restored on cancellation',async()=>{
      await reset();await db.exec(`INSERT INTO product_recipes(finished_product_id,component_product_id,quantity_required,quantity_unit,unit) VALUES(1,2,25,'g','g')`);
      const first=await saveHomeDelivery(input());assert.equal(await stock(1),100);assert.equal(await stock(2),0.75);
      await cancelHomeDelivery(first.id,first.version,null);assert.equal(await stock(2),1);await journalBalanced();
    });
    await t.test('review and historical imports do not generate stock or accounting movements',async()=>{
      await reset();await saveHomeDelivery({...input(),status:'needs_review'});
      assert.equal(await stock(1),100);assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entries')),0);
      await saveHomeDelivery({...input(),apply_stock:false},{imported:{source_key:'import-test',status:'recorded'}});
      assert.equal(await stock(1),100);assert.equal(Number(await scalar('SELECT COUNT(*) FROM journal_entries')),0);
    });
    await t.test('HTTP endpoints save, reload and cancel the same accounting and stock state',async()=>{
      await reset();
      const express=(await import('express')).default;
      const router=(await import('../routes/homeDelivery.routes.js')).default;
      const app=express();app.use(express.json());
      app.use((req,res,next)=>{req.user={role:'admin'};next();});
      app.use('/home-deliveries',router);
      app.use((error,req,res,next)=>res.status(error.statusCode || 500).json({message:error.message}));
      const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
      const base=`http://127.0.0.1:${server.address().port}/home-deliveries`;
      try {
        const response=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input())});
        const result=await response.json();assert.equal(response.status,201,JSON.stringify(result));
        assert.equal(result.data.stock_applied,true);assert.equal(result.data.accounting_entries.length,1);
        const list=await (await fetch(base)).json();assert.equal(list.data.summary.currencies.USD.outstanding,75);
        const edited=await fetch(`${base}/${result.data.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({...input(),version:result.data.version,remittances:[{amount:25,currency:'USD',date:'2026-01-02',method:'cash'}]})});
        const updated=await edited.json();assert.equal(edited.status,200,JSON.stringify(updated));
        assert.equal(updated.data.totals.USD.outstanding,50);assert.equal(await stock(1),90);
        const pdf=await fetch(`${base}/export/pdf`);assert.equal(pdf.status,200);assert.match(pdf.headers.get('content-type'),/application\/pdf/);
        assert.ok((await pdf.arrayBuffer()).byteLength>1000);
        const cancelled=await fetch(`${base}/${result.data.id}/cancel`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:updated.data.version})});
        assert.equal(cancelled.status,200);assert.equal(await stock(1),100);assert.equal(await receivable(),0);
      } finally {await new Promise(resolve=>server.close(resolve));}
    });
  } finally {pool.query=originalQuery;pool.connect=originalConnect;await db.close();}
});
