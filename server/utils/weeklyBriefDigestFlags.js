/**
 * Friday bulk brief digest is OFF by default.
 * Re-enable with WEEKLY_BRIEF_DIGEST_ENABLED=true|1|yes
 * (WEEKLY_BRIEF_DIGEST_DISABLED=true still forces it off.)
 */
function isWeeklyBriefDigestSendDisabled() {
  const d = (process.env.WEEKLY_BRIEF_DIGEST_DISABLED || '').trim().toLowerCase();
  if (d === 'true' || d === '1' || d === 'yes') return true;
  const e = (process.env.WEEKLY_BRIEF_DIGEST_ENABLED || '').trim().toLowerCase();
  if (e === 'true' || e === '1' || e === 'yes') return false;
  return true;
}

module.exports = { isWeeklyBriefDigestSendDisabled };
