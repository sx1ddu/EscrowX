export function createFakeQueueAdapter() {
  const queues = new Map();
  const jobs = [];
  const handlers = new Map();

  function getOrCreateQueue(name) {
    if (!queues.has(name)) {
      queues.set(name, {
        name,
        process(fn) {
          handlers.set(name, fn);
        },
        on() {},
        async add(data, opts = {}) {
          const job = { id: opts.jobId || `${name}:${jobs.length + 1}`, queue: name, data, opts };
          jobs.push(job);
          return job;
        },
        async close() {},
      });
    }
    return queues.get(name);
  }

  return {
    jobs,
    handlers,
    getQueue: getOrCreateQueue,
    async enqueue(name, data, opts = {}) {
      return getOrCreateQueue(name).add(data, opts);
    },
    async runAll() {
      const pending = jobs.splice(0, jobs.length);
      const results = [];
      for (const job of pending) {
        const handler = handlers.get(job.queue);
        if (handler) {
          results.push(await handler(job));
        }
      }
      return results;
    },
    clear() {
      jobs.length = 0;
    },
    async closeAll() {
      jobs.length = 0;
    },
  };
}
