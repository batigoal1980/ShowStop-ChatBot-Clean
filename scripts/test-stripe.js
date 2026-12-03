const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

console.log('🧪 Testing Stripe Configuration...\n');

// Check if Stripe key is set
const stripeKey = process.env.STRIPE_SECRET_KEY;

if (!stripeKey) {
  console.error('❌ STRIPE_SECRET_KEY is not set in .env file');
  process.exit(1);
}

console.log('✅ STRIPE_SECRET_KEY found in environment');
console.log(`   Key prefix: ${stripeKey.substring(0, 12)}...`);

// Try to initialize Stripe
let stripe;
try {
  stripe = require('stripe')(stripeKey);
  console.log('✅ Stripe SDK initialized successfully');
} catch (error) {
  console.error('❌ Failed to initialize Stripe SDK:', error.message);
  console.error('   Make sure you have run: npm install stripe');
  process.exit(1);
}

// Test Stripe API connection by retrieving account info
async function testStripeConnection() {
  try {
    console.log('\n🔄 Testing Stripe API connection...');
    const account = await stripe.account.retrieve();
    console.log('✅ Stripe API connection successful!');
    console.log(`   Account ID: ${account.id}`);
    console.log(`   Country: ${account.country}`);
    console.log(`   Email: ${account.email || 'N/A'}`);
    console.log(`   Type: ${account.type}`);
    
    // Check if it's a live key
    if (stripeKey.startsWith('sk_live_')) {
      console.log('\n⚠️  WARNING: You are using a LIVE Stripe key!');
      console.log('   Make sure this is intentional for production.');
    } else if (stripeKey.startsWith('sk_test_')) {
      console.log('\nℹ️  Using TEST Stripe key (safe for development)');
    }
    
    console.log('\n✅ All Stripe tests passed!');
    process.exit(0);
  } catch (error) {
    console.error('\n❌ Stripe API connection failed:');
    console.error(`   Error: ${error.message}`);
    if (error.type === 'StripeAuthenticationError') {
      console.error('   This usually means the API key is invalid or expired.');
    }
    process.exit(1);
  }
}

testStripeConnection();

