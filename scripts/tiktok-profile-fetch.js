/**
 * Fetch latest 10 videos from a TikTok profile via Apify.
 * Returns normalized engagement data sorted by impression (desc).
 * Used by test script and API.
 */

const { ApifyClient } = require('apify-client');

const apifyClient = new ApifyClient({
  token: process.env.APIFY_API_TOKEN || process.env.APIFY_TOKEN
});

const TIKTOK_PROFILE_ACTOR_ID = process.env.APIFY_TIKTOK_PROFILE_ACTOR_ID || 'OtzYfK1ndEGdwWFKQ';

function pick(obj, keys) {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return Number(obj[k]) || 0;
  }
  return 0;
}

function normalizeItem(item, index) {
  const impression = pick(item, ['playCount', 'play_count', 'videoPlayCount', 'videoViewCount', 'viewCount', 'views', 'view_count', 'views_count']);
  const likes = pick(item, ['diggCount', 'likeCount', 'likesCount', 'likes', 'like_count', 'likes_count']);
  const comments = pick(item, ['commentCount', 'commentsCount', 'comments', 'comment_count', 'comments_count']);
  const shares = pick(item, ['shareCount', 'shares', 'share_count', 'shares_count']);
  const createTime = item.createTime ?? item.create_time ?? item.timestamp;
  const postedAt = createTime
    ? new Date(Number(createTime) < 1e12 ? createTime * 1000 : createTime)
    : null;
  const url = item.webVideoUrl ?? item.webVideoURL ?? item.videoUrl ?? item.url ?? item.id ?? '';
  const desc = (item.desc ?? item.description ?? item.text ?? '').slice(0, 500);
  let hashtags = [];
  if (Array.isArray(item.hashtags)) {
    hashtags = item.hashtags.map((t) => (typeof t === 'string' ? t.replace('#', '') : (t && t.name) ? t.name.replace('#', '') : String(t).replace('#', ''))).filter(Boolean);
  } else if (item.challenges && Array.isArray(item.challenges)) {
    hashtags = item.challenges.map((c) => (c && c.title) ? c.title.replace('#', '') : (c && c.name) ? c.name.replace('#', '') : '').filter(Boolean);
  }
  if (hashtags.length === 0 && desc) {
    const matches = desc.match(/#[\w\u{1F300}-\u{1F9FF}]+/gu);
    if (matches) hashtags = matches.map((m) => m.replace('#', '').trim()).filter(Boolean);
  }
  const musicMeta = item.musicMeta || item.music_meta || {};
  const musicName = musicMeta.musicName || musicMeta.name || musicMeta.title || null;
  const musicAuthor = musicMeta.musicAuthor || musicMeta.authorName || musicMeta.author || null;
  return {
    rank: index + 1,
    impression,
    likes,
    comments,
    shares,
    postedAt: postedAt ? postedAt.toISOString() : null,
    url: typeof url === 'string' ? url : String(url || ''),
    desc,
    hashtags,
    musicName: musicName ? String(musicName).slice(0, 200) : null,
    musicAuthor: musicAuthor ? String(musicAuthor).slice(0, 200) : null,
    id: item.id ?? item.aweme_id ?? null
  };
}

/**
 * @param {string} handle - TikTok handle (without @)
 * @returns {Promise<{ videos: Array<{ rank, impression, likes, comments, shares, postedAt, url, desc, id }>, totalImpression: number }>}
 */
async function fetchTiktokProfileVideos(handle) {
  if (!handle || !handle.trim()) {
    return { videos: [], totalImpression: 0 };
  }
  const h = handle.replace(/^@/, '').trim();
  const runResult = await apifyClient.actor(TIKTOK_PROFILE_ACTOR_ID).call({
    excludePinnedPosts: false,
    profiles: [h],
    resultsPerPage: 10,
    shouldDownloadCovers: false,
    shouldDownloadSlideshowImages: false,
    shouldDownloadSubtitles: false,
    shouldDownloadVideos: false
  });
  const { items } = await apifyClient.dataset(runResult.defaultDatasetId).listItems();
  if (!items || items.length === 0) {
    return { videos: [], totalImpression: 0 };
  }
  const rows = items.map((item, i) => normalizeItem(item, i));
  rows.sort((a, b) => b.impression - a.impression);
  rows.forEach((r, i) => { r.rank = i + 1; });
  const totalImpression = rows.reduce((sum, r) => sum + r.impression, 0);
  return { videos: rows, totalImpression };
}

module.exports = { fetchTiktokProfileVideos, normalizeItem };
