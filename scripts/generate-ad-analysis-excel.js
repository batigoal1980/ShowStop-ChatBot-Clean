#!/usr/bin/env node
/**
 * Generate Ad Analysis Excel Script
 * 
 * This script scans all accounts' ads (500 per account) and uses Gemini LLM
 * to generate 5 columns: Product Name, Collection Name, Concept, Messaging Angle, and Hook.
 * Outputs to Excel with each tab mapping to one brand/account.
 * 
 * Usage:
 *   node scripts/generate-ad-analysis-excel.js [options]
 *   
 * Options:
 *   --max-accounts : Limit number of accounts to process (e.g., --max-accounts=5)
 *   --account-id   : Process only specific account (e.g., --account-id=act_123456)
 */

const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const ExcelJS = require('exceljs');
const path = require('path');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Configuration
const MAX_ADS_PER_ACCOUNT = 200;
const BATCH_SIZE = 50; // Process 50 ads per batch
const MIN_SPEND_THRESHOLD = 50; // Minimum spend in last 30 days to be considered active
const DAYS_BACK = 30; // Look back 30 days for active accounts

// Parse command line arguments
const args = process.argv.slice(2);
const specificAccountId = args.find(arg => arg.startsWith('--account-id='))?.split('=')[1];
const maxAccountsArg = args.find(arg => arg.startsWith('--max-accounts='))?.split('=')[1];
const maxAccounts = maxAccountsArg ? parseInt(maxAccountsArg) : null;

// Prompt for Gemini to analyze batch of ads
const BATCH_ANALYSIS_PROMPT = `You are an expert marketing analyst. Based on the campaign names and ad names provided, analyze each ad and provide the following information in JSON format.

For each ad, return an object with:
{
  "productName": "Product name if identifiable, otherwise empty string",
  "collectionName": "Collection name if identifiable, otherwise empty string",
  "concept": "The overall theme of the ad (e.g., 'Lifestyle showcase', 'Problem-solution', 'Social proof', 'Urgency-driven')",
  "messagingAngle": "The sales angles being used to pitch the product (e.g., 'Value proposition', 'Emotional appeal', 'Feature-focused', 'Price-driven')",
  "hook": "The visual/audio/text used to capture audience in first frame (e.g., 'Attention-grabbing headline', 'Visual contrast', 'Question hook', 'Curiosity gap')"
}

IMPORTANT:
- Return ONLY a valid JSON array, no additional text
- The array must contain exactly {count} objects, one for each ad in the same order
- If product name or collection name cannot be determined, use empty string ""
- Be specific and descriptive for concept, messagingAngle, and hook
- Base your analysis solely on the campaign name and ad name provided
- Use double quotes for all strings in JSON

Ads to analyze:
{adsList}`;

/**
 * Get all accounts (all historical, not just recent)
 */
async function getActiveAccounts() {
  console.log('🔍 Finding all ad accounts...');
  
  let accountFilter = '';
  if (specificAccountId) {
    accountFilter = `AND a.raw_account_id = '${specificAccountId}'`;
    console.log(`   📌 Filtering to specific account: ${specificAccountId}`);
  }

  // Get all accounts that have ads, regardless of date
  const query = `
    SELECT DISTINCT
      a.raw_account_id,
      acc.name as account_name,
      COUNT(DISTINCT a.raw_ad_id) as total_ads
    FROM t_ad a
    LEFT JOIN t_ad_account acc ON acc.raw_account_id = a.raw_account_id
    WHERE 1=1
      ${accountFilter}
    GROUP BY a.raw_account_id, acc.name
    HAVING COUNT(DISTINCT a.raw_ad_id) > 0
    ORDER BY COUNT(DISTINCT a.raw_ad_id) DESC
    ${maxAccounts ? `LIMIT ${maxAccounts}` : ''}
  `;

  const result = await pool.query(query);
  return result.rows;
}

/**
 * Get ads for an account (up to MAX_ADS_PER_ACCOUNT) - all historical ads
 */
async function getAdsForAccount(accountId) {
  const query = `
    SELECT DISTINCT
      a.raw_ad_id,
      a.name as ad_name,
      COALESCE(c.name, 'Unknown Campaign') as campaign_name
    FROM t_ad a
    LEFT JOIN t_ad_campaign c ON a.raw_campaign_id = c.raw_campaign_id
    WHERE a.raw_account_id = $1
    ORDER BY a.raw_ad_id
    LIMIT $2
  `;

  const result = await pool.query(query, [accountId, MAX_ADS_PER_ACCOUNT]);
  return result.rows;
}

