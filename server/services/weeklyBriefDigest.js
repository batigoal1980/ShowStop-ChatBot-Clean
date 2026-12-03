/**
 * Friday brief digest: rank trends for a brand + generate one brief per trend (Claude).
 */
const { Anthropic } = require('@anthropic-ai/sdk');
const {
  createBriefDigestFeedbackToken,
  createBriefDigestUnsubToken
} = require('./briefDigestTokens');
const {
  buildBriefDigestEmailHtml,
  buildBriefDigestPlainText,
  collectTrendExampleLinks
} = require('./weeklyBriefDigestEmail');

function cleanJsonObject(text) {
  const t = String(text || '')
    .replace(/```json\n?/gi, '')
    .replace(/```\n?/g, '')
    .trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) return t.slice(start, end + 1);
  return t;
}

async function anthropicText(anthropic, model, prompt, maxTokens = 8192) {
  const message = await anthropic.messages.create({
    model,
    max_tokens: maxTokens,
    messages: [{ role: 'user', content: prompt }]
  });
  let text = '';
  if (message.content && message.content[0] && message.content[0].text) {
    text = message.content[0].text;
  }
  return text;
}

function buildTrendTemplateString(trend) {
  const hook = trend.hook && typeof trend.hook === 'object' ? trend.hook : {};
  const template = trend.template && typeof trend.template === 'object' ? trend.template : {};
  let soundObj = trend.trend_anchor;
  if (soundObj && typeof soundObj === 'string') {
    try {
      soundObj = JSON.parse(soundObj);
    } catch {
      soundObj = {};
    }
  }
  const soundStr = soundObj?.sound
    ? `TikTok audio: ${soundObj.sound.tiktok_audio_name || '—'}; Instagram audio: ${soundObj.sound.instagram_audio_name || '—'}`
    : '';
  return `**Name:** ${trend.trend_name || ''}
${trend.trend_summary ? `**Summary:** ${trend.trend_summary}` : ''}
**Hook:** Visual: ${hook.visual || ''} | Text: ${hook.text_overlay || ''} | Sound: ${hook.sound || ''}
**Template:** Visual: ${template.visual || ''} | Text overlay: ${template.text_overlay || ''} | Sound: ${template.sound || ''}
${soundStr ? `**Sound guidance:** ${soundStr}` : ''}
${trend.how_to_use ? `**How to use:** ${trend.how_to_use}` : ''}
${trend.why_it_works ? `**Why it works:** ${trend.why_it_works}` : ''}`;
}

async function rankTrendIdsForBrand(anthropic, brandSettings, summaries) {
  const n = summaries.length;
  if (n === 0) return [];
  if (n <= 3) {
    return summaries
      .slice()
      .sort((a, b) => b.total_views - a.total_views)
      .map((t) => t.id);
  }

  const maxList = summaries.slice(0, 45);
  const listJson = JSON.stringify(
    maxList.map((t) => ({
      id: t.id,
      trend_name: (t.trend_name || '').slice(0, 120),
      trend_summary: (t.trend_summary || '').slice(0, 450),
      trend_type: t.trend_type || '',
      why_it_works: (t.why_it_works || '').slice(0, 280),
      total_views: t.total_views
    }))
  );

  const prompt = `You are selecting short-form video trends for a brand's content calendar.

BRAND
Name: ${brandSettings.brand_name}
Description: ${brandSettings.brand_description || ''}
Audience: ${brandSettings.target_audience || ''}
Content style: ${brandSettings.content_themes || ''}

TRENDS (last 7 days, JSON array — use only these numeric ids):
${listJson}

Pick exactly 3 trends that best fit this brand's audience and tone. Prefer variety (avoid three near-identical formats). Relevance beats raw view count.

Return ONLY valid JSON (one object, no markdown):
{"trend_ids":[<id1>,<id2>,<id3>]}

Rules: exactly three distinct numeric ids from the list above.`;

  const model = process.env.WEEKLY_BRIEF_DIGEST_RANK_MODEL || 'claude-sonnet-4-5-20250929';
  let text;
  try {
    text = await anthropicText(anthropic, model, prompt, 2048);
  } catch (e) {
    console.warn('[Brief digest] Rank AI failed, using view fallback:', e.message);
    return maxList
      .slice()
      .sort((a, b) => b.total_views - a.total_views)
      .slice(0, 3)
      .map((t) => t.id);
  }

  let ids = [];
  try {
    const raw = cleanJsonObject(text);
    const parsed = JSON.parse(raw);
    ids = Array.isArray(parsed.trend_ids) ? parsed.trend_ids.map((x) => Number(x)).filter(Boolean) : [];
  } catch (e) {
    console.warn('[Brief digest] Rank JSON parse failed, using view fallback:', e.message);
  }

  const valid = new Set(maxList.map((t) => t.id));
  ids = [...new Set(ids.filter((id) => valid.has(id)))];
  if (ids.length < 3) {
    const fallback = maxList
      .slice()
      .sort((a, b) => b.total_views - a.total_views)
      .map((t) => t.id)
      .filter((id) => !ids.includes(id));
    for (const id of fallback) {
      ids.push(id);
      if (ids.length >= 3) break;
    }
  }
  return ids.slice(0, 3);
}

