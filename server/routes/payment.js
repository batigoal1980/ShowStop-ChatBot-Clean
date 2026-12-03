const express = require('express');
const router = express.Router();
const { Pool } = require('pg');
const EmailAuthService = require('../services/emailAuth');
require('dotenv').config();

// Stripe SDK (install with: npm install stripe)
let stripe;
try {
  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (stripeKey) {
    stripe = require('stripe')(stripeKey);
    // Log which mode we're in
    if (stripeKey.startsWith('sk_test_')) {
      console.log('✅ Stripe initialized in TEST mode (safe for development)');
    } else if (stripeKey.startsWith('sk_live_')) {
      console.log('⚠️  Stripe initialized in LIVE mode (will charge real money!)');
      if (process.env.NODE_ENV !== 'production') {
        console.warn('⚠️  WARNING: Using LIVE key in non-production environment!');
      }
    }
  } else {
    console.warn('⚠️ STRIPE_SECRET_KEY not set');
    stripe = null;
  }
} catch (error) {
  console.warn('⚠️ Stripe SDK not installed. Run: npm install stripe');
  stripe = null;
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize email auth service
const emailAuth = new EmailAuthService();

/**
 * GET /api/payment/status
 * Get user's payment and subscription status including grace period
 */
router.get('/status', async (req, res) => {
  try {
    // Get user from session
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid session'
      });
    }

    // Get user payment status and billing info
    const userResult = await pool.query(
      `SELECT id, email, has_paid, next_billing_date, stripe_customer_id, updated_at, is_designer_partner, designer_partner_benefits_until
       FROM users 
       WHERE id = $1`,
      [user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const userData = userResult.rows[0];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    // Check if user is whitelisted (bypasses payment requirements)
    const whitelistedEmails = (process.env.WHITELISTED_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const isWhitelisted = userData.email && whitelistedEmails.includes(userData.email.toLowerCase());
    
    // Check if user is a designer partner with active benefits
    let hasDesignerPartnerBenefits = false;
    if (userData.is_designer_partner === true && userData.designer_partner_benefits_until) {
      const benefitsDate = new Date(userData.designer_partner_benefits_until);
      benefitsDate.setHours(0, 0, 0, 0);
      hasDesignerPartnerBenefits = today <= benefitsDate;
    }
    
    if (isWhitelisted || hasDesignerPartnerBenefits) {
      const reason = isWhitelisted ? 'whitelisted' : 'designer_partner';
      console.log(`✅ User ${userData.email} is ${reason} - returning hasPaid: true`);
      return res.json({
        success: true,
        hasPaid: true,
        hasAccess: true,
        nextBillingDate: null,
        gracePeriodActive: false,
        gracePeriodDays: null,
        stripeCustomerId: userData.stripe_customer_id,
        lastUpdated: userData.updated_at,
        isWhitelisted: isWhitelisted,
        isDesignerPartner: hasDesignerPartnerBenefits,
        designerPartnerBenefitsUntil: hasDesignerPartnerBenefits ? userData.designer_partner_benefits_until : null
      });
    }
    
    // Check actual Stripe subscription status to verify database status
    let actualHasPaid = userData.has_paid === true;
    let actualNextBillingDate = userData.next_billing_date;
    let cancelAtPeriodEnd = false;
    
    if (userData.stripe_customer_id && stripe) {
      try {
        // Get actual subscription status from Stripe
        // Expand to get all fields including cancel_at_period_end
        const subscriptions = await stripe.subscriptions.list({
          customer: userData.stripe_customer_id,
          status: 'all', // Get all subscriptions (active, cancelled, etc.)
          limit: 100,
          expand: ['data.default_payment_method'] // Expand to ensure we get all fields
        });
        
        // Find the most recent active subscription
        const activeSubscriptions = subscriptions.data.filter(sub => 
          sub.status === 'active' || sub.status === 'trialing'
        );
        
        if (activeSubscriptions.length > 0) {
          // Use the subscription with the latest current_period_end
          const latestSubscription = activeSubscriptions.reduce((latest, sub) => {
            if (!latest) return sub;
            const latestEnd = latest.current_period_end || 0;
            const subEnd = sub.current_period_end || 0;
            return subEnd > latestEnd ? sub : latest;
          }, null);
          
          // Log subscription details for debugging
          console.log(`   📋 Subscription ${latestSubscription.id} details:`, {
            status: latestSubscription.status,
            cancel_at_period_end: latestSubscription.cancel_at_period_end,
            current_period_end: latestSubscription.current_period_end,
            canceled_at: latestSubscription.canceled_at
          });
          
          // Check if subscription is scheduled to cancel (cancel_at_period_end = true)
          // Even though status is "active", if cancel_at_period_end is true, treat as cancelled
          if (latestSubscription.cancel_at_period_end === true) {
            console.log(`   ⚠️ Subscription ${latestSubscription.id} is scheduled to cancel at period end`);
            actualHasPaid = false; // Subscription is cancelled (grace period)
            cancelAtPeriodEnd = true;
            
            // Update database to match Stripe status (if it's out of sync)
            if (userData.has_paid === true) {
              console.log(`   🔄 Syncing database: setting has_paid = false to match Stripe cancellation`);
              await pool.query(
                `UPDATE users 
                 SET has_paid = false,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [userData.id]
              );
              // Update userData for this request
              userData.has_paid = false;
            }
          } else {
            // Subscription is truly active (not scheduled to cancel)
            actualHasPaid = latestSubscription.status === 'active' || latestSubscription.status === 'trialing';
            
            // Update database to match Stripe status (if it's out of sync)
            if (userData.has_paid === false && actualHasPaid === true) {
              console.log(`   🔄 Syncing database: setting has_paid = true to match Stripe active status`);
              await pool.query(
                `UPDATE users 
                 SET has_paid = true,
                     first_paid_at = COALESCE(first_paid_at, CURRENT_TIMESTAMP),
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $1`,
                [userData.id]
              );
              // Update userData for this request
              userData.has_paid = true;
            }
          }
          
          if (latestSubscription.current_period_end) {
            const billingDate = new Date(latestSubscription.current_period_end * 1000);
            actualNextBillingDate = billingDate.toISOString().split('T')[0];
            
            // Also update next_billing_date in database if different
            if (userData.next_billing_date !== actualNextBillingDate) {
              await pool.query(
                `UPDATE users 
                 SET next_billing_date = $1,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = $2`,
                [actualNextBillingDate, userData.id]
              );
            }
          }
          
          // If there are duplicate subscriptions, log it
          if (activeSubscriptions.length > 1) {
            console.warn(`⚠️ User ${userData.id} has ${activeSubscriptions.length} active subscriptions`);
          }
        } else {
          // No active subscriptions in Stripe, but database says paid
          // This might be a cancelled subscription - check if in grace period
          actualHasPaid = false;
        }
      } catch (error) {
        console.warn('Error checking Stripe subscription status:', error.message);
        // Fall back to database status if Stripe check fails
      }
    }
    
    let hasAccess = actualHasPaid === true;
    let gracePeriodDays = null;
    let gracePeriodActive = false;
    
    if (!hasAccess && actualNextBillingDate) {
      const billingDate = new Date(actualNextBillingDate);
      billingDate.setHours(0, 0, 0, 0);
      gracePeriodActive = today <= billingDate;
      
      if (gracePeriodActive) {
        hasAccess = true;
        gracePeriodDays = Math.ceil((billingDate - today) / (1000 * 60 * 60 * 24));
      }
    }

    // Log the final status for debugging
    console.log(`📊 Payment status for user ${userData.id}:`, {
      hasPaid: actualHasPaid,
      hasAccess: hasAccess,
      gracePeriodActive: gracePeriodActive,
      nextBillingDate: actualNextBillingDate
    });

    return res.json({
      success: true,
      hasPaid: actualHasPaid,
      hasAccess: hasAccess,
      nextBillingDate: actualNextBillingDate,
      gracePeriodActive: gracePeriodActive,
      gracePeriodDays: gracePeriodDays,
      cancelAtPeriodEnd: cancelAtPeriodEnd,
      stripeCustomerId: userData.stripe_customer_id,
      lastUpdated: userData.updated_at
    });
  } catch (error) {
    console.error('Error getting payment status:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to get payment status'
    });
  }
});

/**
 * Helper function to get price ID from payment link
 * This ensures we use the same price as the Stripe Buy Button/Payment Link
 */
async function getPriceFromPaymentLink() {
  try {
    if (!stripe) return null;
    
    // Payment link ID from: https://buy.stripe.com/00weVcekS5OS33101X5c402
    // Actual payment link ID from Stripe: plink_1SkSvVAeviOcJnAyvINkq17s
    const paymentLinkId = process.env.STRIPE_PAYMENT_LINK_ID || 'plink_1SkSvVAeviOcJnAyvINkq17s';
    
    // Try to retrieve payment link
    let paymentLink;
    try {
      // Try direct retrieval first (most reliable)
      try {
        paymentLink = await stripe.paymentLinks.retrieve(paymentLinkId);
      } catch (e) {
        // If direct retrieval fails, try listing and finding by URL
        const paymentLinks = await stripe.paymentLinks.list({ limit: 100 });
        paymentLink = paymentLinks.data.find(link => 
          link.url && (link.url.includes('00weVcekS5OS33101X5c402') || link.id === paymentLinkId)
        );
      }
    } catch (error) {
      console.warn('Error retrieving payment link:', error.message);
      return null;
    }
    
    if (!paymentLink) {
      console.warn('Payment link not found, using fallback price configuration');
      return null;
    }
    
    // Extract price ID from payment link
    // Payment links have line_items that need to be retrieved separately
    try {
      // Try to retrieve line items for the payment link
      const lineItems = await stripe.paymentLinks.listLineItems(paymentLinkId, { limit: 10 });
      
      if (lineItems && lineItems.data && lineItems.data.length > 0) {
        const priceId = lineItems.data[0].price?.id;
        if (priceId) {
          console.log('✅ Using price ID from payment link:', priceId);
          return priceId;
        }
      }
      
      // Fallback: check if payment link has line_items directly (some API versions)
      if (paymentLink.line_items && Array.isArray(paymentLink.line_items) && paymentLink.line_items.length > 0) {
        const priceId = typeof paymentLink.line_items[0] === 'string' 
          ? paymentLink.line_items[0] 
          : paymentLink.line_items[0].price?.id || paymentLink.line_items[0].price;
        if (priceId) {
          console.log('✅ Using price ID from payment link:', priceId);
          return priceId;
        }
      }
    } catch (error) {
      console.warn('Error extracting price from payment link:', error.message);
      // If listLineItems doesn't exist, try alternative approach
      if (paymentLink.line_items) {
        const priceId = paymentLink.line_items[0]?.price || paymentLink.line_items[0];
        if (priceId && typeof priceId === 'string' && priceId.startsWith('price_')) {
          console.log('✅ Using price ID from payment link (fallback):', priceId);
          return priceId;
        }
      }
    }
    
    return null;
  } catch (error) {
    console.warn('Error retrieving payment link:', error.message);
    return null;
  }
}

/**
 * GET /api/payment/get-price-id
 * Helper endpoint to retrieve the price ID from your payment link
 * This helps you find the correct price ID to set in STRIPE_PRICE_ID env var
 */
router.get('/get-price-id', async (req, res) => {
  try {
    if (!stripe) {
      return res.status(500).json({
        success: false,
        error: 'Stripe not configured'
      });
    }

    const priceId = process.env.STRIPE_PRICE_ID;
    if (priceId) {
      return res.json({
        success: true,
        priceId: priceId,
        source: 'environment_variable',
        message: 'Price ID found in STRIPE_PRICE_ID environment variable'
      });
    }

    // Try to get from payment link
    const paymentLinkPriceId = await getPriceFromPaymentLink();
    if (paymentLinkPriceId) {
      return res.json({
        success: true,
        priceId: paymentLinkPriceId,
        source: 'payment_link',
        message: 'Price ID retrieved from payment link. Add this to your .env file as STRIPE_PRICE_ID',
        envVar: `STRIPE_PRICE_ID=${paymentLinkPriceId}`
      });
    }

    // List all prices to help user find the right one
    try {
      const prices = await stripe.prices.list({ limit: 10, active: true });
      return res.json({
        success: false,
        message: 'Could not automatically find price ID. Here are your active prices:',
        prices: prices.data.map(p => ({
          id: p.id,
          amount: p.unit_amount ? `$${(p.unit_amount / 100).toFixed(2)}` : 'N/A',
          currency: p.currency,
          interval: p.recurring?.interval || 'one-time',
          product: p.product
        })),
        instructions: 'Find the price that matches your Buy Button and add it to .env as STRIPE_PRICE_ID'
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: 'Could not retrieve price information',
        message: 'Please manually find your Price ID from Stripe Dashboard → Products and add it to .env as STRIPE_PRICE_ID'
      });
    }
  } catch (error) {
    console.error('Error getting price ID:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to get price ID'
    });
  }
});

/**
 * POST /api/payment/create-checkout
 * Create a Stripe checkout session with user ID in metadata
 * This ensures we can link payment to user even if emails don't match
 * Uses the same price/product configuration as the Stripe Buy Button
 */
router.post('/create-checkout', async (req, res) => {
  try {
    // Get user from session
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid session'
      });
    }

    if (!stripe) {
      return res.status(500).json({
        success: false,
        error: 'Stripe not configured'
      });
    }

    // Get frontend URL for redirects
    // Priority: FRONTEND_URL env var > origin header (if port 3000) > referer (if port 3000) > default
    let baseUrl;
    
    if (process.env.FRONTEND_URL) {
      baseUrl = process.env.FRONTEND_URL.replace(/\/$/, '');
    } else {
      // Try to get from origin header
      const origin = req.headers.origin;
      if (origin && (origin.includes(':3000') || !origin.includes(':5001'))) {
        baseUrl = origin.replace(/\/$/, '');
      } else {
        // Try referer
        const referer = req.headers.referer;
        if (referer) {
          const refererUrl = referer.split('/').slice(0, 3).join('/');
          if (refererUrl.includes(':3000') || (!refererUrl.includes(':5001') && refererUrl.includes('localhost'))) {
            baseUrl = refererUrl.replace(/\/$/, '');
          }
        }
      }
      
      // Default to frontend URL (port 3000) if not found
      if (!baseUrl) {
        baseUrl = 'http://localhost:3000';
      }
      
      // Ensure we're using port 3000 for localhost (not 5001)
      if (baseUrl.includes('localhost:5001') || baseUrl.includes('127.0.0.1:5001')) {
        baseUrl = baseUrl.replace(':5001', ':3000');
      }
    }
    
    console.log('🔗 Frontend URL for redirect:', baseUrl);
    
    // Try to get price ID from payment link (to match Buy Button configuration)
    // Or use environment variable, or fall back to price_data
    let lineItems;
    const priceId = process.env.STRIPE_PRICE_ID || await getPriceFromPaymentLink();
    
    if (priceId) {
      // Use the actual price ID from the Buy Button/Payment Link
      lineItems = [
        {
          price: priceId,
          quantity: 1,
        },
      ];
      console.log('✅ Using price ID:', priceId);
    } else {
      // Fallback: Use price_data matching Payment Link configuration
      // "Basic Plan (Founding Customer Pricing)" - $30.00 USD / month
      lineItems = [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: 'Basic Plan (Founding Customer Pricing)',
              description: 'Unlimited videos and idea generations'
            },
            unit_amount: 3000, // $30.00 in cents - matches Payment Link
            recurring: {
              interval: 'month'
            },
            tax_behavior: 'exclusive' // Tax not included in price (matches Payment Link setting)
          },
          quantity: 1,
        },
      ];
      console.log('⚠️ Using price_data fallback - consider setting STRIPE_PRICE_ID env var for exact match');
    }
    
    // Create checkout session with user ID in metadata
    // Configuration matches Payment Link settings:
    // - Product: "Basic Plan (Founding Customer Pricing)"
    // - Price: $30.00 USD / month
    // - Tax: Collect automatically (enabled)
    // - Payment methods: Card, Apple Pay, Klarna, Link, Cash App Pay, Amazon Pay
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'], // Stripe Checkout automatically supports Apple Pay, Link, etc. when available
      line_items: lineItems,
      mode: 'subscription',
      success_url: `${baseUrl}/trend-spotter?payment=success`,
      cancel_url: `${baseUrl}/trend-spotter?payment=cancelled`,
      customer_email: user.email, // Pre-fill with user's email
      automatic_tax: {
        enabled: true // Collect tax automatically (matches Payment Link setting)
      },
      metadata: {
        user_id: user.id.toString(),
        user_email: user.email
      },
      client_reference_id: user.id.toString(), // Also store in client_reference_id
    });

    return res.json({
      success: true,
      sessionId: session.id,
      url: session.url
    });
  } catch (error) {
    console.error('Error creating checkout session:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to create checkout session'
    });
  }
});

/**
 * POST /api/payment/verify
 * Verify payment and unlock user (manual verification for now)
 * In production, this should be called by Stripe webhook after successful payment
 */
router.post('/verify', async (req, res) => {
  try {
    // Get user from session
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid session'
      });
    }

    // Check current payment status (including grace period)
    const hasAccess = await userHasAccess(user.id);

    // For now, we'll return the current status
    // In production, you would verify payment via Stripe webhook
    // For manual verification, you can update the database directly:
    // UPDATE users SET has_paid = true WHERE id = $1

    return res.json({
      success: true,
      hasPaid: hasAccess,
      userId: user.id
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to verify payment'
    });
  }
});

/**
 * POST /api/payment/link-customer
 * Manually link a Stripe customer ID to the current user
 * Useful when payment email doesn't match user email
 */
router.post('/link-customer', async (req, res) => {
  try {
    const { stripeCustomerId } = req.body;

    if (!stripeCustomerId) {
      return res.status(400).json({
        success: false,
        error: 'Stripe customer ID required'
      });
    }

    // Get user from session
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid session'
      });
    }

    // Verify the customer ID exists in Stripe
    if (stripe) {
      try {
        await stripe.customers.retrieve(stripeCustomerId);
      } catch (error) {
        return res.status(400).json({
          success: false,
          error: 'Invalid Stripe customer ID'
        });
      }
    }

    // Link customer ID to user
    await pool.query(
      'UPDATE users SET stripe_customer_id = $1 WHERE id = $2',
      [stripeCustomerId, user.id]
    );

    return res.json({
      success: true,
      message: 'Stripe customer ID linked successfully'
    });
  } catch (error) {
    console.error('Error linking customer:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to link customer'
    });
  }
});

/**
 * POST /api/payment/cancel-subscription
 * Cancel user's active subscription
 * Sets grace period until next billing date
 */
router.post('/cancel-subscription', async (req, res) => {
  try {
    // Get user from session
    let sessionToken = req.cookies?.session_token;
    
    if (!sessionToken && req.headers.authorization) {
      const authHeader = req.headers.authorization;
      if (authHeader.startsWith('Bearer ')) {
        sessionToken = authHeader.substring(7);
      } else {
        sessionToken = authHeader;
      }
    }

    if (!sessionToken) {
      return res.status(401).json({
        success: false,
        error: 'Not authenticated'
      });
    }

    const user = await emailAuth.getSessionUser(sessionToken);
    
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid session'
      });
    }

    if (!stripe) {
      return res.status(500).json({
        success: false,
        error: 'Stripe not configured'
      });
    }

    // Get user's Stripe customer ID
    const userResult = await pool.query(
      'SELECT stripe_customer_id, next_billing_date FROM users WHERE id = $1',
      [user.id]
    );

    if (!userResult.rows.length) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }

    const stripeCustomerId = userResult.rows[0].stripe_customer_id;
    const nextBillingDate = userResult.rows[0].next_billing_date;

    if (!stripeCustomerId) {
      return res.status(400).json({
        success: false,
        error: 'No Stripe customer ID found. Cannot cancel subscription.'
      });
    }

    // Find ALL active subscriptions for this customer (handle duplicates)
    const subscriptions = await stripe.subscriptions.list({
      customer: stripeCustomerId,
      status: 'active',
      limit: 100 // Get all active subscriptions
    });

    if (subscriptions.data.length === 0) {
      // No active subscription found, just update database to set grace period
      if (nextBillingDate) {
        await pool.query(
          `UPDATE users 
           SET has_paid = false,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [user.id]
        );
        return res.json({
          success: true,
          message: 'Subscription cancelled. Grace period active until next billing date.',
          gracePeriodUntil: nextBillingDate
        });
      } else {
        return res.status(400).json({
          success: false,
          error: 'No active subscription found'
        });
      }
    }

    // Cancel ALL active subscriptions (handle duplicates)
    // Find the subscription with the latest current_period_end (most recent billing cycle)
    const activeSubscriptions = subscriptions.data;
    const latestSubscription = activeSubscriptions.reduce((latest, sub) => {
      if (!latest) return sub;
      const latestEnd = latest.current_period_end || 0;
      const subEnd = sub.current_period_end || 0;
      return subEnd > latestEnd ? sub : latest;
    }, null);

    // Cancel the latest subscription at period end (grace period)
    const cancelledSubscription = await stripe.subscriptions.update(latestSubscription.id, {
      cancel_at_period_end: true
    });

    // Cancel all other active subscriptions immediately (duplicates)
    const otherSubscriptions = activeSubscriptions.filter(sub => sub.id !== latestSubscription.id);
    for (const sub of otherSubscriptions) {
      try {
        await stripe.subscriptions.cancel(sub.id);
        console.log(`   🗑️ Cancelled duplicate subscription: ${sub.id}`);
      } catch (error) {
        console.warn(`   ⚠️ Failed to cancel duplicate subscription ${sub.id}:`, error.message);
      }
    }

    // Update user status - keep next_billing_date for grace period
    await pool.query(
      `UPDATE users 
       SET has_paid = false,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [user.id]
    );

    const gracePeriodUntil = cancelledSubscription.current_period_end 
      ? new Date(cancelledSubscription.current_period_end * 1000).toISOString().split('T')[0]
      : nextBillingDate;

    console.log(`✅ Subscription cancelled for user ${user.id}. Grace period until: ${gracePeriodUntil}`);
    if (otherSubscriptions.length > 0) {
      console.log(`   🗑️ Also cancelled ${otherSubscriptions.length} duplicate subscription(s)`);
    }

    return res.json({
      success: true,
      message: 'Subscription cancelled successfully. You will retain access until the end of your billing period.',
      gracePeriodUntil: gracePeriodUntil,
      cancelAtPeriodEnd: true
    });
  } catch (error) {
    console.error('Error cancelling subscription:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to cancel subscription'
    });
  }
});

/**
 * POST /api/payment/unlock
 * Manually unlock a user (for admin use or Stripe webhook)
 * This endpoint can be called by Stripe webhook after successful payment
 */
router.post('/unlock', async (req, res) => {
  try {
    const { userId, stripeCustomerId, stripePaymentIntentId } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        error: 'User ID required'
      });
    }

    // Verify this is an admin request or from Stripe webhook
    // In production, verify Stripe webhook signature
    const isAdmin = req.headers['x-admin-key'] === process.env.ADMIN_KEY;
    const isStripeWebhook = req.headers['stripe-signature'];

    if (!isAdmin && !isStripeWebhook) {
      return res.status(403).json({
        success: false,
        error: 'Unauthorized'
      });
    }

    // Update user payment status and first_paid_at if first time
    await pool.query(
      `UPDATE users SET has_paid = true, first_paid_at = COALESCE(first_paid_at, CURRENT_TIMESTAMP) WHERE id = $1`,
      [userId]
    );

    return res.json({
      success: true,
      message: 'User unlocked successfully'
    });
  } catch (error) {
    console.error('Error unlocking user:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to unlock user'
    });
  }
});

/**
 * Handle Stripe webhook
 * This function is called directly from server/index.js before express.json() middleware
 * The raw body is already parsed in server/index.js
 */
async function handleStripeWebhook(req, res) {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  console.log('🔔 Webhook request received');
  console.log('   Method:', req.method);
  console.log('   Path:', req.path);
  console.log('   Has signature:', !!sig);
  console.log('   Has webhook secret:', !!webhookSecret);
  console.log('   Body length:', req.body?.length || 0);

  if (!stripe) {
    console.error('❌ Stripe SDK not available');
    return res.status(500).json({ error: 'Stripe SDK not configured' });
  }

  if (!webhookSecret) {
    console.error('❌ STRIPE_WEBHOOK_SECRET not configured');
    console.error('   For local development, use the webhook secret from: stripe listen --forward-to localhost:5001/api/payment/webhook');
    console.error('   Example: STRIPE_WEBHOOK_SECRET=whsec_...');
    return res.status(500).json({ 
      error: 'Webhook secret not configured',
      hint: 'For local dev, use the webhook secret from Stripe CLI (stripe listen)'
    });
  }

  if (!sig) {
    console.error('❌ Missing Stripe signature header');
    return res.status(400).json({ error: 'Missing stripe-signature header' });
  }

  let event;

  try {
    // Verify webhook signature
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    console.log(`✅ Webhook signature verified: ${event.type}`);
  } catch (err) {
    console.error('❌ Webhook signature verification failed:', err.message);
    console.error('   Make sure STRIPE_WEBHOOK_SECRET matches the secret from: stripe listen');
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  console.log(`✅ Webhook received: ${event.type}`);
  console.log('   Event ID:', event.id);
  
  // Store event for debugging
  storeWebhookEvent(event);

  // Handle the event
  try {
    switch (event.type) {
      case 'checkout.session.completed':
        // Only event we listen to for payments - handles subscription creation
        await handleCheckoutSessionCompleted(event.data.object);
        break;
      
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        // Only listen to updated/deleted for cancellations, not created (handled by checkout.session.completed)
        await handleSubscriptionEvent(event.data.object, event.type);
        break;
      
      default:
        console.log(`⚠️ Unhandled event type: ${event.type}`);
    }

    // Return a response to acknowledge receipt of the event
    res.json({ received: true });
  } catch (error) {
    console.error('❌ Error processing webhook:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
}

// In-memory store for recent webhook events (for debugging)
// In production, you might want to store these in a database
const recentWebhookEvents = [];
const MAX_WEBHOOK_EVENTS = 50;

// Store webhook event for debugging
function storeWebhookEvent(event) {
  recentWebhookEvents.unshift({
    type: event.type,
    id: event.id,
    timestamp: new Date().toISOString(),
    data: {
      customer: event.data.object?.customer,
      customer_email: event.data.object?.customer_details?.email,
      payment_status: event.data.object?.payment_status,
      metadata: event.data.object?.metadata
    }
  });
  
  // Keep only recent events
  if (recentWebhookEvents.length > MAX_WEBHOOK_EVENTS) {
    recentWebhookEvents.pop();
  }
}

/**
 * GET /api/payment/webhook-events
 * Get recent webhook events for debugging
 */
router.get('/webhook-events', async (req, res) => {
  try {
    return res.json({
      success: true,
      events: recentWebhookEvents,
      count: recentWebhookEvents.length,
      message: 'Recent webhook events (last 50)'
    });
  } catch (error) {
    console.error('Error getting webhook events:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to get webhook events'
    });
  }
});

// Export both router and webhook handler
module.exports = router;
module.exports.handleStripeWebhook = handleStripeWebhook;

/**
 * Handle checkout.session.completed event
 * This is triggered when a customer completes a payment
 */
async function handleCheckoutSessionCompleted(session) {
  try {
    console.log('💳 Processing checkout.session.completed:', session.id);
    
    const customerId = session.customer;
    const customerEmail = session.customer_details?.email;
    const paymentStatus = session.payment_status;
    const metadata = session.metadata || {};
    const clientReferenceId = session.client_reference_id;
    
    console.log('   Customer ID:', customerId);
    console.log('   Customer Email:', customerEmail);
    console.log('   Payment Status:', paymentStatus);
    console.log('   Metadata:', metadata);
    console.log('   Client Reference ID:', clientReferenceId);

    // Only process if payment was successful
    if (paymentStatus !== 'paid') {
      console.log('   ⚠️ Payment not completed, skipping');
      return;
    }

    // Find user - try multiple methods in order of preference
    let userResult;
    
    // Method 1: Use metadata user_id (most reliable - set when creating checkout session)
    if (metadata.user_id) {
      userResult = await pool.query(
        'SELECT id FROM users WHERE id = $1',
        [parseInt(metadata.user_id)]
      );
      if (userResult.rows.length > 0) {
        console.log('   ✅ Found user via metadata.user_id');
      }
    }
    
    // Method 2: Use client_reference_id (also set when creating checkout session)
    if ((!userResult || userResult.rows.length === 0) && clientReferenceId) {
      userResult = await pool.query(
        'SELECT id FROM users WHERE id = $1',
        [parseInt(clientReferenceId)]
      );
      if (userResult.rows.length > 0) {
        console.log('   ✅ Found user via client_reference_id');
      }
    }
    
    // Method 3: Try by email (may not match if user used different email)
    if ((!userResult || userResult.rows.length === 0) && customerEmail) {
      userResult = await pool.query(
        'SELECT id FROM users WHERE email = $1',
        [customerEmail]
      );
      if (userResult.rows.length > 0) {
        console.log('   ✅ Found user via email');
      }
    }
    
    // Method 4: Try by Stripe customer ID (if user was previously linked)
    if ((!userResult || userResult.rows.length === 0) && customerId) {
      userResult = await pool.query(
        'SELECT id FROM users WHERE stripe_customer_id = $1',
        [customerId]
      );
      if (userResult.rows.length > 0) {
        console.log('   ✅ Found user via stripe_customer_id');
      }
    }

    if (!userResult || userResult.rows.length === 0) {
      console.error('   ❌ User not found for customer:', customerId || customerEmail);
      console.error('   💡 Payment completed but user could not be linked.');
      console.error('   💡 Customer ID:', customerId);
      console.error('   💡 Customer Email:', customerEmail);
      console.error('   💡 To link manually: UPDATE users SET stripe_customer_id = $1 WHERE id = <user_id>');
      // Log for manual review - payment succeeded but user not found
      return;
    }

    const userId = userResult.rows[0].id;

    // Get subscription info from Stripe to determine next billing date
    let nextBillingDateStr = null;
    let subscriptionId = null;
    
    // Try to get subscription from checkout session
    if (session.subscription) {
      try {
        const subscription = await stripe.subscriptions.retrieve(session.subscription);
        subscriptionId = subscription.id;
        
        if (subscription.current_period_end) {
          const nextBillingDate = new Date(subscription.current_period_end * 1000);
          nextBillingDateStr = nextBillingDate.toISOString().split('T')[0];
        }
        
        // Cancel any other active subscriptions for this customer (prevent duplicates)
        if (customerId) {
          const allSubscriptions = await stripe.subscriptions.list({
            customer: customerId,
            status: 'active',
            limit: 100
          });
          
          const otherSubscriptions = allSubscriptions.data.filter(sub => sub.id !== subscription.id);
          if (otherSubscriptions.length > 0) {
            console.log(`   🗑️ Found ${otherSubscriptions.length} duplicate subscription(s), cancelling...`);
            for (const sub of otherSubscriptions) {
              try {
                await stripe.subscriptions.cancel(sub.id);
                console.log(`   🗑️ Cancelled duplicate subscription: ${sub.id}`);
              } catch (error) {
                console.warn(`   ⚠️ Failed to cancel duplicate subscription ${sub.id}:`, error.message);
              }
            }
          }
        }
      } catch (error) {
        console.warn('   ⚠️ Could not retrieve subscription info:', error.message);
      }
    }
    
    // Fallback: Calculate next billing date (30 days from now) if subscription not found
    if (!nextBillingDateStr) {
    const nextBillingDate = new Date();
    nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);
      nextBillingDateStr = nextBillingDate.toISOString().split('T')[0];
    }

    // Update user payment status, store Stripe customer ID, first_paid_at, and set billing date
    await pool.query(
      `UPDATE users 
       SET has_paid = true, 
           first_paid_at = COALESCE(first_paid_at, CURRENT_TIMESTAMP),
           stripe_customer_id = COALESCE($1, stripe_customer_id),
           next_billing_date = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [customerId, nextBillingDateStr, userId]
    );

    // Unhide all hidden videos and ideas for this user
    const unhideVideosResult = await pool.query(
      `UPDATE t_trend_spotter_library 
       SET is_hidden = false 
       WHERE user_id = $1 AND is_hidden = true`,
      [userId]
    );
    const unhideIdeasResult = await pool.query(
      `UPDATE t_content_board_briefs 
       SET is_hidden = false 
       WHERE user_id = $1 AND is_hidden = true`,
      [userId]
    );

    console.log(`   ✅ User ${userId} unlocked successfully`);
    console.log(`   📅 Next billing date: ${nextBillingDateStr}`);
    console.log(`   🔓 Unhidden ${unhideVideosResult.rowCount} videos and ${unhideIdeasResult.rowCount} ideas`);
    if (subscriptionId) {
      console.log(`   🔗 Subscription ID: ${subscriptionId}`);
    }
  } catch (error) {
    console.error('❌ Error handling checkout.session.completed:', error);
    throw error;
  }
}

/**
 * Handle payment_intent.succeeded event
 * Backup handler in case checkout.session.completed doesn't fire
 */
async function handlePaymentIntentSucceeded(paymentIntent) {
  try {
    console.log('💳 Processing payment_intent.succeeded:', paymentIntent.id);
    
    const customerId = paymentIntent.customer;
    
    if (!customerId) {
      console.log('   ⚠️ No customer ID in payment intent');
      return;
    }

    // Find user by Stripe customer ID
    const userResult = await pool.query(
      'SELECT id FROM users WHERE stripe_customer_id = $1',
      [customerId]
    );

    if (userResult.rows.length === 0) {
      console.error('   ❌ User not found for customer:', customerId);
      return;
    }

    const userId = userResult.rows[0].id;

    // Calculate next billing date (30 days from now for one-time payments)
    const nextBillingDate = new Date();
    nextBillingDate.setMonth(nextBillingDate.getMonth() + 1);
    const nextBillingDateStr = nextBillingDate.toISOString().split('T')[0];

    // Update user payment status, first_paid_at, and set billing date
    await pool.query(
      `UPDATE users 
       SET has_paid = true, 
           first_paid_at = COALESCE(first_paid_at, CURRENT_TIMESTAMP),
           next_billing_date = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [nextBillingDateStr, userId]
    );

    console.log(`   ✅ User ${userId} unlocked successfully`);
    console.log(`   📅 Next billing date: ${nextBillingDateStr}`);
  } catch (error) {
    console.error('❌ Error handling payment_intent.succeeded:', error);
    throw error;
  }
}

/**
 * Helper function to calculate next billing date
 * For subscriptions, current_period_end IS the next billing date (end of current period = start of next billing)
 * For one-time payments, we add 1 month from today
 */
function calculateNextBillingDate(currentPeriodEnd) {
  if (!currentPeriodEnd) return null;
  
  // currentPeriodEnd is a Unix timestamp (seconds)
  // This is already the end of the current period, which is when the next billing occurs
  const date = new Date(currentPeriodEnd * 1000);
  
  // Return as YYYY-MM-DD format (no need to add a month - this IS the billing date)
  return date.toISOString().split('T')[0];
}

/**
 * Helper function to check if user has access (considering grace period)
 * Returns true if user has paid OR is within grace period
 */
async function userHasAccess(userId) {
  try {
    const result = await pool.query(
      `SELECT has_paid, next_billing_date 
       FROM users 
       WHERE id = $1`,
      [userId]
    );
    
    if (result.rows.length === 0) {
      return false;
    }
    
    const { has_paid, next_billing_date } = result.rows[0];
    
    // If user has paid, they have access
    if (has_paid === true) {
      return true;
    }
    
    // If no billing date set, no grace period
    if (!next_billing_date) {
      return false;
    }
    
    // Check if current date is before next billing date (grace period)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const billingDate = new Date(next_billing_date);
    billingDate.setHours(0, 0, 0, 0);
    
    return today <= billingDate;
  } catch (error) {
    console.error('Error checking user access:', error);
    return false;
  }
}

/**
 * Handle subscription events (only for cancellations)
 * We only listen to updated/deleted events, not created (handled by checkout.session.completed)
 */
async function handleSubscriptionEvent(subscription, eventType) {
  try {
    // Only process cancellations - ignore created events (handled by checkout.session.completed)
    if (eventType === 'customer.subscription.created') {
      console.log('   ℹ️ Subscription created event - already handled by checkout.session.completed');
      return;
    }
    console.log(`💳 Processing ${eventType}:`, subscription.id);
    
    const customerId = subscription.customer;
    const status = subscription.status;
    const currentPeriodEnd = subscription.current_period_end;
    const cancelAtPeriodEnd = subscription.cancel_at_period_end; // Check if scheduled to cancel
    
    console.log('   Subscription status:', status);
    console.log('   Cancel at period end:', cancelAtPeriodEnd);
    
    // Find user by Stripe customer ID
    const userResult = await pool.query(
      'SELECT id FROM users WHERE stripe_customer_id = $1',
      [customerId]
    );

    if (userResult.rows.length === 0) {
      console.error('   ❌ User not found for customer:', customerId);
      console.error('   💡 Tip: User must have stripe_customer_id set. This is automatically set on first payment.');
      return;
    }

    const userId = userResult.rows[0].id;

    // If subscription is scheduled to cancel (cancel_at_period_end = true), treat as cancellation
    // Even though status is still "active", it's scheduled to cancel at period end
    if (cancelAtPeriodEnd === true) {
      console.log('   ⚠️ Subscription scheduled to cancel at period end');
      const nextBillingDate = calculateNextBillingDate(currentPeriodEnd);
      
      // Set has_paid to false but keep next_billing_date for grace period
      await pool.query(
        `UPDATE users 
         SET has_paid = false, 
             next_billing_date = COALESCE($1, next_billing_date),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [nextBillingDate, userId]
      );

      console.log(`   ⚠️ User ${userId} subscription scheduled to cancel`);
      if (nextBillingDate) {
        console.log(`   📅 Grace period until: ${nextBillingDate}`);
      }
      return;
    }

    // Handle active subscriptions (not scheduled to cancel)
    if (status === 'active' || status === 'trialing') {
      const nextBillingDate = calculateNextBillingDate(currentPeriodEnd);
      
      // Update user payment status, first_paid_at, and billing date
      await pool.query(
        `UPDATE users 
         SET has_paid = true, 
             first_paid_at = COALESCE(first_paid_at, CURRENT_TIMESTAMP),
             next_billing_date = $1,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [nextBillingDate, userId]
      );

      console.log(`   ✅ User ${userId} unlocked via subscription`);
      console.log(`   📅 Next billing date: ${nextBillingDate}`);
      return;
    }
    
    // Handle cancelled subscriptions - set grace period
    if (status === 'canceled' || status === 'unpaid' || status === 'past_due') {
      // Get current next_billing_date to preserve grace period
      const currentUser = await pool.query(
        'SELECT next_billing_date FROM users WHERE id = $1',
        [userId]
      );
      
      let nextBillingDate = null;
      
      if (currentPeriodEnd) {
        // Set grace period until next billing cycle
        nextBillingDate = calculateNextBillingDate(currentPeriodEnd);
      } else if (currentUser.rows[0]?.next_billing_date) {
        // Keep existing billing date if available
        nextBillingDate = currentUser.rows[0].next_billing_date;
      }
      
      // Set has_paid to false but keep next_billing_date for grace period
      await pool.query(
        `UPDATE users 
         SET has_paid = false, 
             next_billing_date = COALESCE($1, next_billing_date),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [nextBillingDate, userId]
      );

      console.log(`   ⚠️ User ${userId} subscription ${status}`);
      if (nextBillingDate) {
        console.log(`   📅 Grace period until: ${nextBillingDate}`);
      }
      return;
    }
    
    console.log(`   ⚠️ Subscription status ${status}, no action taken`);
  } catch (error) {
    console.error(`❌ Error handling ${eventType}:`, error);
    throw error;
  }
}

