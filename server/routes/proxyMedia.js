/**
 * Proxy media (e.g. S3 video) to avoid CORS when embedding on app domain.
 * Only allows URLs from the configured S3 bucket so the video plays in Chrome.
 */
const express = require('express');
const router = express.Router();
const https = require('https');
const http = require('http');

const S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || 'showstop-trend-ig';
const AWS_REGION = process.env.AWS_REGION || 'us-east-2';
const ALLOWED_ORIGIN = `https://${S3_BUCKET_NAME}.s3.${AWS_REGION}.amazonaws.com`;

function isAllowedMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    const origin = `${parsed.protocol}//${parsed.host}`;
    return origin === ALLOWED_ORIGIN || url.startsWith(ALLOWED_ORIGIN);
  } catch {
    return false;
  }
}

/**
 * GET /api/proxy-media?url=<encoded full URL>
 * Streams the remote media with Range support so video seeking works.
 */
router.get('/', (req, res) => {
  const rawUrl = req.query.url;
  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing url query parameter' });
  }
  let targetUrl;
  try {
    targetUrl = decodeURIComponent(rawUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid url parameter' });
  }
  if (!isAllowedMediaUrl(targetUrl)) {
    return res.status(403).json({ error: 'URL not allowed' });
  }

  const parsed = new URL(targetUrl);
  const client = parsed.protocol === 'https:' ? https : http;

  const forwardHeaders = { ...req.headers };
  const hopByHop = ['connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer', 'upgrade', 'proxy-authorization', 'proxy-authenticate'];
  hopByHop.forEach(h => delete forwardHeaders[h]);
  forwardHeaders.host = parsed.host;

  const proxyReq = client.request(targetUrl, {
    method: req.method,
    headers: forwardHeaders,
  }, (proxyRes) => {
    const status = proxyRes.statusCode || 200;
    res.status(status);

    const toForward = ['content-type', 'content-length', 'accept-ranges', 'content-range', 'cache-control', 'etag'];
    toForward.forEach(name => {
      const v = proxyRes.headers[name];
      if (v) res.setHeader(name, v);
    });
    res.setHeader('Accept-Ranges', 'bytes');

    proxyRes.pipe(res);
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.status(502).json({ error: 'Proxy request failed', message: err.message });
    } else {
      res.end();
    }
  });

  req.on('abort', () => proxyReq.destroy());
  proxyReq.end();
});

module.exports = router;
