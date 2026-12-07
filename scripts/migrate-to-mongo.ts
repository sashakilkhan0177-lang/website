#!/usr/bin/env tsx
/**
 * Brelvano Safe Idempotent MongoDB Migration CLI
 *
 * Usage:
 *   npm run migrate:check                 # Dry-run inventory check (default, zero DB writes)
 *   npm run migrate:run                   # Execute idempotent $setOnInsert migration to MongoDB Atlas
 *   npx tsx scripts/migrate-to-mongo.ts --execute --source=data/brelvano-store.json
 */

import 'dotenv/config';
import path from 'path';
import { runSafeMigrationToMongo } from '../server/services/migrationService';
import { mongoLifecycle } from '../server/services/mongoLifecycle';

async function main() {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const sourceArg = args.find((a) => a.startsWith('--source='));
  const sourceFile = sourceArg
    ? path.resolve(process.cwd(), sourceArg.slice('--source='.length))
    : undefined;

  console.log(`\n[Brelvano Migration] Mode: ${execute ? 'EXECUTE (MongoDB Atlas $setOnInsert)' : 'DRY-RUN (read-only)'}`);

  try {
    const report = await runSafeMigrationToMongo({
      sourceFile,
      dryRun: !execute,
      createBackup: true,
    });

    console.log('\n--- Source Inventory ---');
    console.log(JSON.stringify(report.inventory, null, 2));

    if (report.backupFile) {
      console.log(`\nPre-migration backup created: ${report.backupFile}`);
    }

    if (report.mode === 'executed') {
      console.log('\n--- Inserted Counts ---');
      console.log(JSON.stringify(report.insertedCounts, null, 2));
      console.log('\n--- Skipped Existing Counts (preserved without overwrite) ---');
      console.log(JSON.stringify(report.skippedExistingCounts, null, 2));
    }

    console.log('\n--- Validation ---');
    for (const note of report.validationNotes) {
      console.log(`  • ${note}`);
    }

    console.log('\n--- Rollback Instructions ---');
    for (const step of report.rollbackInstructions) {
      console.log(`  ${step}`);
    }

    if (!report.validationPassed) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error('\n[Brelvano Migration Error]', (err as Error).message);
    process.exitCode = 1;
  } finally {
    await mongoLifecycle.disconnect();
  }
}

void main();