/**
 * Analyze batch of ads with Gemini
 */
async function analyzeBatchWithGemini(ads) {
  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash-exp" });
    
    // Build the ads list for the prompt
    const adsList = ads.map((ad, index) => 
      `${index + 1}. Campaign Name: ${ad.campaign_name || 'Unknown Campaign'}\n   Ad Name: ${ad.ad_name || 'Unknown Ad'}`
    ).join('\n\n');
    
    const prompt = BATCH_ANALYSIS_PROMPT
      .replace('{count}', ads.length.toString())
      .replace('{adsList}', adsList);

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const responseText = response.text().trim();

    // Try to extract JSON from response
    let jsonText = responseText;
    
    // Remove markdown code blocks if present
    const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/) || 
                     responseText.match(/```\s*([\s\S]*?)\s*```/);
    if (jsonMatch) {
      jsonText = jsonMatch[1].trim();
    }

    // Try to find JSON array in the response
    const jsonArrayMatch = jsonText.match(/\[[\s\S]*\]/);
    if (jsonArrayMatch) {
      jsonText = jsonArrayMatch[0];
    }

    const analyses = JSON.parse(jsonText);
    
    // Ensure we have the right number of results
    if (!Array.isArray(analyses) || analyses.length !== ads.length) {
      throw new Error(`Expected ${ads.length} analyses, got ${analyses?.length || 0}`);
    }
    
    // Map results to the expected format
    return analyses.map((analysis, index) => ({
      ad: ads[index],
      productName: analysis.productName || '',
      collectionName: analysis.collectionName || '',
      concept: analysis.concept || '',
      messagingAngle: analysis.messagingAngle || '',
      hook: analysis.hook || ''
    }));
  } catch (error) {
    console.error(`Error analyzing batch with Gemini: ${error.message}`);
    // Return error results for all ads in batch
    return ads.map(ad => ({
      ad: ad,
      productName: '',
      collectionName: '',
      concept: `ERROR: ${error.message}`,
      messagingAngle: '',
      hook: ''
    }));
  }
}

/**
 * Process a single account
 */
async function processAccount(account, accountIndex, totalAccounts, workbook, outputPath) {
  const { raw_account_id: accountId, account_name: accountName } = account;
  
  console.log(`\n📊 Processing ${accountIndex + 1}/${totalAccounts}: ${accountId}`);
  console.log(`   📈 Account: ${accountName || 'Unknown'}`);
  
  // Create worksheet for this account
  const safeSheetName = (accountName || `Account_${accountId}`)
    .replace(/[\\\/\?\*\[\]]/g, '_') // Remove invalid Excel sheet name characters
    .substring(0, 31); // Excel sheet names are limited to 31 characters
  
  const worksheet = workbook.addWorksheet(safeSheetName);
  
  // Set up Excel columns
  worksheet.columns = [
    { header: 'Campaign Name', key: 'campaignName', width: 30 },
    { header: 'Ad Name', key: 'adName', width: 40 },
    { header: 'Product Name', key: 'productName', width: 30 },
    { header: 'Collection Name', key: 'collectionName', width: 30 },
    { header: 'Concept', key: 'concept', width: 50 },
    { header: 'Messaging Angle', key: 'messagingAngle', width: 50 },
    { header: 'Hook', key: 'hook', width: 50 }
  ];

  // Style header row
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E0E0' }
  };

  // Enable text wrapping for description columns
  const descriptionColumns = ['concept', 'messagingAngle', 'hook'];
  descriptionColumns.forEach(colKey => {
    const col = worksheet.getColumn(colKey);
    col.alignment = { wrapText: true, vertical: 'top' };
  });

  // Get ads for this account (all historical ads, up to 500)
  console.log(`   🔍 Fetching all historical ads (up to ${MAX_ADS_PER_ACCOUNT})...`);
  const ads = await getAdsForAccount(accountId);
  
  if (ads.length === 0) {
    console.log(`   ⚠️  No ads found for this account`);
    worksheet.addRow({
      campaignName: 'No ads found',
      adName: '',
      productName: '',
      collectionName: '',
      concept: '',
      messagingAngle: '',
      hook: ''
    });
    return;
  }

  console.log(`   ✅ Found ${ads.length} ads to analyze`);

  let processedCount = 0;
  let errorCount = 0;

  // Process ads in batches
  const totalBatches = Math.ceil(ads.length / BATCH_SIZE);
  
  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex++) {
    const startIndex = batchIndex * BATCH_SIZE;
    const endIndex = Math.min(startIndex + BATCH_SIZE, ads.length);
    const batch = ads.slice(startIndex, endIndex);
    
    console.log(`   📊 Processing batch ${batchIndex + 1}/${totalBatches}: ads ${startIndex + 1}-${endIndex} (${batch.length} ads)...`);

    try {
      // Analyze batch with Gemini
      const results = await analyzeBatchWithGemini(batch);

      // Add rows to Excel
      for (const result of results) {
        worksheet.addRow({
          campaignName: result.ad.campaign_name || 'Unknown Campaign',
          adName: result.ad.ad_name,
          productName: result.productName,
          collectionName: result.collectionName,
          concept: result.concept,
          messagingAngle: result.messagingAngle,
          hook: result.hook
        });

        if (result.concept.startsWith('ERROR:')) {
          errorCount++;
        } else {
          processedCount++;
        }
      }

      // Save Excel file after each batch completion
      try {
        await workbook.xlsx.writeFile(outputPath);
        console.log(`   💾 Excel file updated (${processedCount + errorCount}/${ads.length} ads processed)`);
      } catch (saveError) {
        console.error(`   ⚠️  Failed to save Excel file: ${saveError.message}`);
      }

      // Add delay to avoid rate limiting (2 seconds between batches)
      if (batchIndex < totalBatches - 1) {
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

    } catch (error) {
      console.error(`   ❌ Error processing batch ${batchIndex + 1}: ${error.message}`);
      errorCount += batch.length;
      
      // Still add rows with error info
      for (const ad of batch) {
        worksheet.addRow({
          campaignName: ad.campaign_name || 'Unknown Campaign',
          adName: ad.ad_name,
          productName: '',
          collectionName: '',
          concept: `ERROR: ${error.message}`,
          messagingAngle: '',
          hook: ''
        });
      }
      
      // Save Excel file even after error batch
      try {
        await workbook.xlsx.writeFile(outputPath);
        console.log(`   💾 Excel file updated (${processedCount + errorCount}/${ads.length} ads processed)`);
      } catch (saveError) {
        console.error(`   ⚠️  Failed to save Excel file: ${saveError.message}`);
      }
    }
  }

  console.log(`   ✅ Completed: ${processedCount} successful, ${errorCount} errors`);
}

