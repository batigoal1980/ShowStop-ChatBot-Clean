require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

async function removeUser(email) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    console.log(`🗑️  Removing user: ${email}\n`);

    // 1. First, check if user exists and get their ID
    const userResult = await client.query(
      'SELECT id, email FROM users WHERE email = $1',
      [email]
    );

    if (userResult.rows.length === 0) {
      console.log(`⚠️  User ${email} not found in users table`);
    } else {
      const userId = userResult.rows[0].id;
      console.log(`✅ Found user with ID: ${userId}`);
    }

    // 2. Count and delete videos from t_trend_spotter_library
    const videoCountResult = await client.query(
      'SELECT COUNT(*) as count FROM t_trend_spotter_library WHERE user_id = $1',
      [email]
    );
    const videoCount = parseInt(videoCountResult.rows[0].count);
    console.log(`📹 Found ${videoCount} video(s) to delete`);

    if (videoCount > 0) {
      const deleteVideosResult = await client.query(
        'DELETE FROM t_trend_spotter_library WHERE user_id = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted ${deleteVideosResult.rows.length} video(s)`);
    }

    // 3. Count and delete ideas from t_content_board_briefs
    const ideaCountResult = await client.query(
      'SELECT COUNT(*) as count FROM t_content_board_briefs WHERE user_id = $1',
      [email]
    );
    const ideaCount = parseInt(ideaCountResult.rows[0].count);
    console.log(`💡 Found ${ideaCount} idea(s) to delete`);

    if (ideaCount > 0) {
      const deleteIdeasResult = await client.query(
        'DELETE FROM t_content_board_briefs WHERE user_id = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted ${deleteIdeasResult.rows.length} idea(s)`);
    }

    // 4. Delete user sessions (if user exists)
    if (userResult.rows.length > 0) {
      const userId = userResult.rows[0].id;
      const sessionCountResult = await client.query(
        'SELECT COUNT(*) as count FROM user_sessions WHERE user_id = $1',
        [userId]
      );
      const sessionCount = parseInt(sessionCountResult.rows[0].count);
      console.log(`🔐 Found ${sessionCount} session(s) to delete`);

      if (sessionCount > 0) {
        const deleteSessionsResult = await client.query(
          'DELETE FROM user_sessions WHERE user_id = $1 RETURNING id',
          [userId]
        );
        console.log(`✅ Deleted ${deleteSessionsResult.rows.length} session(s)`);
      }
    }

    // 5. Delete email verification codes
    const codeCountResult = await client.query(
      'SELECT COUNT(*) as count FROM email_verification_codes WHERE email = $1',
      [email]
    );
    const codeCount = parseInt(codeCountResult.rows[0].count);
    console.log(`📧 Found ${codeCount} verification code(s) to delete`);

    if (codeCount > 0) {
      const deleteCodesResult = await client.query(
        'DELETE FROM email_verification_codes WHERE email = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted ${deleteCodesResult.rows.length} verification code(s)`);
    }

    // 6. Delete auth failed attempts
    const failedAttemptsResult = await client.query(
      'SELECT COUNT(*) as count FROM auth_failed_attempts WHERE email = $1',
      [email]
    );
    const failedAttemptsCount = parseInt(failedAttemptsResult.rows[0].count);
    console.log(`🚫 Found ${failedAttemptsCount} failed attempt(s) to delete`);

    if (failedAttemptsCount > 0) {
      const deleteFailedAttemptsResult = await client.query(
        'DELETE FROM auth_failed_attempts WHERE email = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted ${deleteFailedAttemptsResult.rows.length} failed attempt(s)`);
    }

    // 7. Delete auth lockouts
    const lockoutResult = await client.query(
      'SELECT COUNT(*) as count FROM auth_lockouts WHERE email = $1',
      [email]
    );
    const lockoutCount = parseInt(lockoutResult.rows[0].count);
    console.log(`🔒 Found ${lockoutCount} lockout(s) to delete`);

    if (lockoutCount > 0) {
      const deleteLockoutsResult = await client.query(
        'DELETE FROM auth_lockouts WHERE email = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted ${deleteLockoutsResult.rows.length} lockout(s)`);
    }

    // 8. Finally, delete the user from users table
    if (userResult.rows.length > 0) {
      const deleteUserResult = await client.query(
        'DELETE FROM users WHERE email = $1 RETURNING id',
        [email]
      );
      console.log(`✅ Deleted user from users table`);
    }

    await client.query('COMMIT');
    console.log('\n✅ Successfully removed user and all associated data');

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Error removing user:', error.message);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

// Get email from command line argument
const email = process.argv[2];

if (!email) {
  console.error('❌ Please provide an email address');
  console.log('Usage: node scripts/remove-user.js <email>');
  process.exit(1);
}

removeUser(email)
  .then(() => {
    console.log('\n✅ Script completed successfully');
    process.exit(0);
  })
  .catch(err => {
    console.error('❌ Script failed:', err);
    process.exit(1);
  });
