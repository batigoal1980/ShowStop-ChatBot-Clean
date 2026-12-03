/**
 * Shared weekly digest for email: full digest fetch + page-like HTML.
 * Used by admin routes and send-weekly-digest-subscribers.js
 */

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function trendSlug(trend) {
  return (trend.trend_name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trend';
}

/**
 * Active banners for weekly digest email (enabled only, ordered).
 * @param {object} pool - pg Pool
 * @returns {Promise<Array<{ partner_name: string, description: string, image_url: string, target_url: string }>>}
 */
async function getActiveDigestAdBanners(pool) {
  try {
    let r;
    try {
      r = await pool.query(`
      SELECT partner_name, COALESCE(description, '') AS description, image_url, target_url
      FROM t_weekly_digest_ad_banners
      WHERE enabled = true
      ORDER BY sort_order ASC, id ASC
    `);
    } catch (e2) {
      if (e2.code === '42703') {
        r = await pool.query(`
      SELECT partner_name, image_url, target_url
      FROM t_weekly_digest_ad_banners
      WHERE enabled = true
      ORDER BY sort_order ASC, id ASC
    `);
        r.rows = r.rows.map((row) => ({ ...row, description: '' }));
      } else {
        throw e2;
      }
    }
    return r.rows
      .map((row) => ({
        partner_name: row.partner_name || '',
        description: String(row.description != null ? row.description : '').slice(0, 280),
        image_url: String(row.image_url || '').trim(),
        target_url: String(row.target_url || '').trim()
      }))
      .filter(
        (b) =>
          b.image_url &&
          b.target_url &&
          /^https:\/\//i.test(b.image_url) &&
          /^https:\/\//i.test(b.target_url)
      );
  } catch (e) {
    if (e.code === '42P01') {
      return [];
    }
    throw e;
  }
}

/**
 * Plain-text lines for partner banners (append to digest text body).
 */
function plainTextLinesForAdBanners(banners) {
  if (!banners || !banners.length) return '';
  const lines = banners.map((b) => {
    const label = (b.partner_name && b.partner_name.trim()) ? b.partner_name.trim() : 'Partner';
    const desc = (b.description && String(b.description).trim()) ? ` — ${String(b.description).trim()}` : '';
    return `${label}: ${b.target_url}${desc}`;
  });
  return `\n\nPartner features:\n${lines.join('\n')}`;
}

function buildDigestAdBannersHtml(banners) {
  if (!banners || !banners.length) return '';
  let html = '';
  for (const b of banners) {
    const img = escapeHtml(b.image_url);
    const href = escapeHtml(b.target_url);
    const name = escapeHtml((b.partner_name && b.partner_name.trim()) ? b.partner_name.trim() : 'Partner');
    const descRaw = b.description != null ? String(b.description).trim() : '';
    const descHtml =
      descRaw.length > 0
        ? `<p style="margin:12px 0 0 0;font-size:14px;line-height:1.5;color:#4b5563">${escapeHtml(descRaw.slice(0, 280))}</p>`
        : '';
    html += `
      <div style="margin:0 0 20px 0;padding:14px;background:#fafafa;border:1px solid #e5e7eb;border-radius:12px">
        <p style="margin:0 0 10px 0;font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.06em;font-weight:600">Partner</p>
        <a href="${href}" style="display:block;text-decoration:none" target="_blank" rel="noopener noreferrer">
          <img src="${img}" alt="${name}" width="560" style="max-width:100%;height:auto;border-radius:8px;border:0;display:block" />
        </a>
        ${descHtml}
      </div>`;
  }
  return html;
}

/**
 * Full digest for email (last 7 days, approved only): trends with why_it_works, hook, top_videos (with cover from apify_metadata).
 * @param {object} pool - pg Pool instance
 */
async function getFullDigestForEmail(pool) {
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  startDate.setHours(0, 0, 0, 0);

  const formatNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);

  const trendsQuery = `
    SELECT 
      t.id, t.trend_name, t.status, t.created_at, t.why_it_works, t.hook, t.trend_type,
      t.trend_summary, t.trend_elements, t.how_to_use, t.template, t.optimization_cues,
      COUNT(DISTINCT vt.video_id) as saved_count,
      COALESCE(SUM(
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          l.apify_views,
          0
        )
      ), 0) as total_views
    FROM t_trend_spotter_templates t
    LEFT JOIN t_video_trends vt ON t.id = vt.trend_id
    LEFT JOIN t_trend_spotter_library l ON vt.video_id = l.id
    WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
    GROUP BY t.id, t.trend_name, t.status, t.created_at, t.why_it_works, t.hook, t.trend_type,
      t.trend_summary, t.trend_elements, t.how_to_use, t.template, t.optimization_cues
    ORDER BY t.created_at DESC
  `;
  const trendsResult = await pool.query(trendsQuery, [startDate, endDate]);

  const trendsWithVideos = await Promise.all(trendsResult.rows.map(async (row) => {
    const topVideosResult = await pool.query(`
      SELECT l.id, l.source_url, l.video_url, l.apify_metadata,
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          l.apify_views,
          0
        ) as views,
        c.cover_s3_url,
        c.cover_url as cover_table_url
      FROM t_trend_spotter_library l
      INNER JOIN t_video_trends vt ON l.id = vt.video_id
      LEFT JOIN t_trend_spotter_video_covers c ON c.source_url = l.source_url
      WHERE vt.trend_id = $1 AND l.video_url IS NOT NULL AND l.video_url != ''
      ORDER BY views DESC
      LIMIT 3
    `, [row.id]);
    const top_videos = topVideosResult.rows.map(v => {
      let coverUrl = v.cover_s3_url || v.cover_table_url || null;
      if (!coverUrl && v.apify_metadata) {
        const meta = typeof v.apify_metadata === 'string' ? JSON.parse(v.apify_metadata) : v.apify_metadata;
        coverUrl = meta.videoMeta?.coverUrl || meta.videoMeta?.originalCoverUrl || meta.dynamicCover || meta.originCover || meta.cover || meta.coverUrl || meta.cover_url || (meta.coverUrls && meta.coverUrls[0]) || meta.displayUrl || meta.display_url || null;
      }
      return {
        id: v.id,
        video_url: v.video_url,
        views: parseInt(v.views) || 0,
        cover_url: coverUrl
      };
    });
    const hook = row.hook && (typeof row.hook === 'string' ? (() => { try { return JSON.parse(row.hook); } catch (_) { return {}; } })() : row.hook) || {};
    let template = row.template;
    if (template && typeof template === 'string') {
      try { template = JSON.parse(template); } catch (_) { template = {}; }
    }
    let optimizationCues = row.optimization_cues;
    if (optimizationCues && typeof optimizationCues === 'string') {
      try { optimizationCues = JSON.parse(optimizationCues); } catch (_) { optimizationCues = {}; }
    }
    let trendElements = row.trend_elements;
    if (trendElements && typeof trendElements === 'string') {
      try { trendElements = JSON.parse(trendElements); } catch (_) { trendElements = []; }
    }
    if (!Array.isArray(trendElements)) trendElements = [];
    return {
      id: row.id,
      trend_name: row.trend_name,
      status: row.status,
      created_at: row.created_at,
      trend_type: row.trend_type,
      saved_count: parseInt(row.saved_count) || 0,
      total_views: parseInt(row.total_views) || 0,
      total_views_formatted: formatNum(parseInt(row.total_views) || 0),
      why_it_works: row.why_it_works,
      hook,
      trend_summary: row.trend_summary,
      trend_elements: trendElements,
      how_to_use: row.how_to_use,
      template: template || {},
      suggested_captions: (optimizationCues && Array.isArray(optimizationCues.suggestedCaptions)) ? optimizationCues.suggestedCaptions : [],
      top_videos
    };
  }));

  const total_trends = trendsWithVideos.length;
  const total_videos = trendsWithVideos.reduce((s, t) => s + t.saved_count, 0);
  const total_views = trendsWithVideos.reduce((s, t) => s + t.total_views, 0);
  return {
    period_start: startDate.toISOString(),
    period_end: endDate.toISOString(),
    total_trends,
    total_videos,
    total_views,
    total_views_formatted: formatNum(total_views),
    trends: trendsWithVideos
  };
}

