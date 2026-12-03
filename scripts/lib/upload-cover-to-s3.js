/**
 * Download a cover/thumbnail image from URL and upload to S3 for permanent storage.
 * Used by backfill-video-cover-urls.js and process-trend-spotter-urls.js (saveVideoToLibrary).
 */
const crypto = require('crypto');
const path = require('path');
const fs = require('fs-extra');
const axios = require('axios');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');

const S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || 'showstop-trend-ig';
const AWS_REGION = process.env.AWS_REGION || 'us-east-2';

const s3Client = new S3Client({
  region: AWS_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  }
});

const COVERS_TEMP_DIR = path.join(__dirname, '..', 'temp_cover_images');
fs.ensureDirSync(COVERS_TEMP_DIR);

const EXT_BY_CONTENT_TYPE = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};

function extFromUrlOrContentType(url, contentType) {
  if (contentType && EXT_BY_CONTENT_TYPE[contentType.toLowerCase()]) {
    return EXT_BY_CONTENT_TYPE[contentType.toLowerCase()];
  }
  try {
    const u = new URL(url);
    const p = u.pathname.toLowerCase();
    if (p.endsWith('.webp')) return '.webp';
    if (p.endsWith('.png')) return '.png';
    if (p.endsWith('.gif')) return '.gif';
    if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return '.jpg';
  } catch (_) {}
  return '.jpg';
}

/**
 * Download cover image from URL and upload to S3.
 * @param {string} coverUrl - Original image URL (e.g. from Apify/IG/TT)
 * @param {string} sourceUrl - Video source_url (used for deterministic S3 key)
 * @returns {Promise<string|null>} S3 URL of uploaded image, or null on failure
 */
async function uploadCoverToS3(coverUrl, sourceUrl) {
  let tempPath;
  try {
    const hash = crypto.createHash('md5').update(sourceUrl).digest('hex').slice(0, 16);
    const response = await axios({
      method: 'GET',
      url: coverUrl,
      responseType: 'stream',
      timeout: 30000,
      maxRedirects: 5,
      validateStatus: (s) => s === 200
    });
    const contentType = response.headers['content-type'] ? response.headers['content-type'].split(';')[0].trim() : null;
    const ext = extFromUrlOrContentType(coverUrl, contentType);
    tempPath = path.join(COVERS_TEMP_DIR, `${hash}${ext}`);
    const writer = fs.createWriteStream(tempPath);
    response.data.pipe(writer);
    await new Promise((resolve, reject) => {
      writer.on('finish', resolve);
      writer.on('error', reject);
    });
    const s3Key = `trend-spotter/covers/${hash}${ext}`;
    const fileContent = await fs.readFile(tempPath);
    const s3ContentType = contentType && contentType.startsWith('image/') ? contentType : `image/${ext.slice(1)}`;
    await s3Client.send(new PutObjectCommand({
      Bucket: S3_BUCKET_NAME,
      Key: s3Key,
      Body: fileContent,
      ContentType: s3ContentType
    }));
    const s3Url = `https://${S3_BUCKET_NAME}.s3.${AWS_REGION}.amazonaws.com/${s3Key}`;
    return s3Url;
  } catch (err) {
    console.warn(`    ⚠️  Cover upload to S3 failed (${coverUrl?.slice(0, 50)}...):`, err.message);
    return null;
  } finally {
    if (tempPath) {
      try { await fs.remove(tempPath); } catch (_) {}
    }
  }
}

module.exports = { uploadCoverToS3 };
