/**
 * Apify Task Queue Manager
 * 
 * Manages a global queue for Apify tasks to ensure we never exceed
 * the maximum of 8 concurrent Apify tasks across all requests.
 * Each task can process multiple URLs in bulk to optimize memory usage.
 */

class ApifyQueueManager {
  constructor(maxConcurrent = 8) {
    this.maxConcurrent = maxConcurrent;
    this.activeTasks = new Map(); // taskId -> { url, platform, resolve, reject, startTime }
    this.queue = []; // Array of { url, platform, resolve, reject }
    this.taskIdCounter = 0;
  }

  /**
   * Get current number of active tasks
   */
  getActiveCount() {
    return this.activeTasks.size;
  }

  /**
   * Get current queue length
   */
  getQueueLength() {
    return this.queue.length;
  }

  /**
   * Add a task to the queue and process when a slot is available
   * @param {string|string[]} urlOrUrls - Single URL or array of URLs to process in bulk
   * @param {string} platform - 'tiktok' or 'instagram'
   * @param {Function} processFn - The function to process the URL(s) (returns Promise)
   * @returns {Promise} - Resolves with the result of processFn
   */
  async enqueue(urlOrUrls, platform, processFn) {
    return new Promise((resolve, reject) => {
      const taskId = ++this.taskIdCounter;
      const isBulk = Array.isArray(urlOrUrls);
      const urlCount = isBulk ? urlOrUrls.length : 1;
      
      const task = {
        taskId,
        urlOrUrls,
        platform,
        resolve,
        reject,
        processFn,
        startTime: null,
        urlCount
      };

      // If we have available slots, process immediately
      if (this.activeTasks.size < this.maxConcurrent) {
        this.processTask(task);
      } else {
        // Otherwise, add to queue
        this.queue.push(task);
        console.log(`  📋 Queued ${platform} ${isBulk ? `bulk job (${urlCount} URLs)` : 'URL'} (${this.queue.length} in queue, ${this.activeTasks.size} active)`);
      }
    });
  }

  /**
   * Process a task (call Apify)
   */
  async processTask(task) {
    this.activeTasks.set(task.taskId, task);
    task.startTime = Date.now();
    
    const isBulk = Array.isArray(task.urlOrUrls);
    const taskDesc = isBulk ? `${task.platform} bulk job (${task.urlCount} URLs)` : `${task.platform} URL`;
    console.log(`  🚀 Processing ${taskDesc} (${this.activeTasks.size}/${this.maxConcurrent} active, ${this.queue.length} queued)`);

    try {
      const result = await task.processFn(task.urlOrUrls);
      const duration = ((Date.now() - task.startTime) / 1000).toFixed(1);
      console.log(`  ✅ Completed ${taskDesc} in ${duration}s (${this.activeTasks.size - 1}/${this.maxConcurrent} active)`);
      
      task.resolve(result);
    } catch (error) {
      const duration = ((Date.now() - task.startTime) / 1000).toFixed(1);
      console.error(`  ❌ Failed ${taskDesc} after ${duration}s: ${error.message}`);
      task.reject(error);
    } finally {
      // Remove from active tasks
      this.activeTasks.delete(task.taskId);
      
      // Process next task in queue if available
      if (this.queue.length > 0) {
        const nextTask = this.queue.shift();
        // Use setImmediate to avoid stack overflow with many queued tasks
        setImmediate(() => this.processTask(nextTask));
      }
    }
  }

  /**
   * Get queue status for monitoring
   */
  getStatus() {
    return {
      active: this.activeTasks.size,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      availableSlots: this.maxConcurrent - this.activeTasks.size
    };
  }
}

// Export singleton instance - limit to 8 concurrent jobs globally
// Each job can process multiple URLs in bulk to optimize memory usage
module.exports = new ApifyQueueManager(8);