async function generateOneBriefForDigest(anthropic, trend, brandSettings) {
  const trendTemplate = buildTrendTemplateString(trend);
  const prompt = `You are a social media content expert. Adapt ONE proven trending short-form format to this brand's audience.

Guidelines:
- Do not invent a new format — keep the trend's structure, pacing, and shot flow.
- Start from a relatable human situation; the brand is context, not the whole joke.
- Avoid on-the-nose ads, taglines, or explaining the product.
- Angle = 1–2 short sentences, filmable, no marketing analysis language.
- Keep shots concrete and easy to film (solo/small team).

BRAND
Name: ${brandSettings.brand_name}
Description: ${brandSettings.brand_description || 'Not specified'}
Audience: ${brandSettings.target_audience || 'Not specified'}
Tone: ${brandSettings.content_themes || 'Not specified'}

TREND
${trendTemplate}

Return ONLY a single JSON object (not an array, no markdown):
{
  "angle": "1–2 sentences — the creative hook",
  "brief_summary": "2–4 sentences in plain English: what the video idea is for this brand. No numbered shots, no 'Shot 1/2/3'. This text may appear in email as a teaser; the app has the full breakdown.",
  "shots": ["shot 1", "shot 2", "shot 3"],
  "caption": "ready-to-post caption",
  "notes": "optional internal production notes (not shown in customer email teaser)"
}`;

  const model =
    process.env.WEEKLY_BRIEF_DIGEST_BRIEF_MODEL || 'claude-sonnet-4-5-20250929';
  let text;
  try {
    text = await anthropicText(anthropic, model, prompt, 8192);
  } catch (e) {
    console.warn('[Brief digest] Brief generation failed:', e.message);
    return {
      angle: `Adaptation of ${trend.trend_name || 'this trend'} for ${brandSettings.brand_name}`,
      brief_summary: `A ${trend.trend_name || 'trending format'} spin for ${brandSettings.brand_name} — open Trend Spotter for the full brief and examples.`,
      shots: ['Hook', 'Main beat', 'Payoff'],
      caption: '',
      notes: 'Open Trend Spotter to regenerate a full brief.'
    };
  }

  text = text.replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
  let idea;
  try {
    idea = JSON.parse(text);
    if (Array.isArray(idea)) idea = idea[0];
  } catch {
    try {
      idea = JSON.parse(cleanJsonObject(text));
      if (Array.isArray(idea)) idea = idea[0];
    } catch {
      idea = {
        angle: `Idea for ${trend.trend_name || 'trend'}`,
        brief_summary: '',
        shots: [],
        caption: '',
        notes: ''
      };
    }
  }
  if (!idea.shots && idea.template?.visual?.shots) {
    idea = { ...idea, shots: idea.template.visual.shots };
  }
  if (!Array.isArray(idea.shots)) idea.shots = [];
  if (!idea.brief_summary || !String(idea.brief_summary).trim()) {
    const bits = [];
    if (idea.notes && String(idea.notes).trim()) bits.push(String(idea.notes).trim());
    if (idea.angle && String(idea.angle).trim()) bits.push(String(idea.angle).trim());
    idea.brief_summary = bits.join(' ') || '';
  }
  return idea;
}