/**
 * Main function
 */
async function generateAdAnalysisExcel() {
  const workbook = new ExcelJS.Workbook();
  
  // Define output path
  const outputPath = path.join(__dirname, '..', `ad-analysis-${Date.now()}.xlsx`);
  
  try {
    console.log('🚀 Starting Ad Analysis Excel Generation');
    console.log('==========================================');
    console.log(`📊 Account Selection: ALL accounts with ads (all historical)`);
    console.log(`📊 Ad Selection: ALL historical ads (up to ${MAX_ADS_PER_ACCOUNT} per account)`);
    console.log(`📄 Excel file will be saved to: ${outputPath}`);
    console.log('');

    // Get active accounts
    const accounts = await getActiveAccounts();
    
    if (accounts.length === 0) {
      console.log('❌ No active accounts found matching criteria');
      return;
    }

    console.log(`✅ Found ${accounts.length} accounts to process:`);
    accounts.forEach((account, index) => {
      console.log(`   ${index + 1}. ${account.raw_account_id} - ${account.account_name || 'Unknown'} (${account.total_ads} total ads)`);
    });
    console.log('');

    // Process each account
    for (let i = 0; i < accounts.length; i++) {
      await processAccount(accounts[i], i, accounts.length, workbook, outputPath);
      
      // Small delay between accounts
      if (i < accounts.length - 1) {
        console.log('   ⏳ Waiting 3 seconds before next account...');
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }

    // Final save
    await workbook.xlsx.writeFile(outputPath);
    console.log(`\n✨ Excel file finalized: ${outputPath}`);
    console.log(`\n📊 Summary:`);
    console.log(`   ✅ Processed ${accounts.length} accounts`);
    console.log(`   📄 Excel file: ${outputPath}`);

  } catch (error) {
    console.error('❌ Fatal error:', error);
    
    // Save Excel file even if there's an error (so we don't lose progress)
    try {
      console.log(`\n💾 Saving Excel file with partial results...`);
      await workbook.xlsx.writeFile(outputPath);
      console.log(`✨ Excel file saved to: ${outputPath} (partial results)`);
    } catch (saveError) {
      console.error('❌ Failed to save Excel file:', saveError.message);
    }
    
    throw error;
  } finally {
    await pool.end();
  }
}

// Run the script
if (require.main === module) {
  generateAdAnalysisExcel()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateAdAnalysisExcel };

