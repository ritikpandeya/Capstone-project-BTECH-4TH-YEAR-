// Cross-channel duplicate protection. A bank reference number (UPI RRN, UTR...) is imported only once,
// even if the same transaction arrives by Gmail, SMS and a pasted alert.
import { db } from '../database.js';
import { create } from './transactionService.js';

export const refKeyOf = (ref) => (ref ? 'ref:' + String(ref).toUpperCase() : null);
export const refExists = (key) => !!key && !!db.prepare('SELECT 1 FROM import_refs WHERE ref_key = ?').get(key);

// Creates the transaction and records its reference in one SQLite transaction.
export function createImported(data, { source = 'alert', importHash, refKey = null, channel }) {
  return db.transaction(() => {
    const tx = create(data, { source, importHash });
    if (refKey) db.prepare('INSERT INTO import_refs (ref_key, transaction_id, channel) VALUES (?, ?, ?)').run(refKey, tx.id, channel);
    return tx;
  })();
}