/**
 * @param {object} opts
 * @param {object} opts.user — row with id, email, name, brand_*
 * @param {Array} opts.summaries — from getApprovedTrendSummariesLast7Days
 * @param {string} opts.weekKey — YYYY-MM-DD (Friday in PT)
 * @param {string} opts.appUrl
 */
async function buildUserBriefDigestEmail(opts) {
  const { user, summaries, weekKey, appUrl } = opts;
  if (!summaries.length) return null;

  const brandSettings = {
    brand_name: user.brand_name || 'Your Brand',
    brand_description: user.brand_description || '',
    target_audience: user.target_audience || '',
    content_themes: user.content_themes || ''
  };

  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
  if (!apiKey) {
    console.error('[Brief digest] Missing ANTHROPIC_API_KEY');
    return null;
  }
  const anthropic = new Anthropic({ apiKey });

  const trendIds = await rankTrendIdsForBrand(anthropic, brandSettings, summaries);
  if (!trendIds.length) return null;

  const byId = new Map(summaries.map((s) => [s.id, s]));
  const sections = [];
  const briefItems = [];

  for (let slot = 0; slot < trendIds.length; slot++) {
    const id = trendIds[slot];
    const trend = byId.get(id);
    if (!trend) continue;
    const idea = await generateOneBriefForDigest(anthropic, trend, brandSettings);
    const feedbackToken = createBriefDigestFeedbackToken({
      userId: user.id,
      weekKey,
      slot,
      trendId: id
    });
    const trendSummary = (trend.trend_summary || '').trim();
    const briefSummary =
      idea.brief_summary != null && String(idea.brief_summary).trim()
        ? String(idea.brief_summary).trim()
        : idea.notes != null && String(idea.notes).trim()
          ? String(idea.notes).trim()
          : idea.angle != null
            ? String(idea.angle).trim()
            : '';

    sections.push({
      trendName: trend.trend_name || 'Trend',
      trendId: id,
      trendSummary,
      angle: idea.angle != null ? String(idea.angle) : '',
      briefSummary,
      caption: idea.caption != null ? String(idea.caption) : '',
      exampleLinks: collectTrendExampleLinks(trend),
      feedbackToken
    });
    briefItems.push({
      slotIndex: slot,
      trendId: id,
      trendName: trend.trend_name || 'Trend',
      trendSummary,
      briefSummary,
      angle: idea.angle != null ? String(idea.angle) : '',
      shots: Array.isArray(idea.shots) ? idea.shots : [],
      caption: idea.caption != null ? String(idea.caption) : '',
      notes: idea.notes != null ? String(idea.notes) : ''
    });
  }

  if (!sections.length) return null;

  const unsubToken = createBriefDigestUnsubToken(user.id);
  const unsubscribeUrl = `${appUrl}/brief-digest-preferences?action=unsubscribe&token=${encodeURIComponent(unsubToken)}`;
  const displayName = user.name && String(user.name).trim() ? String(user.name).trim() : user.email;

  const html = buildBriefDigestEmailHtml({
    displayName,
    appUrl,
    weekKey,
    sections,
    unsubscribeUrl
  });
  const text = buildBriefDigestPlainText({
    displayName,
    appUrl,
    weekKey,
    sections,
    unsubscribeUrl
  });

  return { html, text, trendIds, briefItems };
}

function getBriefDigestWeekKeyPT(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

module.exports = {
  rankTrendIdsForBrand,
  generateOneBriefForDigest,
  buildUserBriefDigestEmail,
  buildTrendTemplateString,
  getBriefDigestWeekKeyPT
};