/**
 * Approved trends from the last 7 days with aggregate stats — no per-trend video fetch.
 * Used by the Friday brief digest to pick/rank trends without loading top_videos.
 */
async function getApprovedTrendSummariesLast7Days(pool) {
  const endDate = new Date();
  endDate.setHours(23, 59, 59, 999);
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);
  startDate.setHours(0, 0, 0, 0);

  const trendsQuery = `
    SELECT 
      t.id, t.trend_name, t.status, t.created_at, t.why_it_works, t.hook, t.trend_type,
      t.trend_summary, t.trend_elements, t.how_to_use, t.template, t.optimization_cues,
      t.trend_anchor,
      COUNT(DISTINCT vt.video_id) as saved_count,
      COALESCE(SUM(
        COALESCE(
          (l.apify_metadata->>'playCount')::bigint,
          (l.apify_metadata->>'videoPlayCount')::bigint,
          (l.apify_metadata->>'views')::bigint,
          (l.apify_metadata->>'view_count')::bigint,
          l.apify_views,
          0
        )
      ), 0) as total_views
    FROM t_trend_spotter_templates t
    LEFT JOIN t_video_trends vt ON t.id = vt.trend_id
    LEFT JOIN t_trend_spotter_library l ON vt.video_id = l.id
    WHERE t.created_at >= $1 AND t.created_at <= $2 AND t.status = 'approved'
    GROUP BY t.id, t.trend_name, t.status, t.created_at, t.why_it_works, t.hook, t.trend_type,
      t.trend_summary, t.trend_elements, t.how_to_use, t.template, t.optimization_cues, t.trend_anchor
    ORDER BY t.created_at DESC
  `;
  const trendsResult = await pool.query(trendsQuery, [startDate, endDate]);

  return trendsResult.rows.map((row) => {
    let hook = row.hook;
    if (hook && typeof hook === 'string') {
      try {
        hook = JSON.parse(hook);
      } catch (_) {
        hook = {};
      }
    }
    let template = row.template;
    if (template && typeof template === 'string') {
      try {
        template = JSON.parse(template);
      } catch (_) {
        template = {};
      }
    }
    let optimizationCues = row.optimization_cues;
    if (optimizationCues && typeof optimizationCues === 'string') {
      try {
        optimizationCues = JSON.parse(optimizationCues);
      } catch (_) {
        optimizationCues = {};
      }
    }
    return {
      id: row.id,
      trend_name: row.trend_name,
      status: row.status,
      created_at: row.created_at,
      trend_type: row.trend_type,
      saved_count: parseInt(row.saved_count, 10) || 0,
      total_views: parseInt(row.total_views, 10) || 0,
      why_it_works: row.why_it_works,
      hook: hook || {},
      trend_summary: row.trend_summary,
      how_to_use: row.how_to_use,
      template: template || {},
      optimization_cues: optimizationCues || {},
      trend_anchor: row.trend_anchor
    };
  });
}

