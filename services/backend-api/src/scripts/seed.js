import { loadConfig } from '../config.js';
import { openDatabase } from '../db.js';
import { seedDemoAccount } from '../seed.js';

const config = loadConfig();
const db = openDatabase(config.dbPath);
const userId = seedDemoAccount(db);
db.close();

console.log(`Seeded demo account: ${userId} (demo@screenguardian.app / Guardian#2026)`);
