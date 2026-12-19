import { verifyAuditChain } from '../audit.js';
import { loadConfig } from '../config.js';
import { openDatabase } from '../db.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const result = verifyAuditChain(db);
db.close();

console.log(JSON.stringify(result, null, 2));
if (!result.valid) {
  process.exitCode = 1;
}