/**
 * Build page-like email HTML (mirrors weekly digest page).
 * @param {object} digest - digest data
 * @param {string} displayName - recipient name
 * @param {string} appUrl - base app URL (e.g. https://app.showstop.ai)
 * @param {object} [options] - optional { unsubscribeUrl, adBanners, openTrackingPixelUrl }.
 *   openTrackingPixelUrl: full URL to GET /api/email/open.gif?t=... (Sunday digest opens).
 *   adBanners: ordered slots (partner_name, description up to 280 chars, https image_url/target_url). With trends: 1st after stats (before the list),
 *   2nd after 1st trend, 3rd after 2nd trend, …; any extra banners stack after the last trend.
 *   With zero trends, all banners appear after the stats table.
 */
function buildDigestEmailHtml(digest, displayName, appUrl, options) {
  const fromDate = digest.period_start.slice(0, 10);
  const toDate = digest.period_end.slice(0, 10);
  const periodText = `${new Date(digest.period_start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – ${new Date(digest.period_end).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  /** Deep-link to app Trends tab with same period as the digest (skips standalone digest page). */
  const fullDigestLink = `${appUrl}/trend-spotter?view=trends&from=${fromDate}&to=${toDate}`;
  const formatNum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);

  // Use cover URL as-is in email (direct S3 or CDN). Proxy can break in some clients; direct HTTPS works for images.
  const imageSrc = (url) => (url && url.trim()) ? url.trim() : null;

  const trendBlocks = [];
  for (const t of digest.trends) {
    const shareUrl = `${appUrl}/share/trend/${t.id}-${trendSlug(t)}`;
    const createTrendUrl = `${appUrl}/trend-spotter?trendId=${t.id}`;
    const elements = Array.isArray(t.trend_elements) ? t.trend_elements : [];
    const tagsHtml = elements.length
      ? `<p style="margin:0 0 6px 0;font-size:12px">${elements.map((el) => `<span style="background:#e0f2fe;color:#0369a1;padding:2px 8px;border-radius:4px;margin-right:4px;display:inline-block;margin-bottom:4px">${escapeHtml(String(el))}</span>`).join('')}</p>`
      : '';
    const summaryHtml = t.trend_summary ? `<p style="margin:6px 0 0 0;font-size:14px;color:#374151">${escapeHtml(t.trend_summary)}</p>` : '';
    const templateObj = t.template && typeof t.template === 'object' ? t.template : {};
    const templateParts = [];
    if (templateObj.visual) templateParts.push(`Visual: ${escapeHtml(templateObj.visual)}`);
    if (templateObj.text_overlay) templateParts.push(`Text: ${escapeHtml(templateObj.text_overlay)}`);
    const templateHtml = templateParts.length ? `<p style="margin:6px 0 0 0;font-size:13px;color:#6b7280"><strong>Template:</strong> ${templateParts.join(' · ')}</p>` : '';
    const howToUseHtml = t.how_to_use ? `<p style="margin:6px 0 0 0;font-size:13px;color:#4b5563"><strong>How to use:</strong> ${escapeHtml(t.how_to_use)}</p>` : '';
    const suggestedCaptions = Array.isArray(t.suggested_captions) ? t.suggested_captions : [];
    const captionsHtml = suggestedCaptions.length
      ? `<p style="margin:6px 0 0 0;font-size:12px;color:#6b7280"><strong>Suggested captions:</strong> ${suggestedCaptions.slice(0, 3).map((c) => `"${escapeHtml(String(c))}"`).join(' · ')}</p>`
      : '';
    let thumbnailsHtml = '';
    for (const v of (t.top_videos || [])) {
      const coverSrc = v.cover_url ? imageSrc(v.cover_url) : null;
      if (coverSrc) {
        thumbnailsHtml += `<td style="width:80px;vertical-align:top;padding:4px"><div style="border-radius:8px;overflow:hidden;background:#1f2937;width:80px;min-height:107px"><a href="${escapeHtml(shareUrl)}" style="display:block;text-decoration:none;color:inherit"><img src="${escapeHtml(coverSrc)}" alt="Video thumbnail" width="80" height="107" style="display:block;width:80px;height:107px;object-fit:cover;border:0;background:#1f2937" /></a><div style="font-size:10px;color:#6b7280;margin-top:2px">${formatNum(v.views)} views</div></div></td>`;
      } else {
        thumbnailsHtml += `<td style="width:80px;vertical-align:top;padding:4px"><div style="border-radius:8px;overflow:hidden;background:linear-gradient(135deg,#06b6d4,#3b82f6);width:80px;height:107px;display:table-cell;vertical-align:middle;text-align:center"><a href="${escapeHtml(shareUrl)}" style="display:block;text-decoration:none;color:inherit;padding:8px 0"><span style="color:#fff;font-size:24px">▶</span><span style="display:block;color:rgba(255,255,255,0.9);font-size:10px">View trend</span></a></div><div style="font-size:10px;color:#6b7280;margin-top:2px">${formatNum(v.views)} views</div></td>`;
      }
    }
    if (thumbnailsHtml) {
      thumbnailsHtml = `<table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr>${thumbnailsHtml}</tr></table>`;
    }
    trendBlocks.push(`
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin-bottom:16px">
        <div style="margin-bottom:12px">
          ${tagsHtml}
          <h3 style="margin:0 0 4px 0;font-size:18px;color:#111827">${escapeHtml(t.trend_name)}</h3>
          <p style="margin:0;font-size:12px;color:#6b7280">
            <span style="background:#d1fae5;color:#065f46;padding:2px 8px;border-radius:4px;font-weight:600">${escapeHtml(t.status)}</span>
            ${t.trend_type ? ` <span style="background:#e5e7eb;color:#374151;padding:2px 8px;border-radius:4px">${escapeHtml(t.trend_type)}</span>` : ''}
            &nbsp;· ${new Date(t.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            &nbsp;· ${t.saved_count} videos &nbsp;· ${t.total_views_formatted} views
          </p>
          ${summaryHtml}
          ${templateHtml}
          ${howToUseHtml}
          ${captionsHtml}
        </div>
        ${thumbnailsHtml ? `<div style="margin-top:12px">${thumbnailsHtml}</div>` : ''}
        <p style="margin:12px 0 0 0"><a href="${appUrl}/trend-spotter?view=trends" style="color:#06b6d4;font-size:14px;font-weight:600;text-decoration:none">View similar trends →</a></p>
      </div>`);
  }

  const adBanners = options && Array.isArray(options.adBanners) ? options.adBanners : [];

  let adsAfterStatsHtml = '';
  let trendsHtml = '';
  if (!digest.trends.length) {
    trendsHtml = '<p style="color:#6b7280;font-size:15px">No new approved trends in the last 7 days.</p>';
    adsAfterStatsHtml = buildDigestAdBannersHtml(adBanners);
  } else {
    adsAfterStatsHtml = buildDigestAdBannersHtml(adBanners.slice(0, 1));
    let interleaved = '';
    for (let i = 0; i < trendBlocks.length; i++) {
      interleaved += trendBlocks[i];
      const slotBanner = adBanners[i + 1];
      if (slotBanner) {
        interleaved += buildDigestAdBannersHtml([slotBanner]);
      }
    }
    const overflow = adBanners.slice(trendBlocks.length + 1);
    if (overflow.length) {
      interleaved += buildDigestAdBannersHtml(overflow);
    }
    trendsHtml = interleaved;
  }

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f3f4f6;color:#111827;line-height:1.5">
  <div style="max-width:620px;margin:0 auto;padding:24px 16px">
    <div style="background:linear-gradient(135deg,#06b6d4 0%,#3b82f6 100%);color:#fff;border-radius:16px 16px 0 0;padding:24px">
      <h1 style="margin:0 0 4px 0;font-size:28px;font-weight:700">Weekly Trend Digest</h1>
      <p style="margin:0;font-size:15px;opacity:0.95">${escapeHtml(periodText)}</p>
      <p style="margin:18px 0 0 0">
        <a href="${fullDigestLink}" style="display:inline-block;padding:12px 24px;background:#ffffff;color:#0369a1;font-weight:700;text-decoration:none;border-radius:8px;box-shadow:0 1px 3px rgba(0,0,0,0.12)">See the Trends Before They Peak →</a>
      </p>
      <p style="margin:10px 0 0 0;font-size:13px;opacity:0.92;line-height:1.45">Every trend comes with example videos &amp; a caption brief. Takes 2 minutes to find your next post idea.</p>
    </div>
    <div style="background:#fff;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 16px 16px;padding:24px;margin-bottom:24px">
      <p style="margin:0 0 20px 0;font-size:15px;color:#374151">Hi ${escapeHtml(displayName)},</p>
      <p style="margin:0 0 20px 0;font-size:15px;color:#374151">These ${digest.total_trends} trends racked up <strong>${digest.total_views_formatted} views</strong> this week. Here's your shortlist — curated, scored, and ready to adapt for your brand before your competitors find them.</p>
      <table cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-bottom:24px">
        <tr>
          <td style="width:33%;background:#f0fdfa;border:1px solid #ccfbf1;border-radius:12px;padding:16px;text-align:center">
            <div style="font-size:12px;color:#0f766e;font-weight:600;margin-bottom:4px">Total Trends</div>
            <div style="font-size:24px;font-weight:700;color:#111827">${digest.total_trends}</div>
          </td>
          <td style="width:8px"></td>
          <td style="width:33%;background:#f5f3ff;border:1px solid #e9e5ff;border-radius:12px;padding:16px;text-align:center">
            <div style="font-size:12px;color:#5b21b6;font-weight:600;margin-bottom:4px">Total Videos</div>
            <div style="font-size:24px;font-weight:700;color:#111827">${digest.total_videos}</div>
          </td>
          <td style="width:8px"></td>
          <td style="width:33%;background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:16px;text-align:center">
            <div style="font-size:12px;color:#1d4ed8;font-weight:600;margin-bottom:4px">Total Views</div>
            <div style="font-size:24px;font-weight:700;color:#111827">${digest.total_views_formatted}</div>
          </td>
        </tr>
      </table>
      ${adsAfterStatsHtml}
      <h2 style="margin:0 0 16px 0;font-size:20px;font-weight:700;color:#111827">New Trends (${digest.trends.length})</h2>
      ${trendsHtml}
    </div>
    <p style="text-align:center;font-size:12px;color:#9ca3af">You're receiving this because you're subscribed to the Weekly Trend Digest from ShowStop.</p>
    ${(options && options.unsubscribeUrl) ? `<p style="text-align:center;margin-top:12px;font-size:12px"><a href="${escapeHtml(options.unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline">Unsubscribe</a></p>` : ''}
    ${(options && options.openTrackingPixelUrl)
      ? `<p style="margin:0;padding:0;line-height:0;font-size:0;mso-line-height-rule:exactly"><img src="${escapeHtml(options.openTrackingPixelUrl)}" width="1" height="1" alt="" border="0" role="presentation" style="display:block;width:1px;height:1px;border:0;line-height:0" /></p>`
      : ''}
  </div>
</body></html>`;
}

module.exports = {
  getFullDigestForEmail,
  getApprovedTrendSummariesLast7Days,
  buildDigestEmailHtml,
  getActiveDigestAdBanners,
  plainTextLinesForAdBanners,
  escapeHtml,
  trendSlug
};
