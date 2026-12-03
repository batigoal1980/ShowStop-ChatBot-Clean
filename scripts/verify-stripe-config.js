const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

console.log('🔍 Verifying Stripe Configuration...\n');

// Check if Stripe key is set
const stripeKey = process.env.STRIPE_SECRET_KEY;

if (!stripeKey) {
  console.error('❌ STRIPE_SECRET_KEY is not set in .env file');
  console.error('   Please add: STRIPE_SECRET_KEY=sk_live_... to your .env file');
  process.exit(1);
}

console.log('✅ STRIPE_SECRET_KEY found in environment');
console.log(`   Key prefix: ${stripeKey.substring(0, 12)}...`);
console.log(`   Key length: ${stripeKey.length} characters`);

// Check key type
if (stripeKey.startsWith('sk_live_')) {
  console.log('   Key type: LIVE (Production)');
  console.log('   ⚠️  WARNING: Using LIVE key - make sure this is intentional!');
} else if (stripeKey.startsWith('sk_test_')) {
  console.log('   Key type: TEST (Development)');
} else {
  console.log('   ⚠️  WARNING: Key format unexpected');
}

// Try to initialize Stripe SDK
let stripe;
try {
  stripe = require('stripe')(stripeKey);
  console.log('\n✅ Stripe SDK initialized successfully');
} catch (error) {
  console.error('\n❌ Failed to initialize Stripe SDK:', error.message);
  console.error('   Make sure you have run: npm install stripe');
  process.exit(1);
}

// Verify the stripe object has expected methods
if (stripe && typeof stripe.customers === 'object') {
  console.log('✅ Stripe client methods available');
} else {
  console.error('❌ Stripe client not properly initialized');
  process.exit(1);
}

console.log('\n✅ Stripe configuration is valid!');
console.log('\n📝 Next steps:');
console.log('   1. Start your server: npm run dev');
console.log('   2. Test payment endpoints at: http://localhost:5001/api/payment/verify');
console.log('   3. Set up webhooks (see STRIPE_WEBHOOK_SETUP.md)');
console.log('   4. Add STRIPE_WEBHOOK_SECRET to .env when ready\n');

process.exit(0);

