# Payment Status Logic Explanation

## Overview

The system uses **two separate concepts**:
- `hasPaid`: Whether the user has an active paid subscription
- `hasAccess`: Whether the user can access paid features (includes grace period)

## Logic Flow

### Step 1: Get Base Status from Database

```javascript
// From database
actualHasPaid = userData.has_paid === true;  // true/false
actualNextBillingDate = userData.next_billing_date;  // Date string or null
```

### Step 2: Verify with Stripe (if customer exists)

If user has `stripe_customer_id`:

1. **Fetch subscriptions from Stripe:**
   ```javascript
   subscriptions = stripe.subscriptions.list({ customer, status: 'all' })
   ```

2. **Find active subscriptions:**
   ```javascript
   activeSubscriptions = subscriptions.filter(sub => 
     sub.status === 'active' || sub.status === 'trialing'
   )
   ```

3. **Check if subscription is scheduled to cancel:**
   ```javascript
   if (subscription.cancel_at_period_end === true) {
     // Subscription is active BUT scheduled to cancel
     actualHasPaid = false;  // User is in grace period
   } else {
     // Subscription is truly active
     actualHasPaid = true;
   }
   ```

4. **Update database to match Stripe** (sync if out of date)

### Step 3: Calculate Grace Period

```javascript
// Start with hasPaid status
hasAccess = actualHasPaid === true;

// If NOT paid, check for grace period
if (!hasAccess && actualNextBillingDate) {
  billingDate = new Date(actualNextBillingDate);
  today = new Date(); // Set to midnight
  
  // Grace period = today is before or equal to billing date
  gracePeriodActive = today <= billingDate;
  
  if (gracePeriodActive) {
    hasAccess = true;  // Grant access during grace period
    gracePeriodDays = Math.ceil((billingDate - today) / (1000 * 60 * 60 * 24));
  }
}
```

## Key Points

### `hasPaid` vs `hasAccess`

- **`hasPaid: true`** = User has active subscription (not cancelled)
- **`hasPaid: false`** = User subscription is cancelled or expired
- **`hasAccess: true`** = User can use paid features (either paid OR in grace period)
- **`gracePeriodActive: true`** = User is in grace period (cancelled but still has access)

### Grace Period Scenarios

**Scenario 1: User cancels subscription**
```
hasPaid: false
nextBillingDate: "2026-02-03"
gracePeriodActive: true (if today <= 2026-02-03)
hasAccess: true (because gracePeriodActive)
```

**Scenario 2: Grace period expired**
```
hasPaid: false
nextBillingDate: "2026-02-03" (past date)
gracePeriodActive: false (today > 2026-02-03)
hasAccess: false
```

**Scenario 3: Active subscription**
```
hasPaid: true
nextBillingDate: "2026-02-03"
gracePeriodActive: false
hasAccess: true (because hasPaid)
```

**Scenario 4: Subscription scheduled to cancel**
```
Stripe: status="active", cancel_at_period_end=true
hasPaid: false (because cancel_at_period_end=true)
nextBillingDate: "2026-02-03"
gracePeriodActive: true
hasAccess: true
```

## Response Structure

```json
{
  "success": true,
  "hasPaid": false,              // Active subscription? (false if cancelled)
  "hasAccess": true,             // Can use paid features? (true if paid OR grace period)
  "nextBillingDate": "2026-02-03", // When subscription ends/ended
  "gracePeriodActive": true,     // Currently in grace period?
  "gracePeriodDays": 31,        // Days remaining in grace period
  "stripeCustomerId": "cus_...",
  "lastUpdated": "2026-01-03T..."
}
```

## Usage in Code

**For checking access:**
```javascript
// ✅ CORRECT: Use hasAccess (includes grace period)
if (subscriptionStatus.hasAccess) {
  // User can use paid features
}

// ❌ WRONG: Don't use hasPaid alone (misses grace period)
if (subscriptionStatus.hasPaid) {
  // This misses users in grace period!
}
```

**For UI display:**
```javascript
// Show payment status
if (subscriptionStatus.hasPaid) {
  // "Active" badge
} else if (subscriptionStatus.gracePeriodActive) {
  // "Grace Period" badge
} else {
  // "Inactive" badge
}
```

## Summary

- **`hasPaid`** = Subscription status (true = active, false = cancelled/expired)
- **`hasAccess`** = Can use features? (true = paid OR grace period)
- **`gracePeriodActive`** = Currently in grace period? (true = cancelled but access until billing date)

**Always use `hasAccess` for feature gating, not `hasPaid`!**

