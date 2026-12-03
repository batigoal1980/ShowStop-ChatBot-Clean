/**
 * HTML + plain text for Friday personalized brief digest (teaser: trend + brief summary, CTA to app).
 */
const { escapeHtml } = require('./weeklyDigestEmail');

function trendSlug(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'trend';
}

/**
 * Find first TikTok and first Instagram URLs inside trend_anchor JSON (for "watch examples").
 */
function collectTrendExampleLinks(trend) {
  let anchor = trend && trend.trend_anchor;
  if (anchor && typeof anchor === 'string') {
    try {
      anchor = JSON.parse(anchor);
    } catch {
      anchor = null;
    }
  }
  const found = { tiktok: null, instagram: null };
  function walk(v, depth) {
    if (depth > 10 || v == null) return;
    if (typeof v === 'string') {
      const re = /https?:\/\/[^\s"'<>]+/gi;
      let m;
      const s = v;
      while ((m = re.exec(s)) !== null) {
        let u = m[0].replace(/[),.;]+$/g, '');
        if (!/tiktok\.com|instagram\.com/i.test(u)) continue;
        if (!found.tiktok && /tiktok\.com/i.test(u)) found.tiktok = u;
        if (!found.instagram && /instagram\.com/i.test(u)) found.instagram = u;
      }
      return;
    }
    if (typeof v !== 'object') return;
    for (const x of Object.values(v)) walk(x, depth + 1);
  }
  walk(anchor, 0);
  const out = [];
  if (found.tiktok) out.push({ label: 'TikTok', url: found.tiktok });
  if (found.instagram) out.push({ label: 'Instagram', url: found.instagram });
  return out;
}

/**
 * @param {object} params
 * @param {string} params.displayName
 * @param {string} params.appUrl
 * @param {string} params.weekKey
 * @param {Array<{
 *   trendName: string,
 *   trendId: number,
 *   trendSummary: string,
 *   angle: string,
 *   briefSummary: string,
 *   caption: string,
 *   exampleLinks: Array<{ label: string, url: string }>,
 *   feedbackToken: string
 * }>} params.sections
 * @param {string} [params.unsubscribeUrl]
 */
