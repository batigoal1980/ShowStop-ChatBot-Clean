const bcrypt = require('bcryptjs');

async function generatePasswordHash() {
  const password = process.env.ADMIN_PASSWORD || process.argv[2];
  if (!password) { console.error('Usage: ADMIN_PASSWORD=... node scripts/generate-password.js'); process.exit(1); }
  const saltRounds = 10;
  
  try {
    const hash = await bcrypt.hash(password, saltRounds);
    console.log('Password:', password);
    console.log('Hash:', hash);
    
    // Test the hash
    const isValid = await bcrypt.compare(password, hash);
    console.log('Hash is valid:', isValid);
    
    return hash;
  } catch (error) {
    console.error('Error generating hash:', error);
  }
}

generatePasswordHash(); 