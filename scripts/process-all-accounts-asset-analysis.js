#!/usr/bin/env node
/**
 * Batch process Asset Analysis asset labeling for multiple accounts
 * Designed to run as a cron job at midnight PST
 */

const { spawn } = require('child_process');
const path = require('path');

const ACCOUNTS = [
  { id: 'act_1000000000000003', name: 'Account 1' },
  { id: 'act_1000000000000006', name: 'Account 2' },
  { id: 'act_1000000000000001', name: 'Account 3 (Original)' }
];

const DAYS_BACK = 90;

function runScriptForAccount(accountId, daysBack) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, 'asset-labeling-cron.js');
    const child = spawn('node', [scriptPath, accountId, daysBack.toString()], {
      env: { ...process.env, ACCOUNT_ID: accountId, DAYS_BACK: daysBack.toString() },
      stdio: 'inherit'
    });

    child.on('close', (code) => {
      if (code === 0) {
        resolve({ success: true, code });
      } else {
        reject({ success: false, code });
      }
    });

    child.on('error', (error) => {
      reject({ success: false, error: error.message });
    });
  });
}

async function processAllAccounts() {
  console.log('🚀 Starting batch Asset Analysis asset labeling');
  console.log(`📅 Processing last ${DAYS_BACK} days for ${ACCOUNTS.length} accounts\n`);
  console.log(`⏰ Started at: ${new Date().toISOString()}\n`);

  const results = [];

  for (let i = 0; i < ACCOUNTS.length; i++) {
    const account = ACCOUNTS[i];
    console.log(`\n${'='.repeat(80)}`);
    console.log(`📊 Processing ${i + 1}/${ACCOUNTS.length}: ${account.name} (${account.id})`);
    console.log(`${'='.repeat(80)}\n`);

    try {
      await runScriptForAccount(account.id, DAYS_BACK);
      results.push({
        account: account.name,
        accountId: account.id,
        success: true
      });

      console.log(`\n✅ Completed ${account.name}`);

      // Wait 5 seconds between accounts to avoid rate limiting
      if (i < ACCOUNTS.length - 1) {
        console.log('\n⏳ Waiting 5 seconds before next account...\n');
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    } catch (error) {
      console.error(`\n❌ Error processing ${account.name}:`, error);
      results.push({
        account: account.name,
        accountId: account.id,
        success: false,
        error: error.error || error.message || 'Unknown error'
      });
    }
  }

  // Print summary
  console.log(`\n${'='.repeat(80)}`);
  console.log('📊 FINAL SUMMARY');
  console.log(`${'='.repeat(80)}\n`);

  let successCount = 0;
  let failureCount = 0;

  results.forEach(result => {
    if (result.success) {
      console.log(`✅ ${result.account} (${result.accountId}): Success`);
      successCount++;
    } else {
      console.log(`❌ ${result.account} (${result.accountId}): Failed`);
      if (result.error) {
        console.log(`   Error: ${result.error}`);
      }
      failureCount++;
    }
  });

  console.log(`\n📈 TOTALS:`);
  console.log(`  ✅ Successful: ${successCount}`);
  console.log(`  ❌ Failed: ${failureCount}`);
  console.log(`\n⏰ Completed at: ${new Date().toISOString()}`);

  return {
    successCount,
    failureCount,
    results
  };
}

// Run the script
if (require.main === module) {
  processAllAccounts()
    .then((summary) => {
      console.log('\n🎉 Batch processing completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Batch processing failed:', error);
      process.exit(1);
    });
}

module.exports = { processAllAccounts };

