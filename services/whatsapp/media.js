import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fault } from './policy.js';

export function inspectImage(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 5 * 1024 * 1024) throw fault('Image de 5 Mo maximum.');
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  throw fault('Formats acceptés : JPEG, PNG, WebP.');
}

export class WhatsAppMedia {
  constructor(directory) { this.directory = path.resolve(directory); }
  async save(bytes, name = 'Image') {
    const mime = inspectImage(bytes), id = crypto.createHash('sha256').update(bytes).digest('hex');
    await mkdir(this.directory, { recursive: true });
    await writeFile(path.join(this.directory, id), bytes);
    return { id, name: String(name).slice(0, 100), mime, size: bytes.length, createdAt: new Date().toISOString() };
  }
  async read(id) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw fault('Image introuvable.', 404);
    return readFile(path.join(this.directory, id));
  }
}
