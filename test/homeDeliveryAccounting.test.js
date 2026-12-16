import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDeliveryAccountingPlan } from '../utils/homeDeliveryAccounting.util.js';
import { normalizeDeliveryDay, calculateDeliveryDay, summarizeDeliveryDays, roundDelivery } from '../utils/homeDelivery.util.js';

const body = overrides => ({customer_id:21,warehouse_id:6,delivery_date:'2026-01-01',courier_name:'Adolphe',
  sales:[{items:[{product_id:1,quantity:10,unit_price:10}],currency:'USD'}],expenses:[],...overrides});
const balance = (lines,role) => roundDelivery(lines.filter(l=>l.role===role).reduce((s,l)=>s+l.debit-l.credit,0));
const balanced = lines => assert.equal(roundDelivery(lines.reduce((s,l)=>s+l.debit-l.credit,0)),0);

test('a recorded sale posts gross revenue, commission and a receivable without inventing cash',()=>{
  const day=normalizeDeliveryDay(body({expenses:[{amount:10,currency:'USD',category:'transport'}],apply_stock:false}));
  assert.equal(day.apply_stock,true);
  assert.equal(day.apply_accounting,true);
  const plan=buildDeliveryAccountingPlan(day);
  assert.equal(balance(plan.saleLines,'product:1'),-100);
  assert.equal(balance(plan.saleLines,'commission'),15);
  assert.equal(balance(plan.saleLines,'expense:transport'),10);
  assert.equal(balance(plan.saleLines,'receivable'),75);
  assert.equal(plan.payments.length,0);
  balanced(plan.saleLines);
});

test('partial remittances keep their own date and method and reduce the outstanding amount',()=>{
  const day=normalizeDeliveryDay(body({remittances:[
    {amount:20,currency:'USD',date:'2026-01-02',method:'cash',reference:'RECU-1'},
    {amount:30,currency:'USD',date:'2026-01-03',method:'mobile_money',reference:'TX-2'}]}));
  const plan=buildDeliveryAccountingPlan(day);
  assert.deepEqual(plan.payments.map(p=>[p.date,p.method]),[['2026-01-02','cash'],['2026-01-03','mobile_money']]);
  assert.equal(balance(plan.payments[0].lines,'treasury'),20);
  assert.equal(balance(plan.payments[1].lines,'receivable'),-30);
  plan.payments.forEach(p=>balanced(p.lines));
  const total=calculateDeliveryDay(day).totals.USD;
  assert.equal(total.remitted,50);assert.equal(total.outstanding,35);
  const summary=summarizeDeliveryDays([{...day,status:'recorded'},{...day,status:'cancelled'},{...day,status:'needs_review'}]);
  assert.equal(summary.currencies.USD.remitted,50);assert.equal(summary.currencies.USD.outstanding,35);
});

test('FC require an explicit rate and never enter the USD journal at face value',()=>{
  const day=normalizeDeliveryDay(body({sales:[{items:[{product_id:1,quantity:10,unit_price:20000}],currency:'CDF'}],
    remittances:[{amount:100000,currency:'CDF',date:'2026-01-02',method:'bank_transfer'}]}));
  assert.throws(()=>buildDeliveryAccountingPlan(day),/taux/);
  const plan=buildDeliveryAccountingPlan({...day,cdf_per_usd:2000});
  assert.equal(balance(plan.saleLines,'product:1'),-100);
  assert.equal(balance(plan.saleLines,'receivable'),85);
  assert.equal(balance(plan.payments[0].lines,'treasury'),50);
  balanced(plan.saleLines);
});

test('courier fees remain outside KAB revenue; shared and KAB fees reconcile',()=>{
  for (const fees_recipient of ['courier','shared','kab']) {
    const day=normalizeDeliveryDay(body({fees_recipient,sales:[{items:[{product_id:1,quantity:10,unit_price:10}],fee_usd:10}]}));
    const plan=buildDeliveryAccountingPlan(day);
    assert.equal(balance(plan.saleLines,'receivable'),calculateDeliveryDay(day).totals.USD.kab);
    assert.equal(balance(plan.saleLines,'fees'),fees_recipient==='courier'?0:-10);
    balanced(plan.saleLines);
  }
});

test('net-result loss sharing uses positive debit and credit lines',()=>{
  const day=normalizeDeliveryDay(body({split_basis:'net_result',expenses:[{amount:120,category:'other'}]}));
  const plan=buildDeliveryAccountingPlan(day);
  assert.equal(balance(plan.saleLines,'commission'),-3);
  assert.equal(balance(plan.saleLines,'receivable'),-17);
  assert.ok(plan.saleLines.every(l=>l.debit>=0 && l.credit>=0));balanced(plan.saleLines);
});

test('invalid and excessive remittances are rejected',()=>{
  const payment={amount:10,currency:'USD',date:'2026-01-02',method:'cash'};
  for (const patch of [{amount:-1},{amount:0},{amount:true},{date:'2099-01-01'},{date:'2025-12-31'},{method:'unknown'},{currency:'EUR'}]) {
    assert.throws(()=>normalizeDeliveryDay(body({remittances:[{...payment,...patch}]})));
  }
  assert.throws(()=>normalizeDeliveryDay(body({remittances:[null]})));
  assert.throws(()=>buildDeliveryAccountingPlan(normalizeDeliveryDay(body({remittances:[{...payment,amount:86}]}))),/dépasse/);
  for (const rate of [-1,0,0.0000004,true,'nonsense',Infinity]) assert.throws(()=>normalizeDeliveryDay(body({cdf_per_usd:rate})));
  assert.equal(normalizeDeliveryDay(body({cdf_per_usd:2000.123456789})).cdf_per_usd,2000.123457);
  assert.throws(()=>normalizeDeliveryDay(body({sales:[{items:[{product_id:1,quantity:9999999999,unit_price:9999999999}]}]})));
});

test('historical accounting requires an explicit selection and never deducts old stock',()=>{
  const historical={...body(),sales:[{amount:100,items:[]}]};
  const day=normalizeDeliveryDay(historical,{historical:true});
  assert.equal(day.apply_stock,false);assert.equal(day.apply_accounting,false);
  const selected=normalizeDeliveryDay({...historical,apply_accounting:true,apply_stock:true},{historical:true});
  assert.equal(selected.apply_stock,false);assert.equal(selected.apply_accounting,true);
  assert.equal(balance(buildDeliveryAccountingPlan(selected).saleLines,'sales'),-100);
});
