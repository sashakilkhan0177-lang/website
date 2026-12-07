/**
 * Lightweight In-Process Background Job Runner (`server/jobs/index.ts`)
 *
 * Executes non-blocking side effects (transactional emails, low-stock alerts,
 * notification logging) with structured logging and bounded retries without
 * stalling API responses.
 */
import { logStructured } from '../middleware/observability';

export interface BackgroundJobStats {
  enqueued: number;
  completed: number;
  failed: number;
  inFlight: number;
}

class BackgroundJobRunner {
  private enqueued = 0;
  private completed = 0;
  private failed = 0;
  private inFlight = 0;

  enqueue(name: string, task: () => Promise<void>, retries = 1): void {
    this.enqueued += 1;
    this.inFlight += 1;

    const runAttempt = async (attempt: number): Promise<void> => {
      try {
        await task();
        this.completed += 1;
      } catch (err) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
          return runAttempt(attempt + 1);
        }
        this.failed += 1;
        logStructured('warn', 'Background job failed', {
          job: name,
          attempts: attempt + 1,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        this.inFlight = Math.max(0, this.inFlight - 1);
      }
    };

    queueMicrotask(() => {
      void runAttempt(0);
    });
  }

  getStats(): BackgroundJobStats {
    return {
      enqueued: this.enqueued,
      completed: this.completed,
      failed: this.failed,
      inFlight: this.inFlight,
    };
  }
}

export const backgroundJobs = new BackgroundJobRunner();
