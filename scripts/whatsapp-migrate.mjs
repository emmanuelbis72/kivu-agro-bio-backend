import { readFile } from 'node:fs/promises';
import { pool } from '../config/db.js';
try {
  const sql = await readFile(new URL('../sql/migrations/2026-10-05_add_whatsapp_agent.sql', import.meta.url), 'utf8');
  await pool.query(sql);
  console.log('Migration WhatsApp appliquée.');
} finally { await pool.end(); }
