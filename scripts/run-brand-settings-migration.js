require('dotenv').config();
const { Pool } = require('pg');
const fs = require('fs').promises;
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function runMigration() {
  const client = await pool.connect();
  try {
    console.log('🔄 Running brand settings migration...');

    const migrationSqlPath = path.join(__dirname, 'create-brand-settings-table.sql');
    const migrationSql = await fs.readFile(migrationSqlPath, 'utf8');

    // Split SQL into individual statements and execute
    const statements = migrationSql.split(';').filter(s => s.trim().length > 0);

    for (const statement of statements) {
      console.log('Executing:', statement.trim().substring(0, 50) + '...');
      await client.query(statement);
    }

    console.log('\n✅ Migration completed successfully!');
  } catch (error) {
    console.error('❌ Migration failed:', error);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();

