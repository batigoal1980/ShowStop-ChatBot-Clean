const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5001;

// ✅ CRITICAL: Trust proxy to get real client IP (required for Railway/Vercel/Cloudflare)
// Must be set BEFORE any middleware that uses req.ip
app.set("trust proxy", 1);

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

// Test database connection
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('Database connection error:', err);
  } else {
    console.log('✅ Connected to PostgreSQL database:', res.rows[0].now);
  }
});

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://js.stripe.com"],
      scriptSrc: ["'self'", "https://js.stripe.com"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
      mediaSrc: ["'self'", "https:", "http:"],
      connectSrc: ["'self'", "https://api.stripe.com", "https://checkout.stripe.com"],
      fontSrc: ["'self'"],
      frameSrc: ["'self'", "https://js.stripe.com", "https://checkout.stripe.com"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: []
    }
  }
}));
app.use(compression());
app.use(morgan('combined'));
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps, curl, Postman, or Chrome extensions)
    // Chrome extensions have origin like 'chrome-extension://...'
    if (!origin || origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://')) {
      return callback(null, true);
    }
    // In production, allow all origins; in dev, allow localhost and Chrome extensions
    if (process.env.NODE_ENV === 'production') {
      return callback(null, true);
    }
    // Allow localhost on any port
    if (origin && (origin.includes('localhost') || origin.includes('127.0.0.1'))) {
      return callback(null, true);
    }
    // Allow all in dev mode
    return callback(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(cookieParser());

// Stripe webhook endpoint must be before express.json() middleware
// It needs raw body for signature verification
app.post('/api/payment/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    console.log('📥 Webhook endpoint hit');
    // Import webhook handler
    const { handleStripeWebhook } = require('./routes/payment');
    await handleStripeWebhook(req, res);
  } catch (error) {
    console.error('❌ Error in webhook handler:', error);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// Test endpoint to verify webhook is accessible
app.get('/api/payment/webhook/test', (req, res) => {
  let stripeConfigured = false;
  try {
    stripeConfigured = !!process.env.STRIPE_SECRET_KEY;
  } catch (e) {
    // Ignore
  }
  
  res.json({
    success: true,
    message: 'Webhook endpoint is accessible',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET ? '✅ Configured' : '❌ Not configured',
    stripeSecretKey: process.env.STRIPE_SECRET_KEY ? '✅ Configured' : '❌ Not configured',
    instructions: [
      '1. Run: stripe listen --forward-to localhost:5001/api/payment/webhook',
      '2. Copy the webhook signing secret (whsec_...) from the CLI output',
      '3. Add to .env: STRIPE_WEBHOOK_SECRET=whsec_...',
      '4. Restart your server',
      '5. Test with: stripe trigger checkout.session.completed'
    ],
    currentWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ? 
      process.env.STRIPE_WEBHOOK_SECRET.substring(0, 20) + '...' : 
      'Not set'
  });
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Rate limiting (more lenient for development)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'production' ? 10000 : 10000, // very lenient in development
  message: {
    error: 'Too many requests, please try again later',
    retryAfter: '15 minutes'
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Skip rate limiting for health checks and auth endpoints
  skip: (req) => {
    return req.path === '/api/health' ||
           (req.path && req.path.includes('open.gif')) ||
           req.path === '/api/auth/verify' ||
           req.path === '/api/auth/login' ||
           req.path === '/api/auth/test' ||
           req.path === '/api/auth/accounts';
  },
  // Add key generator to be more specific about rate limiting
  keyGenerator: (req) => {
    // Use userId (if available) + IP + user agent for per-user rate limiting
    const userId = req.query.userId || req.body?.userId || 'anon';
    return `${userId}:${req.ip}`;
  },
  // Add handler for when rate limit is exceeded
  handler: (req, res) => {
    console.warn(`⚠️ Rate limit exceeded for ${req.ip} on ${req.path}`);
    res.status(429).json({
      error: 'Too many requests, please try again later',
      retryAfter: '15 minutes',
      path: req.path,
      ip: req.ip
    });
  }
});
app.use('/api/', limiter);

// Routes
app.use('/api/chat', require('./routes/chat'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/cache', require('./routes/cache'));
app.use('/api/clustering', require('./routes/clustering'));
app.use('/api/media-library', require('./routes/mediaLibrary'));
app.use('/api/feature-analysis', require('./routes/featureAnalysis'));
app.use('/api/hook-analysis', require('./routes/hookAnalysis'));
app.use('/api/time-series', require('./routes/timeSeriesAnalysis'));
app.use('/api/saved-reports', require('./routes/savedReports'));
app.use('/api/custom-labels', require('./routes/customLabels'));
app.use('/api/trend-analytics', require('./routes/trendAnalytics'));
app.use('/api/trend-spotter', require('./routes/trendSpotter'));
app.use('/api/payment', require('./routes/payment'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/user', require('./routes/user'));
app.use('/api/trend-discovery', require('./routes/trendDiscovery'));
app.use('/api/social-profile', require('./routes/socialProfile'));
app.use('/api/slack', require('./routes/slack'));
app.use('/api/proxy-media', require('./routes/proxyMedia'));
app.use('/api/digest-preferences', require('./routes/digestPreferences'));
app.use('/api/email', require('./routes/emailTracking'));
app.use('/api/brief-digest', require('./routes/briefDigest'));
app.use('/api/trend-scan', require('./routes/trendScan'));
app.use('/api/trend-video-social', require('./routes/trendVideoSocial'));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    database: 'Connected'
  });
});

// Development mode: Serve shared report routes to React app
if (process.env.NODE_ENV !== 'production') {
  app.get('/shared-report/*', (req, res) => {
    // Redirect to React dev server
    res.redirect(`http://localhost:3000${req.url}`);
  });
  
  app.get('/shared-comprehensive-report/*', (req, res) => {
    // Redirect to React dev server
    res.redirect(`http://localhost:3000${req.url}`);
  });
}

// Serve static files from React build in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/build')));
  
  // Handle shared report routes by serving the React app
  app.get('/shared-report/*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build', 'index.html'));
  });
  
  app.get('/shared-comprehensive-report/*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build', 'index.html'));
  });
  
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/build', 'index.html'));
  });
}

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ 
    error: 'Something went wrong!',
    message: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error'
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Make pool available to routes
app.locals.db = pool;

const server = app.listen(PORT, () => {
  console.log(`🚀 ShowStop ChatBot server running on port ${PORT}`);
  console.log(`📊 Connected to database: dev_ad_insights`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`🔗 Health check available at: http://localhost:${PORT}/api/health`);
  console.log(`📁 Static files served from: ${path.join(__dirname, '../client/build')}`);
});

// Handle server errors
server.on('error', (error) => {
  console.error('❌ Server error:', error);
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use`);
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 Received SIGTERM, shutting down gracefully');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});

module.exports = app; 
