/**
 * Log Sunday Weekly Trend Digest sends (for CRM: sent vs opened by period).
 * @param {import('pg').Pool} pool
 * @param {{ userId: string|number, periodStartIso: string, periodEndIso: string }} params
 */
async function logWeeklyDigestSend(pool, { userId, periodStartIso, periodEndIso }) {
  if (!pool || userId == null) return;
  const uid = String(userId);
  const ps = String(periodStartIso || '').slice(0, 10);
  const pe = String(periodEndIso || '').slice(0, 10);
  if (!ps || !pe) return;
  try {
    await pool.query(
      `INSERT INTO t_weekly_digest_sends (user_id, period_start, period_end, send_count, first_sent_at, last_sent_at)
       VALUES ($1, $2::date, $3::date, 1, NOW(), NOW())
       ON CONFLICT (user_id, period_start, period_end)
       DO UPDATE SET
         send_count = t_weekly_digest_sends.send_count + 1,
         last_sent_at = NOW()`,
      [uid, ps, pe]
    );
  } catch (e) {
    if (e && e.code === '42P01') {
      console.warn('[weeklyDigestSendLog] t_weekly_digest_sends missing — run migration add-weekly-digest-sends-log.sql');
    } else {
      console.warn('[weeklyDigestSendLog]', e.message);
    }
  }
}

module.exports = { logWeeklyDigestSend };
