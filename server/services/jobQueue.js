const { Pool } = require('pg');
const Redis = require('ioredis');

class JobQueue {
  constructor() {
    this.redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    });
  }

  async addLabelingJob(accountId, accountName, priority = 'normal') {
    const jobId = `labeling_${accountId}_${Date.now()}`;
    const job = {
      id: jobId,
      type: 'account_labeling',
      accountId,
      accountName,
      priority,
      status: 'queued',
      createdAt: new Date().toISOString(),
      estimatedDuration: 3600000, // 1 hour in milliseconds
      retryCount: 0,
      maxRetries: 3
    };

    // Add to Redis queue
    await this.redis.lpush('labeling_queue', JSON.stringify(job));
    
    // Store in database for tracking
    await this.pool.query(`
      INSERT INTO job_status (job_id, account_id, job_type, status, created_at, estimated_duration)
      VALUES ($1, $2, $3, $4, $5, $6)
    `, [jobId, accountId, 'account_labeling', 'queued', new Date(), 3600000]);

    console.log(`📝 Added labeling job ${jobId} for account ${accountName} (${accountId})`);
    return jobId;
  }

  async getNextJob() {
    const jobData = await this.redis.brpop('labeling_queue', 10); // 10 second timeout
    if (!jobData) return null;
    
    return JSON.parse(jobData[1]);
  }

  async updateJobStatus(jobId, status, progress = null, error = null) {
    const updateData = {
      status,
      updated_at: new Date().toISOString()
    };
    
    if (progress !== null) updateData.progress = progress;
    if (error) updateData.error_message = error;

    await this.pool.query(`
      UPDATE job_status 
      SET status = $1, progress = $2, error_message = $3, updated_at = $4
      WHERE job_id = $5
    `, [status, progress, error, new Date(), jobId]);

    console.log(`📊 Job ${jobId} status updated: ${status}${progress ? ` (${progress}%)` : ''}`);
  }

  async getJobStatus(jobId) {
    const result = await this.pool.query(`
      SELECT * FROM job_status WHERE job_id = $1
    `, [jobId]);
    
    return result.rows[0] || null;
  }

  async getActiveJobs() {
    const result = await this.pool.query(`
      SELECT * FROM job_status 
      WHERE status IN ('queued', 'running') 
      ORDER BY created_at DESC
    `);
    
    return result.rows;
  }
}

module.exports = JobQueue;



