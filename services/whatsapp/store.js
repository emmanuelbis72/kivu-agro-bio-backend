// Both stores implement the same transaction API. Demo data never touches PostgreSQL.
export class MemoryWhatsAppStore {
  constructor() { this.records = new Map(); this.tail = Promise.resolve(); }
  async transaction(callback) {
    const previous = this.tail;
    let release;
    this.tail = new Promise(r => { release = r; });
    await previous;
    const snapshot = structuredClone(this.records);
    const key = (kind, id) => `${kind}:${id}`;
    const tx = {
      get: async (kind, id) => structuredClone(this.records.get(key(kind, id)) || null),
      put: async (kind, id, data) => { this.records.set(key(kind, id), structuredClone(data)); return data; },
      list: async (kind, filter = {}, limit = 200, sort = 'createdAt', direction = 'desc') => {
        return [...this.records.entries()].filter(([k, data]) => k.startsWith(`${kind}:`) &&
          Object.entries(filter).every(([f, v]) => data[f] === v)).map(([, v]) => structuredClone(v))
          .sort((a, b) => String(a[sort] || '').localeCompare(String(b[sort] || '')) * (direction === 'asc' ? 1 : -1)).slice(0, limit);
      }
    };
    try { return await callback(tx); }
    catch (error) { this.records = snapshot; throw error; }
    finally { release(); }
  }
}

export class PostgresWhatsAppStore {
  constructor(pool) { this.pool = pool; }
  async transaction(callback) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serializes module writes across web and worker processes, including idempotency checks.
      await client.query('SELECT pg_advisory_xact_lock(74109231)');
      const tx = {
        get: async (kind, id) => (await client.query(
          'SELECT data FROM whatsapp_records WHERE kind=$1 AND id=$2', [kind, id])).rows[0]?.data || null,
        put: async (kind, id, data) => {
          await client.query(`INSERT INTO whatsapp_records(kind,id,data) VALUES($1,$2,$3::jsonb)
            ON CONFLICT(kind,id) DO UPDATE SET data=EXCLUDED.data, updated_at=NOW()`, [kind, id, JSON.stringify(data)]);
          return data;
        },
        list: async (kind, filter = {}, limit = 200, sort = 'createdAt', direction = 'desc') => {
          if (!['createdAt', 'dueAt', 'lastInboundAt'].includes(sort)) throw new Error('Invalid sort');
          const result = await client.query(`SELECT data FROM whatsapp_records
            WHERE kind=$1 AND data @> $2::jsonb ORDER BY data->>$4 ${direction === 'asc' ? 'ASC' : 'DESC'}
            LIMIT $3`, [kind, JSON.stringify(filter), Math.min(limit, 10000), sort]);
          return result.rows.map(row => row.data);
        }
      };
      const result = await callback(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }
}
