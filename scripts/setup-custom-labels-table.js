const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function setupCustomLabelsTable() {
  try {
    console.log('🔧 Setting up custom labels tables...');
    
    // Read SQL file
    const sqlPath = path.join(__dirname, 'create-custom-labels-table.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    
    // Execute SQL
    await pool.query(sql);
    
    console.log('✅ Custom labels tables created successfully!');
    console.log('   - t_custom_label_definitions');
    console.log('   - t_custom_labels');
    
    // Verify tables exist
    const tablesResult = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN ('t_custom_label_definitions', 't_custom_labels')
      ORDER BY table_name;
    `);
    
    console.log('\n📋 Verified tables:');
    tablesResult.rows.forEach(row => {
      console.log(`   ✓ ${row.table_name}`);
    });
    
  } catch (error) {
    console.error('❌ Error setting up custom labels tables:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

// Run if called directly
if (require.main === module) {
  setupCustomLabelsTable()
    .then(() => {
      console.log('\n✨ Setup complete!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Setup failed:', error);
      process.exit(1);
    });
}

module.exports = { setupCustomLabelsTable };

