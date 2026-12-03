# Testing Subscription Events Locally

## Prerequisites

1. **Stripe CLI running** (in a separate terminal):
   ```bash
   stripe listen --forward-to localhost:5001/api/payment/webhook
   ```

2. **Server running**:
   ```bash
   npm run dev
   ```

## Test Scenarios

### 1. Test Subscription Creation (Enable Payment)

This simulates a user subscribing to your service.

```bash
stripe trigger customer.subscription.created
```

**Expected behavior:**
- Webhook received: `customer.subscription.created`
- User unlocked: `has_paid = true`
- Next billing date set (1 month from `current_period_end`)
- Log: `✅ User X unlocked via subscription`
- Log: `📅 Next billing date: YYYY-MM-DD`

**Verify:**
```bash
node scripts/check-user-payment-status.js user@example.com
```

Should show:
- `Has Paid: true`
- `Next Billing Date: [future date]`
- `Has Access: true`

### 2. Test Subscription Cancellation (Grace Period)

This simulates a user cancelling their subscription.

```bash
stripe trigger customer.subscription.deleted
```

**Expected behavior:**
- Webhook received: `customer.subscription.deleted`
- User payment status: `has_paid = false`
- Next billing date preserved (grace period continues)
- Log: `⚠️ User X subscription canceled`
- Log: `📅 Grace period until: YYYY-MM-DD`

**Verify:**
```bash
node scripts/check-user-payment-status.js user@example.com
```

Should show:
- `Has Paid: false`
- `Next Billing Date: [future date]`
- `Has Access: true` (within grace period)
- `Grace period: X days left until [date]`

### 3. Test Subscription Update

This simulates a subscription being updated (e.g., plan change).

```bash
stripe trigger customer.subscription.updated
```

**Expected behavior:**
- Webhook received: `customer.subscription.updated`
- If status is `active`: User remains unlocked
- Next billing date updated if `current_period_end` changed

### 4. Test One-Time Payment

This simulates a one-time payment (not subscription).

```bash
stripe trigger checkout.session.completed
```

**Expected behavior:**
- Webhook received: `checkout.session.completed`
- User unlocked: `has_paid = true`
- Next billing date set to 1 month from today
- Log: `✅ User X unlocked successfully`
- Log: `📅 Next billing date: YYYY-MM-DD`

## Testing Grace Period Logic

### Scenario: User cancels mid-cycle

1. **Set up subscription** (or one-time payment):
   ```bash
   stripe trigger checkout.session.completed
   ```
   - User gets `has_paid = true`
   - `next_billing_date = [1 month from today]`

2. **Check status**:
   ```bash
   node scripts/check-user-payment-status.js user@example.com
   ```
   - Should show `Has Paid: true`

3. **Cancel subscription**:
   ```bash
   stripe trigger customer.subscription.deleted
   ```
   - User gets `has_paid = false`
   - `next_billing_date` remains the same

4. **Check status again**:
   ```bash
   node scripts/check-user-payment-status.js user@example.com
   ```
   - Should show `Has Paid: false`
   - Should show `Has Access: true` (grace period active)
   - Should show days remaining in grace period

5. **Test access**:
   - Try to generate ideas or add videos
   - Should work (grace period active)
   - Check `/api/payment/verify` endpoint
   - Should return `hasPaid: true` (within grace period)

## Monitoring

Watch your server logs for:
- `✅ Webhook received: customer.subscription.*`
- `💳 Processing customer.subscription.*`
- `✅ User X unlocked via subscription`
- `⚠️ User X subscription canceled`
- `📅 Next billing date: ...`
- `📅 Grace period until: ...`

## Troubleshooting

### Webhook not received?
- Make sure `stripe listen` is running
- Check webhook secret is set in `.env`
- Verify server is running on port 5001

### User not found?
- Test webhook uses `stripe@example.com` by default
- This is mapped to `user@example.com` in development
- Check server logs for mapping confirmation

### Grace period not working?
- Verify `next_billing_date` is set in database
- Check date format (should be YYYY-MM-DD)
- Ensure `userHasAccess()` function is being called
- Check server logs for grace period calculations