function buildBriefDigestEmailHtml(params) {
  const { displayName, appUrl, weekKey, sections, unsubscribeUrl } = params;
  const browseLink = `${appUrl}/trend-spotter?view=trends`;

  const blocks = sections.map((s, idx) => {
    const n = idx + 1;
    const portalUrl = `${appUrl}/trend-spotter?trendId=${encodeURIComponent(String(s.trendId))}`;
    const shareUrl = `${appUrl}/share/trend/${s.trendId}-${trendSlug(s.trendName)}`;
    const base = `${appUrl}/brief-digest-feedback?token=${encodeURIComponent(s.feedbackToken)}`;
    const stars = [1, 2, 3, 4, 5]
      .map(
        (r) =>
          `<a href="${escapeHtml(base + '&rating=' + r)}" style="display:inline-block;margin:2px 4px 2px 0;padding:6px 10px;background:#f3f4f6;border-radius:8px;color:#111827;text-decoration:none;font-size:14px;font-weight:600">${r}★</a>`
      )
      .join('');

    const trendSummaryHtml = s.trendSummary
      ? `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.55">${escapeHtml(s.trendSummary)}</p>`
      : '';

    const linksHtml =
      s.exampleLinks && s.exampleLinks.length
        ? `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.5">${s.exampleLinks
            .map(
              (L) =>
                `<a href="${escapeHtml(L.url)}" style="color:#0891b2;font-weight:600;text-decoration:none;margin-right:14px">${escapeHtml(L.label)}</a>`
            )
            .join('')}</p>`
        : '';

    const angleHtml = s.angle
      ? `<p style="margin:0 0 10px;font-size:15px;color:#111827;line-height:1.5"><strong style="color:#0f766e">Angle</strong> — ${escapeHtml(s.angle)}</p>`
      : '';

    const briefHtml = s.briefSummary
      ? `<p style="margin:0 0 10px;font-size:15px;color:#374151;line-height:1.55"><strong style="color:#0f766e">Brief</strong> — ${escapeHtml(s.briefSummary)}</p>`
      : '';

    const captionHtml = s.caption
      ? `<p style="margin:0 0 14px;font-size:15px;color:#374151;line-height:1.5"><strong style="color:#0f766e">Caption idea</strong> — ${escapeHtml(s.caption)}</p>`
      : '';

    const ctaHtml = `
      <p style="margin:0 0 10px;font-size:13px;color:#6b7280;line-height:1.45">Explore the full trend, watch examples, and generate a complete brief in the app.</p>
      <p style="margin:0">
        <a href="${escapeHtml(portalUrl)}" style="display:inline-block;padding:10px 16px;background:#0d9488;color:#fff;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px">Open in Trend Spotter</a>
        <a href="${escapeHtml(shareUrl)}" style="display:inline-block;margin-left:10px;padding:10px 14px;border:1px solid #d1d5db;color:#374151;text-decoration:none;border-radius:10px;font-weight:600;font-size:14px">View trend page</a>
      </p>`;

    return `
      <div style="margin-bottom:32px;padding-bottom:24px;border-bottom:1px solid #e5e7eb">
        <h2 style="margin:0 0 12px;font-size:18px;font-weight:700;color:#111827">${n}. ${escapeHtml(s.trendName)}</h2>
        ${trendSummaryHtml}
        ${linksHtml}
        ${angleHtml}
        ${briefHtml}
        ${captionHtml}
        ${ctaHtml}
        <p style="margin:16px 0 8px;font-size:13px;font-weight:600;color:#6b7280">Rate this snapshot</p>
        <div style="margin-bottom:4px">${stars}</div>
      </div>`;
  });

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
  <div style="max-width:640px;margin:0 auto;padding:24px 16px">
    <div style="background:linear-gradient(135deg,#0e7490 0%,#155e75 100%);border-radius:16px 16px 0 0;padding:24px 28px">
      <h1 style="margin:0;font-size:22px;font-weight:700;color:#fff">Your weekly trend briefs</h1>
      <p style="margin:8px 0 0;font-size:14px;color:#cffafe;opacity:0.95">Picked for your brand · Week of ${escapeHtml(weekKey)}</p>
    </div>
    <div style="background:#fff;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 16px 16px;padding:24px;margin-bottom:24px">
      <p style="margin:0 0 20px;font-size:15px;color:#374151">Hi ${escapeHtml(displayName)},</p>
      <p style="margin:0 0 20px;font-size:15px;color:#374151;line-height:1.55">Here are three trends we matched to your brand — a <strong>quick snapshot</strong> of each, not a full production brief. Use Trend Spotter for shot lists, reference videos, and AI brief tools.</p>
      ${blocks.join('')}
      <p style="margin:0;font-size:14px"><a href="${escapeHtml(browseLink)}" style="color:#0891b2;font-weight:600">Browse all trends</a></p>
    </div>
    <p style="text-align:center;font-size:12px;color:#9ca3af">You're receiving this because your brand settings are complete and you're subscribed to Friday briefs from ShowStop.</p>
    ${unsubscribeUrl ? `<p style="text-align:center;margin-top:12px;font-size:12px"><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280;text-decoration:underline">Unsubscribe from Friday briefs</a></p>` : ''}
  </div>
</body></html>`;
}

function buildBriefDigestPlainText(params) {
  const { displayName, appUrl, weekKey, sections, unsubscribeUrl } = params;
  const lines = [
    `Hi ${displayName},`,
    '',
    `Your weekly trend briefs (week of ${weekKey}) — snapshots only; open Trend Spotter for full briefs.`,
    'Star ratings: use the links in the HTML email, or open the HTML version of this message.',
    ''
  ];
  sections.forEach((s, idx) => {
    const portalUrl = `${appUrl}/trend-spotter?trendId=${encodeURIComponent(String(s.trendId))}`;
    const shareUrl = `${appUrl}/share/trend/${s.trendId}-${trendSlug(s.trendName)}`;
    const base = `${appUrl}/brief-digest-feedback?token=${encodeURIComponent(s.feedbackToken)}`;
    lines.push(`${idx + 1}. ${s.trendName}`);
    if (s.trendSummary) lines.push(`Trend: ${s.trendSummary}`);
    if (s.exampleLinks && s.exampleLinks.length) {
      lines.push(`Examples: ${s.exampleLinks.map((L) => `${L.label}: ${L.url}`).join(' · ')}`);
    }
    if (s.angle) lines.push(`Angle: ${s.angle}`);
    if (s.briefSummary) lines.push(`Brief: ${s.briefSummary}`);
    if (s.caption) lines.push(`Caption idea: ${s.caption}`);
    lines.push(`Open app: ${portalUrl}`);
    lines.push(`Public trend page: ${shareUrl}`);
    lines.push(`Rate (HTML): ${base}&rating=1 … &rating=5`);
    lines.push('');
  });
  lines.push(`Browse trends: ${appUrl}/trend-spotter?view=trends`);
  if (unsubscribeUrl) lines.push('', `Unsubscribe: ${unsubscribeUrl}`);
  return lines.join('\n');
}

module.exports = {
  buildBriefDigestEmailHtml,
  buildBriefDigestPlainText,
  collectTrendExampleLinks,
  trendSlug
};
