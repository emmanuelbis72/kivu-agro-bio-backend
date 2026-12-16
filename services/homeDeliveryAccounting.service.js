import { buildDeliveryAccountingPlan } from '../utils/homeDeliveryAccounting.util.js';
import { deliveryError, roundDelivery } from '../utils/homeDelivery.util.js';

async function account(client, numbers, accountClass = null, id = null) {
  const result = await client.query(`SELECT * FROM accounts WHERE is_active AND is_postable
    AND (id=$1 OR account_number=ANY($2::varchar[]))
    ORDER BY CASE WHEN id=$1 THEN -1 ELSE array_position($2::varchar[],account_number) END`, [id, numbers.filter(Boolean)]);
  const found = result.rows.find(a => !accountClass || Number(a.account_class) === accountClass);
  if (!found) throw deliveryError(`Paramétrage comptable incomplet : compte ${numbers.filter(Boolean).join(' / ')} manquant ou non imputable.`);
  return found.id;
}

async function resolveAccounts(client, day, lines) {
  const roles = [...new Set(lines.map(l => l.role))];
  const resolved = new Map();
  for (const role of roles) {
    let id;
    if (role === 'receivable') {
      const customer = (await client.query('SELECT receivable_account_id FROM customers WHERE id=$1', [day.customer_id])).rows[0];
      id = await account(client, [process.env.ACCOUNTING_HOME_DELIVERY_RECEIVABLE_ACCOUNT_NUMBER,
        process.env.ACCOUNTING_CUSTOMER_ACCOUNT_NUMBER, '411100', '411000', '411200'], 4, customer?.receivable_account_id);
    } else if (role === 'sales' || role.startsWith('product:')) {
      const product = role.startsWith('product:') ? (await client.query('SELECT sales_account_id FROM products WHERE id=$1', [Number(role.split(':')[1])])).rows[0] : null;
      id = await account(client, [process.env.ACCOUNTING_SALES_ACCOUNT_NUMBER, '701000', '702000', '707000', '708000', '706000'], 7, product?.sales_account_id);
    } else if (role === 'fees') {
      id = await account(client, [process.env.ACCOUNTING_HOME_DELIVERY_FEES_ACCOUNT_NUMBER, '708000', process.env.ACCOUNTING_SALES_ACCOUNT_NUMBER, '706000'], 7);
    } else if (role === 'treasury') {
      const method = day.remittance_method || 'cash';
      const mapping = (await client.query('SELECT treasury_account_id FROM payment_method_accounts WHERE payment_method=$1', [method])).rows[0];
      const fallback = {cash:'531000',bank_transfer:'512000',mobile_money:'542000'};
      const env = {cash:process.env.ACCOUNTING_CASH_ACCOUNT_NUMBER,bank_transfer:process.env.ACCOUNTING_BANK_ACCOUNT_NUMBER,mobile_money:process.env.ACCOUNTING_MOBILE_MONEY_ACCOUNT_NUMBER};
      id = await account(client, [env[method], fallback[method]], 5, mapping?.treasury_account_id);
    } else {
      const category = role === 'commission' ? 'commissions' : role.split(':')[1];
      const mapping = (await client.query('SELECT expense_account_id FROM expense_category_accounts WHERE lower(trim(category))=$1', [category])).rows[0];
      id = await account(client, [category === 'commissions' ? '625200' : category === 'transport' ? '612000' : process.env.ACCOUNTING_DEFAULT_EXPENSE_ACCOUNT_NUMBER || '658000'], 6, mapping?.expense_account_id);
    }
    resolved.set(role, id);
  }
  return lines.map(line => ({ ...line, account_id: resolved.get(line.role) }));
}

async function insertEntry(client, day, {kind, date, lines, actor, referenceType = 'home_delivery', referenceId = day.id}) {
  if (!lines.length) return null;
  const debit = roundDelivery(lines.reduce((s,l) => s + Number(l.debit), 0));
  const credit = roundDelivery(lines.reduce((s,l) => s + Number(l.credit), 0));
  if (debit !== credit || debit <= 0) throw deliveryError('Écriture de livraison non équilibrée.');
  const periods = await client.query(`SELECT id,status FROM fiscal_periods WHERE $1::date BETWEEN start_date AND end_date FOR SHARE`, [date]);
  if (periods.rows.some(p => p.status !== 'open')) throw deliveryError('La période comptable est clôturée pour cette date.');
  const entry = (await client.query(`INSERT INTO journal_entries
    (entry_number,entry_date,journal_code,description,reference_type,reference_id,source_module,status,fiscal_period_id,created_by,validated_by,validated_at)
    VALUES($1,$2,$3,$4,$5,$6,'home_delivery','posted',$7,$8,$8,NOW()) RETURNING id,entry_number`,
  [`LD-${day.id}-V${day.version}-${kind}`,date,kind.startsWith('REM') ? 'TR' : 'VE',
    `${kind.startsWith('REV') ? 'Contrepassation' : kind.startsWith('REM') ? 'Reversement' : 'Livraisons'} — ${day.courier_name} — ${day.delivery_date} (USD)`,
    referenceType,referenceId,periods.rows[0]?.id || null,actor])).rows[0];
  for (const [i,line] of lines.entries()) await client.query(`INSERT INTO journal_entry_lines
    (journal_entry_id,account_id,line_number,description,debit,credit,partner_type,partner_id)
    VALUES($1,$2,$3,$4,$5,$6,'customer',$7)`,
  [entry.id,line.account_id,i+1,line.description,line.debit,line.credit,day.customer_id]);
  return entry;
}

export async function postHomeDeliveryAccounting(client, day, actor) {
  const plan = buildDeliveryAccountingPlan(day);
  const entries = [];
  const groups = [{kind:'SALE',lines:plan.saleLines,date:day.delivery_date},
    ...plan.payments.map((payment,i)=>({...payment,kind:`REM${i+1}`}))];
  for (const {kind,lines,date,method} of groups) {
    const resolved = await resolveAccounts(client,{...day,remittance_method:method},lines);
    const entry = await insertEntry(client,day,{kind,lines:resolved,date,actor});
    if (entry) entries.push(entry);
  }
  await client.query('UPDATE home_delivery_days SET accounting_entries=$2 WHERE id=$1', [day.id,JSON.stringify(entries)]);
  return entries;
}

export async function reverseHomeDeliveryAccounting(client, day, actor, date) {
  for (const entry of day.accounting_entries || []) {
    const original = (await client.query('SELECT entry_date::text AS entry_date FROM journal_entries WHERE id=$1', [entry.id])).rows[0];
    if (!original) throw deliveryError('Écriture de livraison introuvable.');
    const lines = (await client.query('SELECT * FROM journal_entry_lines WHERE journal_entry_id=$1 ORDER BY line_number', [entry.id])).rows;
    await insertEntry(client,{...day,version:day.version+1},{kind:`REV${entry.id}`,date:date || original.entry_date,actor,
      referenceType:'home_delivery_reversal',referenceId:day.id,
      lines:lines.map(l => ({...l,debit:Number(l.credit),credit:Number(l.debit)}))});
  }
}
