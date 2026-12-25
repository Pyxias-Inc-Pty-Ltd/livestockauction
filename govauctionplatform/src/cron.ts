import cron from 'node-cron';
import logger from 'jet-logger';
import { redisConnection } from './shared/redis';
import transactionService from './services/transaction-service';
import auctionService from './services/auction-service';
import itemService from './services/item-service';
import collectionService from './services/collection-service';
import gabsPostingService from './services/gabs-posting-service';
import gabsAccountService from './services/gabs-account-service';
import gabsPaymentService from './services/gabs-payment-service';

/**
 * TTL for cron distributed locks (seconds).
 * Set slightly under the shortest cron interval (60s) so a crashed run
 * never blocks the next tick indefinitely.
 */
const LOCK_TTL_S = 55;

/**
 * Acquire a Redis-backed distributed lock, run `fn`, then release.
 * If another instance already holds the lock the job is silently skipped —
 * exactly-once execution per tick across all instances.
 */
async function withCronLock(jobName: string, fn: () => Promise<void>): Promise<void> {
  const key = `cron-lock:${jobName}`;
  const acquired = await redisConnection.set(key, '1', 'EX', LOCK_TTL_S, 'NX');
  if (!acquired) return;
  try {
    await fn();
  } catch (err) {
    logger.err(`[cron] ${jobName} failed: ${(err as Error).message}`);
  } finally {
    await redisConnection.del(key);
  }
}

export function startCronJobs(): void {
  // ── Every minute ──────────────────────────────────────────────────────────

  cron.schedule('* * * * *', () => {
    withCronLock('trackTransactionStatus', () =>
      transactionService.trackTransactionStatus(),
    );
  });

  cron.schedule('* * * * *', () => {
    withCronLock('trackAuctionStatus', () =>
      auctionService.trackAuctionStatus(),
    );
  });

  cron.schedule('* * * * *', () => {
    withCronLock('trackItemStatus', async () => {
      await itemService.trackItemStatus();

      // After winners are assigned: create pending purchase transactions for
      // winners and initiate refunds for non-winning bidders.
      const items = await itemService.getItemsWithWinnerForRefund();
      await Promise.allSettled(
        items.flatMap((item) => [
          transactionService.createPendingPurchaseForWinner(
            item._id.toString(),
            item.winningBidder!.toString(),
          ),
          transactionService.initiateNonWinnerReservationRefunds(
            item._id.toString(),
            item.winningBidder!.toString(),
          ),
        ]),
      );

      // Unsold lots' reservations are refunded through the same lock (gap 12).
      const unsoldItems = await itemService.getUnsoldItemsForRefund();
      await Promise.allSettled(
        unsoldItems.map((item) =>
          transactionService.initiateNonWinnerReservationRefunds(
            item._id.toString(),
            null,
          ),
        ),
      );
    });
  });

  // ── Every 30 minutes ──────────────────────────────────────────────────────

  cron.schedule('*/30 * * * *', () => {
    withCronLock('pollGabsResults', () =>
      gabsPostingService.pollGabsResults().then(() => undefined),
    );
  });

  // ── Every hour ────────────────────────────────────────────────────────────

  cron.schedule('0 * * * *', () => {
    withCronLock('trackCollectionStatus', () =>
      collectionService.trackCollectionStatus(),
    );
  });

  cron.schedule('0 * * * *', () => {
    withCronLock('processWinnerPaymentDeadlines', () =>
      gabsPaymentService.processWinnerPaymentDeadlines().then(() => undefined),
    );
  });

  // ── Daily ─────────────────────────────────────────────────────────────────

  cron.schedule('5 6 * * *', () => {
    withCronLock('sendGabsPostingReminders', () =>
      gabsPostingService.sendPostingReminders().then(() => undefined),
    );
  });

  cron.schedule('15 2 * * *', () => {
    withCronLock('recheckGabsAccounts', () =>
      gabsAccountService.recheckAccounts().then(() => undefined),
    );
  });

  logger.info('Cron jobs started');
}
