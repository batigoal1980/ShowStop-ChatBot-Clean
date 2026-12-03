require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function checkUserStatus(email = 'user@example.com') {
  try {
    const result = await pool.query(
      `SELECT id, email, has_paid, next_billing_date, stripe_customer_id, updated_at
       FROM users 
       WHERE email = $1`,
      [email]
    );
    
    if (result.rows.length === 0) {
      console.log(`❌ User not found: ${email}`);
      return;
    }
    
    const user = result.rows[0];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    let hasAccess = user.has_paid === true;
    let gracePeriodInfo = '';
    
    if (!hasAccess && user.next_billing_date) {
      const billingDate = new Date(user.next_billing_date);
      billingDate.setHours(0, 0, 0, 0);
      hasAccess = today <= billingDate;
      
      if (hasAccess) {
        const daysLeft = Math.ceil((billingDate - today) / (1000 * 60 * 60 * 24));
        gracePeriodInfo = ` (Grace period: ${daysLeft} days left until ${user.next_billing_date})`;
      } else {
        gracePeriodInfo = ` (Grace period expired on ${user.next_billing_date})`;
      }
    }
    
    console.log(`\n👤 User Status: ${email}`);
    console.log('='.repeat(50));
    console.log(`   ID: ${user.id}`);
    console.log(`   Has Paid: ${user.has_paid}`);
    console.log(`   Next Billing Date: ${user.next_billing_date || 'Not set'}`);
    console.log(`   Stripe Customer ID: ${user.stripe_customer_id || 'Not set'}`);
    console.log(`   Last Updated: ${user.updated_at}`);
    console.log(`   ✅ Has Access: ${hasAccess}${gracePeriodInfo}`);
    console.log('');
    
  } catch (error) {
    console.error('❌ Error:', error.message);
  } finally {
    await pool.end();
  }
}

const email = process.argv[2] || 'user@example.com';
checkUserStatus(email);




