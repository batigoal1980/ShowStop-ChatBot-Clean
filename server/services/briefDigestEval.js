const { Anthropic } = require('@anthropic-ai/sdk');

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

/**
 * @param {object} opts
 * @param {string} opts.brandName
 * @param {string} [opts.brandDescription]
 * @param {string} opts.trendName
 * @param {string} [opts.angle]
 * @param {string[]} [opts.shots]
 * @param {string} [opts.caption]
 * @param {string} [opts.briefSummary]
 * @param {string} [opts.trendSummary]
 * @param {string} [opts.notes]
 */
async function evaluateBriefForBrand(opts) {
  const apiKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
  if (!apiKey) {
    throw new Error('Missing ANTHROPIC_API_KEY for brief eval');
  }
  const model =
    process.env.WEEKLY_BRIEF_DIGEST_EVAL_MODEL ||
    process.env.WEEKLY_BRIEF_DIGEST_BRIEF_MODEL ||
    'claude-sonnet-4-5-20250929';

  const shots = Array.isArray(opts.shots) ? opts.shots.map((s) => String(s)) : [];
  const briefBlock =
    opts.briefSummary && String(opts.briefSummary).trim()
      ? `Brief summary (email teaser): ${opts.briefSummary}`
      : `Angle: ${opts.angle || '—'}
Shots: ${shots.length ? shots.map((s, i) => `${i + 1}. ${s}`).join('\n') : '—'}`;

  const prompt = `You evaluate a single "Friday brief" for a brand: how well the idea fits the brand and the trend, and how filmable/clear it is.

BRAND
Name: ${opts.brandName || '—'}
Description: ${opts.brandDescription || '—'}

TREND NAME
${opts.trendName || '—'}

TREND CONTEXT
${opts.trendSummary && String(opts.trendSummary).trim() ? String(opts.trendSummary).trim() : '—'}

BRIEF
${briefBlock}
Caption: ${opts.caption || '—'}
Production notes: ${opts.notes || '—'}

Return ONLY valid JSON (no markdown):
{"score": <integer 1-10>, "rationale": "<2-6 sentences, specific>"}`;

  const anthropic = new Anthropic({ apiKey });
  const message = await anthropic.messages.create({
    model,
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }]
  });
  let text = '';
  if (message.content && message.content[0] && message.content[0].text) {
    text = message.content[0].text;
  }
  let parsed;
  try {
    parsed = JSON.parse(cleanJsonObject(text));
  } catch {
    throw new Error('Eval model returned non-JSON');
  }
  let score = Number(parsed.score);
  if (!Number.isFinite(score)) score = 5;
  score = Math.min(10, Math.max(1, Math.round(score)));
  const rationale =
    parsed.rationale != null && String(parsed.rationale).trim()
      ? String(parsed.rationale).trim()
      : 'No rationale returned.';
  return { score, rationale, model };
}

module.exports = { evaluateBriefForBrand };
