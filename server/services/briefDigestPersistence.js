/**
 * Persist per-slot Friday brief content for admin review (after successful email build/send).
 */
async function persistBriefDigestItems(pool, { userId, weekKey, briefItems }) {
  if (!pool || !weekKey || !Array.isArray(briefItems) || briefItems.length === 0) return;
  const uid = String(userId);
  for (const row of briefItems) {
    const slot = Number(row.slotIndex);
    const tid = Number(row.trendId);
    if (!Number.isFinite(slot) || !Number.isFinite(tid)) continue;
    const paramsFull = [
      uid,
      String(weekKey),
      slot,
      tid,
      row.trendName != null ? String(row.trendName) : null,
      row.trendSummary != null ? String(row.trendSummary) : null,
      row.briefSummary != null ? String(row.briefSummary) : null,
      row.angle != null ? String(row.angle) : null,
      JSON.stringify(Array.isArray(row.shots) ? row.shots : []),
      row.caption != null ? String(row.caption) : null,
      row.notes != null ? String(row.notes) : null
    ];
    const paramsLegacy = [
      uid,
      String(weekKey),
      slot,
      tid,
      row.trendName != null ? String(row.trendName) : null,
      row.angle != null ? String(row.angle) : null,
      JSON.stringify(Array.isArray(row.shots) ? row.shots : []),
      row.caption != null ? String(row.caption) : null,
      row.notes != null ? String(row.notes) : null
    ];
    try {
      await pool.query(
        `INSERT INTO t_weekly_brief_digest_items
          (user_id, week_key, slot_index, trend_id, trend_name, trend_summary, brief_summary, angle, shots, caption, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
         ON CONFLICT (user_id, week_key, slot_index)
         DO UPDATE SET
           trend_id = EXCLUDED.trend_id,
           trend_name = EXCLUDED.trend_name,
           trend_summary = EXCLUDED.trend_summary,
           brief_summary = EXCLUDED.brief_summary,
           angle = EXCLUDED.angle,
           shots = EXCLUDED.shots,
           caption = EXCLUDED.caption,
           notes = EXCLUDED.notes`,
        paramsFull
      );
    } catch (e) {
      if (e && e.code === '42703') {
        await pool.query(
          `INSERT INTO t_weekly_brief_digest_items
            (user_id, week_key, slot_index, trend_id, trend_name, angle, shots, caption, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
           ON CONFLICT (user_id, week_key, slot_index)
           DO UPDATE SET
             trend_id = EXCLUDED.trend_id,
             trend_name = EXCLUDED.trend_name,
             angle = EXCLUDED.angle,
             shots = EXCLUDED.shots,
             caption = EXCLUDED.caption,
             notes = EXCLUDED.notes`,
          paramsLegacy
        );
      } else {
        throw e;
      }
    }
  }
}

module.exports = { persistBriefDigestItems };
