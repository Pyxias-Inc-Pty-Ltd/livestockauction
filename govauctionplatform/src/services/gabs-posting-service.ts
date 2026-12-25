import { Types } from 'mongoose';
import axios from 'axios';
import { Auction } from '../models/auction-model';
import { Collection } from '../models/collection-model';
import { GabsAccount, IGabsAccount } from '../models/gabs-account-model';
import { GabsBatch, IGabsBatch, IGabsBatchLine } from '../models/gabs-batch-model';
import { Item } from '../models/item-model';
import { ITransaction, Transaction } from '../models/transaction-model';
import { ISeller, IUser, User } from '../models/user-model';
import {
  EAuctionStatus,
  ECollectionStatus,
  EGabsBatchStatus,
  EGabsPaymentStatus,
  EGabsVerificationStatus,
  ENVIRONMENT_PRODUCTION,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
  EUserType,
  GABS_POSTING_ENABLED,
  GABS_POST_REMINDER_DAYS,
  GABS_TEST_BATCH_DATE,
  KEY_SECRET,
  SERVICE_URLS,
} from '../globals';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../shared/errors';
import gabsAccountService from './gabs-account-service';
import gabsPaymentService from './gabs-payment-service';
import bidService from './bid-service';
import {
  GabsOracleCommitUncertainError,
  insertGabsBatch,
  readGabsBatchResults,
} from '../shared/gabs-oracle';

const RESULT_ALERT_AFTER_MS = 24 * 60 * 60 * 1000;

export interface IPostingBlocker {
  code: string;
  message: string;
  transactionIds?: string[];
  collectionIds?: string[];
  itemIds?: string[];
  accountIds?: string[];
}

export interface IPostingPreviewLot {
  itemId: string;
  title?: { en?: string; tn?: string };
  winningBid: number | null;
  reservationCredited: number;
  amountPaid: number;
  transactionIds: string[];
}

export interface IPostingPreviewLine {
  segment1: string;
  segment2: string;
  accountName: string;
  amount: number;
  paymentCount: number;
  lots: IPostingPreviewLot[];
}

export interface IPostingPreview {
  auctionId: string;
  auctionNumber: string;
  lines: IPostingPreviewLine[];
  totalAmount: number;
  blockers: IPostingBlocker[];
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Resolve the BATCH_DATE to send. GABS_TEST_BATCH_DATE overrides it in test
 * environments only; it is refused in production.
 */
export function resolveBatchDate(): Date {
  if (GABS_TEST_BATCH_DATE) {
    if (process.env.NODE_ENV === ENVIRONMENT_PRODUCTION || process.env.NODE_ENV === 'production') {
      throw new ForbiddenError('GABS_TEST_BATCH_DATE must not be set in production');
    }
    const parsed = new Date(GABS_TEST_BATCH_DATE);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
    console.warn(
      `[gabs-posting-service] Ignoring invalid GABS_TEST_BATCH_DATE "${GABS_TEST_BATCH_DATE}"`,
    );
  }
  return new Date();
}

function buildOrgBatchNo(auctionNumber: string, runNumber: number): string {
  const value = `MOA/${auctionNumber}/${runNumber}`;
  return value.slice(0, 60);
}

function buildBatchComments(auctionNumber: string, orgBatchNo: string): string {
  const runNumber = orgBatchNo.split('/').pop() ?? '1';
  return `Auction ${auctionNumber} revenue, run ${runNumber}`.slice(0, 240);
}

async function emailUser(email: string, subject: string, message: string): Promise<void> {
  await axios.post(
    `${SERVICE_URLS.onlineAuctionQueueURI}/emailQueue/add-job`,
    { data: { subject, email, message } },
    {
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': KEY_SECRET,
      },
    },
  );
}

async function getAuctionSummary(auctionId: string) {
  const auction = await Auction.findById(auctionId, {
    status: 1,
    auctionNumber: 1,
    title: 1,
    creatorId: 1,
    sectorType: 1,
    hasRegistrationFee: 1,
    registrationFeeGabsAccountId: 1,
    gabsReminderSentAt: 1,
  });
  if (!auction) {
    throw new NotFoundError('Auction not found');
  }
  return auction;
}

function currentUserId(currentUser: IUser): string | undefined {
  return ((currentUser as any).id ?? (currentUser as any)._id)?.toString();
}

/**
 * Admins may manage GABS posting for every auction; a seller only for auctions
 * they created.
 */
function assertCanManageAuction(currentUser: IUser, creatorId: any, message: string): void {
  if (currentUser.userType === EUserType.ADMIN) {
    return;
  }
  if (creatorId?.toString() !== currentUserId(currentUser)) {
    throw new ForbiddenError(message);
  }
}

/**
 * Auction ids the user may manage GABS posting for. `null` means every auction
 * (admin).
 */
async function getAccessibleAuctionIds(currentUser: IUser): Promise<string[] | null> {
  if (currentUser.userType === EUserType.ADMIN) {
    return null;
  }
  const auctions = await Auction.find({ creatorId: currentUserId(currentUser) }, { _id: 1 }).lean();
  return (auctions as any[]).map((a) => a._id.toString());
}

/**
 * List everything that stops this auction being posted to GABS.
 */
async function getPostingBlockers(
  auctionId: string,
  opts: { recheck?: boolean; currentUser?: IUser } = {},
): Promise<IPostingBlocker[]> {
  const auction = await getAuctionSummary(auctionId);
  if (opts.currentUser) {
    assertCanManageAuction(
      opts.currentUser,
      auction.creatorId,
      'Only the auction creator or an admin can view GABS posting for this auction',
    );
  }
  const blockers: IPostingBlocker[] = [];

  if (auction.status !== EAuctionStatus.ENDED) {
    blockers.push({
      code: 'AUCTION_NOT_ENDED',
      message: 'The auction must be ENDED before its revenue can be posted',
    });
  }

  // Payments still in flight.
  const pendingPayments = await Transaction.find(
    { auctionId, status: EPaymentStatus.PENDING },
    { _id: 1 },
  );
  if (pendingPayments.length > 0) {
    blockers.push({
      code: 'PENDING_PAYMENTS',
      message: `${pendingPayments.length} payment(s) on this auction are still pending`,
      transactionIds: pendingPayments.map((t) => t._id.toString()),
    });
  }

  // Refunds on hold for GABS, or refunds waiting to be completed by hand.
  const heldPayments = await Transaction.find(
    { auctionId, 'gabs.status': EGabsPaymentStatus.REFUND_HOLD },
    { _id: 1 },
  );
  const manualRefunds = await Transaction.find(
    {
      auctionId,
      transactionType: ETransactionType.REFUND,
      'metadata.needsManualRefund': 'true',
    },
    { _id: 1 },
  );
  const openRefundIds = [
    ...heldPayments.map((t) => t._id.toString()),
    ...manualRefunds.map((t) => t._id.toString()),
  ];
  if (openRefundIds.length > 0) {
    blockers.push({
      code: 'REFUNDS_OPEN',
      message: 'Some refunds on this auction are still running or waiting to be completed by hand',
      transactionIds: openRefundIds,
    });
  }

  // Collections that are not finished.
  const openCollections = await Collection.find(
    {
      auctionId,
      status: { $in: [ECollectionStatus.AWAITING_COLLECTION, ECollectionStatus.DISPUTED] },
    },
    { _id: 1 },
  );
  if (openCollections.length > 0) {
    blockers.push({
      code: 'OPEN_COLLECTIONS',
      message: 'Some collections on this auction are still awaiting collection or disputed',
      collectionIds: openCollections.map((c) => c._id.toString()),
    });
  }

  // Verified GABS account on every lot, and on the registration fee.
  const items = await Item.find({ auctionId }, { _id: 1, sellerId: 1, gabsAccountId: 1 });
  const sellerIds = [...new Set(items.map((i) => i.sellerId?.toString()).filter(Boolean))];
  const sellers = await User.find({ _id: { $in: sellerIds } }, { sectorType: 1 }) as ISeller[];
  const sellerSector = new Map<string, string | undefined>(
    sellers.map((s) => [s._id.toString(), s.sectorType]),
  );

  const accountIdSet = new Set<string>();
  items.forEach((item) => {
    if (item.gabsAccountId) accountIdSet.add(item.gabsAccountId.toString());
  });
  if (auction.registrationFeeGabsAccountId) {
    accountIdSet.add(auction.registrationFeeGabsAccountId.toString());
  }

  const accounts = await GabsAccount.find({ _id: { $in: [...accountIdSet] } });
  const accountMap = new Map<string, IGabsAccount>(accounts.map((a) => [a._id.toString(), a]));

  if (opts.recheck) {
    for (const account of accounts) {
      if (account.verificationStatus === EGabsVerificationStatus.UNVERIFIED) {
        const refreshed = await gabsAccountService.recheckAccountForPosting(account._id.toString());
        if (refreshed) {
          accountMap.set(refreshed._id.toString(), refreshed);
        }
      }
    }
  }

  const missingAccountItemIds: string[] = [];
  const inactiveAccountItemIds: string[] = [];
  const unverifiedAccountItemIds: string[] = [];
  const missingAccountIds: string[] = [];
  const inactiveAccountIds: string[] = [];
  const unverifiedAccountIds: string[] = [];

  const checkAccount = (
    accountId: any,
    ownerRef: { itemId?: string },
  ) => {
    if (!accountId) return;
    const account = accountMap.get(accountId.toString());
    if (!account) {
      if (ownerRef.itemId) missingAccountItemIds.push(ownerRef.itemId);
      missingAccountIds.push(accountId.toString());
      return;
    }
    if (!account.active) {
      if (ownerRef.itemId) inactiveAccountItemIds.push(ownerRef.itemId);
      inactiveAccountIds.push(accountId.toString());
      return;
    }
    if (account.verificationStatus !== EGabsVerificationStatus.VERIFIED) {
      if (ownerRef.itemId) unverifiedAccountItemIds.push(ownerRef.itemId);
      unverifiedAccountIds.push(accountId.toString());
    }
  };

  for (const item of items) {
    const itemId = item._id.toString();
    if (item.gabsAccountId) {
      checkAccount(item.gabsAccountId, { itemId });
    } else if (sellerSector.get(item.sellerId?.toString()) === ESectorType.GOVERNMENT) {
      missingAccountItemIds.push(itemId);
    }
  }

  const feeAccountId = auction.registrationFeeGabsAccountId;
  if (feeAccountId) {
    checkAccount(feeAccountId, {});
  } else if (auction.hasRegistrationFee && auction.sectorType === ESectorType.GOVERNMENT) {
    missingAccountIds.push('registrationFeeGabsAccountId');
  }

  if (missingAccountItemIds.length > 0 || missingAccountIds.length > 0) {
    blockers.push({
      code: 'MISSING_GABS_ACCOUNT',
      message: 'Every lot and the registration fee must have a GABS account',
      itemIds: missingAccountItemIds,
      accountIds: missingAccountIds,
    });
  }
  if (inactiveAccountItemIds.length > 0 || inactiveAccountIds.length > 0) {
    blockers.push({
      code: 'INACTIVE_GABS_ACCOUNT',
      message: 'Some GABS accounts on this auction are inactive',
      itemIds: inactiveAccountItemIds,
      accountIds: inactiveAccountIds,
    });
  }
  if (unverifiedAccountItemIds.length > 0 || unverifiedAccountIds.length > 0) {
    blockers.push({
      code: 'UNVERIFIED_GABS_ACCOUNT',
      message: 'Some GABS accounts on this auction are not verified with GABS',
      itemIds: unverifiedAccountItemIds,
      accountIds: unverifiedAccountIds,
    });
  }

  return blockers;
}

interface IGroupedLine {
  segment1: string;
  segment2: string;
  accountName: string;
  amount: number;
  transactions: ITransaction[];
}

function groupTransactionsByAccount(transactions: ITransaction[]): IGroupedLine[] {
  const groups = new Map<string, IGroupedLine>();

  for (const tx of transactions) {
    if (!tx.gabs) continue;
    const key = `${tx.gabs.segment1}|${tx.gabs.segment2}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        segment1: tx.gabs.segment1,
        segment2: tx.gabs.segment2,
        accountName: tx.gabs.accountName,
        amount: 0,
        transactions: [],
      };
      groups.set(key, group);
    }
    group.amount = round2(group.amount + tx.amount);
    group.transactions.push(tx);
  }

  return [...groups.values()].sort((a, b) => {
    const left = `${a.segment1}${a.segment2}`;
    const right = `${b.segment1}${b.segment2}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

function buildBatchLines(groups: IGroupedLine[]): IGabsBatchLine[] {
  return groups.map((group, index) => ({
    batchRecordNo: index + 1,
    segment1: group.segment1,
    segment2: group.segment2,
    amount: round2(group.amount),
    transactionIds: group.transactions.map((t) => t._id),
  }));
}

async function buildPreviewLines(groups: IGroupedLine[]): Promise<IPostingPreviewLine[]> {
  const itemIds = new Set<string>();
  groups.forEach((g) => g.transactions.forEach((t) => itemIds.add(t.itemId.toString())));

  const items = await Item.find(
    { _id: { $in: [...itemIds] } },
    { title: 1, buyoutPrice: 1 },
  );
  const itemMap = new Map(items.map((i) => [i._id.toString(), i]));

  const winningBidCache = new Map<string, number | null>();
  async function getWinningBidAmount(itemId: string, isBuyout: boolean, buyoutPrice?: number): Promise<number | null> {
    if (winningBidCache.has(itemId)) return winningBidCache.get(itemId) ?? null;
    let amount: number | null = null;
    if (isBuyout && typeof buyoutPrice === 'number') {
      amount = buyoutPrice;
    } else {
      try {
        const bid = await bidService.getWinningBid(itemId);
        amount = (bid as any)?.bidAmount ?? null;
      } catch {
        amount = null;
      }
    }
    winningBidCache.set(itemId, amount);
    return amount;
  }

  const lines: IPostingPreviewLine[] = [];
  for (const group of groups) {
    const byItem = new Map<string, { reservationCredited: number; amountPaid: number; transactionIds: string[] }>();

    for (const tx of group.transactions) {
      const itemId = tx.itemId.toString();
      let entry = byItem.get(itemId);
      if (!entry) {
        entry = { reservationCredited: 0, amountPaid: 0, transactionIds: [] };
        byItem.set(itemId, entry);
      }
      entry.transactionIds.push(tx._id.toString());
      if (tx.transactionType === ETransactionType.RESERVATION) {
        entry.reservationCredited = round2(entry.reservationCredited + tx.amount);
      } else {
        entry.amountPaid = round2(entry.amountPaid + tx.amount);
      }
    }

    const lots: IPostingPreviewLot[] = [];
    for (const [itemId, entry] of byItem.entries()) {
      const item = itemMap.get(itemId);
      const groupTxs = group.transactions.filter((t) => t.itemId.toString() === itemId);
      const isBuyout = groupTxs.some(
        (t) => t.transactionType === ETransactionType.PURCHASE
          && (t.metadata as Map<string, string> | undefined)?.get?.('isBuyout') === 'true',
      );
      lots.push({
        itemId,
        title: item?.title,
        winningBid: await getWinningBidAmount(itemId, isBuyout, item?.buyoutPrice),
        reservationCredited: entry.reservationCredited,
        amountPaid: entry.amountPaid,
        transactionIds: entry.transactionIds,
      });
    }

    lines.push({
      segment1: group.segment1,
      segment2: group.segment2,
      accountName: group.accountName,
      amount: round2(group.amount),
      paymentCount: group.transactions.length,
      lots,
    });
  }

  return lines;
}

/**
 * Preview what pressing Post to GABS would send: sweep eligibility first, then
 * list blockers and the summed lines with lot breakdown.
 */
async function getPostingPreview(
  auctionId: string,
  currentUser?: IUser,
): Promise<IPostingPreview> {
  const auction = await getAuctionSummary(auctionId);
  if (currentUser) {
    assertCanManageAuction(
      currentUser,
      auction.creatorId,
      'Only the auction creator or an admin can view GABS posting for this auction',
    );
  }
  await gabsPaymentService.sweepAuctionReady(auctionId);
  const blockers = await getPostingBlockers(auctionId, { recheck: true });

  const readyPayments = await Transaction.find({
    auctionId,
    transactionType: { $in: [ETransactionType.RESERVATION, ETransactionType.PURCHASE] },
    'gabs.status': EGabsPaymentStatus.READY,
  });

  const groups = groupTransactionsByAccount(readyPayments);
  const lines = await buildPreviewLines(groups);
  const totalAmount = round2(lines.reduce((sum, line) => sum + line.amount, 0));

  return {
    auctionId,
    auctionNumber: auction.auctionNumber,
    lines,
    totalAmount,
    blockers,
  };
}

/**
 * Assign the next unused ORG_BATCH_NO and create the GabsBatch record in SENDING.
 * Retries with the next run number if the unique orgBatchNo index collides.
 */
async function createBatchRecord(input: {
  batchId: Types.ObjectId;
  auctionId: string;
  auctionNumber: string;
  postedBy: string;
  batchDate: Date;
  lines: IGabsBatchLine[];
}): Promise<IGabsBatch> {
  const existingCount = await GabsBatch.countDocuments({ auctionId: input.auctionId });

  for (let attempt = 0; attempt < 50; attempt++) {
    const runNumber = existingCount + 1 + attempt;
    const orgBatchNo = buildOrgBatchNo(input.auctionNumber, runNumber);
    try {
      const batch = new GabsBatch({
        _id: input.batchId,
        auctionId: input.auctionId,
        postedBy: input.postedBy,
        orgBatchNo,
        batchDate: input.batchDate,
        status: EGabsBatchStatus.SENDING,
        lines: input.lines,
      });
      await batch.save();
      return batch;
    } catch (error: any) {
      if (error?.code === 11000) {
        continue;
      }
      throw error;
    }
  }

  throw new ConflictError('Could not allocate a unique GABS batch number — try again');
}

async function sendBatchToOracle(
  batch: IGabsBatch,
  auctionNumber: string,
  rollback: () => Promise<void>,
): Promise<IGabsBatch> {
  const total = round2(batch.lines.reduce((sum, line) => sum + line.amount, 0));

  try {
    await insertGabsBatch({
      orgBatchNo: batch.orgBatchNo,
      batchDate: batch.batchDate,
      comments: buildBatchComments(auctionNumber, batch.orgBatchNo),
      lines: batch.lines.map((line) => ({
        batchRecordNo: line.batchRecordNo,
        segment1: line.segment1,
        segment2: line.segment2,
        amount: line.amount,
      })),
    });

    batch.status = EGabsBatchStatus.SENT;
    await batch.save();

    // Audit: batch number, line count and total only — never connection details or passwords.
    console.info(
      `[gabs-posting-service] Sent GABS batch ${batch.orgBatchNo}: ${batch.lines.length} line(s), total ${total.toFixed(2)}`,
    );
    return batch;
  } catch (error) {
    if (error instanceof GabsOracleCommitUncertainError) {
      console.error(
        `[gabs-posting-service] GABS commit outcome unknown for ${batch.orgBatchNo}; querying GABS`,
      );
      try {
        const rows = await readGabsBatchResults(batch.orgBatchNo);
        if (rows.length > 0) {
          batch.status = EGabsBatchStatus.SENT;
          await batch.save();
          console.info(
            `[gabs-posting-service] Confirmed GABS batch ${batch.orgBatchNo} after uncertain commit: ${batch.lines.length} line(s), total ${total.toFixed(2)}`,
          );
          return batch;
        }
      } catch (queryError) {
        console.error(
          `[gabs-posting-service] Could not query GABS for ${batch.orgBatchNo}: ${(queryError as Error).message}`,
        );
      }
      // Outcome still unknown: leave the batch SENDING and payments BATCHED for the poll job.
      throw error;
    }

    console.error(
      `[gabs-posting-service] GABS insert failed for ${batch.orgBatchNo}: ${(error as Error).message}`,
    );
    await rollback();
    await GabsBatch.deleteOne({ _id: batch._id });
    throw error;
  }
}

/**
 * Post an auction's READY payments to GABS as one batch.
 */
async function postAuction(currentUser: IUser, auctionId: string): Promise<IGabsBatch> {
  if (!GABS_POSTING_ENABLED) {
    throw new ForbiddenError('GABS posting is disabled');
  }

  const auction = await getAuctionSummary(auctionId);
  assertCanManageAuction(
    currentUser,
    auction.creatorId,
    'Only the auction creator or an admin can post this auction to GABS',
  );

  await gabsPaymentService.sweepAuctionReady(auctionId);
  const blockers = await getPostingBlockers(auctionId, { recheck: true });
  if (blockers.length > 0) {
    throw new BadRequestError(
      `This auction cannot be posted to GABS yet: ${blockers.map((b) => b.message).join('; ')}`,
    );
  }

  const batchDate = resolveBatchDate();
  const batchId = new Types.ObjectId();

  const claim = await Transaction.updateMany(
    {
      auctionId,
      transactionType: { $in: [ETransactionType.RESERVATION, ETransactionType.PURCHASE] },
      'gabs.status': EGabsPaymentStatus.READY,
    },
    {
      $set: {
        'gabs.status': EGabsPaymentStatus.BATCHED,
        'gabs.batchId': batchId,
      },
    },
  );

  if ((claim.modifiedCount ?? 0) === 0) {
    throw new BadRequestError('There are no READY payments to post for this auction');
  }

  const claimed = await Transaction.find({
    auctionId,
    'gabs.batchId': batchId,
    'gabs.status': EGabsPaymentStatus.BATCHED,
  });
  const groups = groupTransactionsByAccount(claimed);
  if (groups.length === 0) {
    await Transaction.updateMany(
      { 'gabs.batchId': batchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.READY }, $unset: { 'gabs.batchId': 1 } },
    );
    throw new BadRequestError('There are no READY payments to post for this auction');
  }

  const lines = buildBatchLines(groups);

  let batch: IGabsBatch;
  try {
    batch = await createBatchRecord({
      batchId,
      auctionId,
      auctionNumber: auction.auctionNumber,
      postedBy: currentUser.id,
      batchDate,
      lines,
    });
  } catch (error) {
    await Transaction.updateMany(
      { 'gabs.batchId': batchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.READY }, $unset: { 'gabs.batchId': 1 } },
    );
    throw error;
  }

  return sendBatchToOracle(batch, auction.auctionNumber, async () => {
    await Transaction.updateMany(
      { 'gabs.batchId': batchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.READY }, $unset: { 'gabs.batchId': 1 } },
    );
  });
}

/**
 * Poll GABS for the result of SENT batches (every 30 minutes). Each line's
 * GABS_BATCH_NUMBER moves its payments to POSTED; BATCH_ERROR_CODE moves them
 * to ERROR. Also reconciles SENDING batches whose commit outcome was unknown.
 */
async function pollGabsResults(): Promise<{ polled: number; updated: number }> {
  const batches = await GabsBatch.find({
    status: { $in: [EGabsBatchStatus.SENDING, EGabsBatchStatus.SENT] },
  });

  let updated = 0;
  for (const batch of batches) {
    let rows;
    try {
      rows = await readGabsBatchResults(batch.orgBatchNo);
    } catch (error) {
      console.error(
        `[gabs-posting-service] Failed to read GABS results for ${batch.orgBatchNo}: ${(error as Error).message}`,
      );
      continue;
    }

    const wasSending = batch.status === EGabsBatchStatus.SENDING;
    if (wasSending) {
      if (rows.length === 0) {
        // Commit outcome still not visible in GABS; leave SENDING for the next poll.
        continue;
      }
      batch.status = EGabsBatchStatus.SENT;
    }

    const byRecordNo = new Map<number, { gabsBatchNumber?: string; errorCode?: string }>();
    for (const row of rows) {
      byRecordNo.set(Number(row.batchRecordNo), row);
    }

    let dirty = wasSending;
    let anyFailed = false;
    let allPosted = batch.lines.length > 0;

    for (const line of batch.lines) {
      const row = byRecordNo.get(line.batchRecordNo);
      if (!row) {
        allPosted = false;
        continue;
      }

      if (row.errorCode) {
        anyFailed = true;
        allPosted = false;
        if (line.errorCode !== row.errorCode) {
          line.errorCode = row.errorCode;
          dirty = true;
        }
        if (line.transactionIds.length > 0) {
          await Transaction.updateMany(
            {
              _id: { $in: line.transactionIds },
              'gabs.batchId': batch._id,
              'gabs.status': EGabsPaymentStatus.BATCHED,
            },
            { $set: { 'gabs.status': EGabsPaymentStatus.ERROR } },
          );
          updated++;
        }
      } else if (row.gabsBatchNumber) {
        if (line.gabsBatchNumber !== row.gabsBatchNumber) {
          line.gabsBatchNumber = row.gabsBatchNumber;
          dirty = true;
        }
        if (line.transactionIds.length > 0) {
          await Transaction.updateMany(
            {
              _id: { $in: line.transactionIds },
              'gabs.batchId': batch._id,
              'gabs.status': EGabsPaymentStatus.BATCHED,
            },
            { $set: { 'gabs.status': EGabsPaymentStatus.POSTED } },
          );
          updated++;
        }
      } else {
        allPosted = false;
      }
    }

    let nextStatus = batch.status;
    if (allPosted) {
      nextStatus = EGabsBatchStatus.POSTED;
    } else if (anyFailed) {
      nextStatus = EGabsBatchStatus.PARTLY_FAILED;
    }
    if (nextStatus !== batch.status) {
      batch.status = nextStatus;
      dirty = true;
    }

    const hasPendingResult = batch.lines.some(
      (line) => !line.gabsBatchNumber && !line.errorCode,
    );
    const sentAgeMs = Date.now() - new Date(batch.createdDate).getTime();
    let alertThisBatch = false;
    if (hasPendingResult && !batch.resultAlertSentAt && sentAgeMs >= RESULT_ALERT_AFTER_MS) {
      alertThisBatch = true;
    }

    if (dirty) {
      batch.markModified('lines');
      await batch.save();
    }

    if (alertThisBatch) {
      await alertAdminsStaleBatch(batch);
      batch.resultAlertSentAt = new Date();
      await batch.save();
    }
  }

  return { polled: batches.length, updated };
}

async function alertAdminsStaleBatch(batch: IGabsBatch): Promise<void> {
  const admins = await User.find({ userType: EUserType.ADMIN }, { email: 1, firstName: 1 });
  const message = `
    <p>The GABS batch <strong>${batch.orgBatchNo}</strong> was sent more than 24 hours ago and GABS has not returned a result for every line.</p>
    <p>Please check the batch in GABS.</p>
  `;
  await Promise.allSettled(
    admins
      .filter((admin) => Boolean((admin as any).email))
      .map((admin) =>
        emailUser(
          (admin as any).email,
          `GABS batch ${batch.orgBatchNo} has no result after 24 hours`,
          message,
        ),
      ),
  );
}

/**
 * Resend the failed (ERROR) payments of a batch as a new batch with the next
 * run number. Rows in GABS cannot be changed or deleted, so a new ORG_BATCH_NO
 * is required.
 */
async function resendFailedPayments(
  currentUser: IUser,
  batchId: string,
): Promise<IGabsBatch> {
  if (!GABS_POSTING_ENABLED) {
    throw new ForbiddenError('GABS posting is disabled');
  }

  const previous = await GabsBatch.findById(batchId);
  if (!previous) {
    throw new NotFoundError('GABS batch not found');
  }

  const auction = await getAuctionSummary(previous.auctionId.toString());
  assertCanManageAuction(
    currentUser,
    auction.creatorId,
    'Only the auction creator or an admin can resend a GABS batch',
  );

  const failed = await Transaction.find(
    {
      'gabs.batchId': previous._id,
      'gabs.status': EGabsPaymentStatus.ERROR,
    },
    { _id: 1 },
  );
  if (failed.length === 0) {
    throw new BadRequestError('This batch has no failed payments to resend');
  }

  const newBatchId = new Types.ObjectId();
  const claim = await Transaction.updateMany(
    {
      _id: { $in: failed.map((t) => t._id) },
      'gabs.batchId': previous._id,
      'gabs.status': EGabsPaymentStatus.ERROR,
    },
    {
      $set: {
        'gabs.status': EGabsPaymentStatus.BATCHED,
        'gabs.batchId': newBatchId,
      },
    },
  );

  if (claim.modifiedCount !== failed.length) {
    await Transaction.updateMany(
      { 'gabs.batchId': newBatchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.ERROR, 'gabs.batchId': previous._id } },
    );
    throw new ConflictError('The failed payments changed while resending — try again');
  }

  const claimed = await Transaction.find({
    'gabs.batchId': newBatchId,
    'gabs.status': EGabsPaymentStatus.BATCHED,
  });
  const groups = groupTransactionsByAccount(claimed);
  const lines = buildBatchLines(groups);
  if (lines.length === 0) {
    await Transaction.updateMany(
      { 'gabs.batchId': newBatchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.ERROR, 'gabs.batchId': previous._id } },
    );
    throw new BadRequestError('This batch has no failed payments to resend');
  }

  let batch: IGabsBatch;
  try {
    batch = await createBatchRecord({
      batchId: newBatchId,
      auctionId: previous.auctionId.toString(),
      auctionNumber: auction.auctionNumber,
      postedBy: currentUser.id,
      batchDate: resolveBatchDate(),
      lines,
    });
  } catch (error) {
    await Transaction.updateMany(
      { 'gabs.batchId': newBatchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.ERROR, 'gabs.batchId': previous._id } },
    );
    throw error;
  }

  return sendBatchToOracle(batch, auction.auctionNumber, async () => {
    await Transaction.updateMany(
      { 'gabs.batchId': newBatchId },
      { $set: { 'gabs.status': EGabsPaymentStatus.ERROR, 'gabs.batchId': previous._id } },
    );
  });
}

/**
 * Daily reminder: email the auctioneer when an ended auction has had money READY
 * to post for GABS_POST_REMINDER_DAYS days. Never posts automatically.
 */
async function sendPostingReminders(): Promise<{ reminded: number }> {
  if (!GABS_POSTING_ENABLED) {
    return { reminded: 0 };
  }

  const days = Number.isFinite(GABS_POST_REMINDER_DAYS) && GABS_POST_REMINDER_DAYS > 0
    ? GABS_POST_REMINDER_DAYS
    : 7;
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const groups = await Transaction.aggregate([
    {
      $match: {
        'gabs.status': EGabsPaymentStatus.READY,
        'gabs.readyAt': { $lte: cutoff },
      },
    },
    {
      $group: {
        _id: '$auctionId',
        earliestReadyAt: { $min: '$gabs.readyAt' },
        paymentCount: { $sum: 1 },
        totalAmount: { $sum: '$amount' },
      },
    },
  ]);

  let reminded = 0;
  for (const group of groups) {
    const auction = await Auction.findById(group._id, {
      status: 1,
      auctionNumber: 1,
      title: 1,
      creatorId: 1,
      gabsReminderSentAt: 1,
    });
    if (!auction || auction.status !== EAuctionStatus.ENDED) {
      continue;
    }
    if (
      auction.gabsReminderSentAt &&
      new Date(auction.gabsReminderSentAt).getTime() >= new Date(group.earliestReadyAt).getTime()
    ) {
      continue;
    }

    const creator = await User.findById(auction.creatorId, { email: 1, firstName: 1, name: 1 });
    if (!creator || !(creator as any).email) {
      continue;
    }

    const title = auction.title?.en ?? auction.auctionNumber;
    const message = `
      <p>Hello ${(creator as any).firstName ?? (creator as any).name ?? 'there'},</p>
      <p>Auction <strong>${auction.auctionNumber}</strong> (${title}) has money ready to post to GABS:
      ${group.paymentCount} payment(s) totalling ${round2(group.totalAmount).toFixed(2)} have been ready for at least ${days} day(s).</p>
      <p>Please review the auction and press <strong>Post to GABS</strong> when you are satisfied it is settled. The platform will not post it automatically.</p>
    `;

    try {
      await emailUser(
        (creator as any).email,
        `GABS posting reminder for auction ${auction.auctionNumber}`,
        message,
      );
      await Auction.updateOne(
        { _id: auction._id },
        { $set: { gabsReminderSentAt: new Date() } },
      );
      reminded++;
    } catch (error) {
      console.error(
        `[gabs-posting-service] Failed to send posting reminder for auction ${auction._id}: ${(error as Error).message}`,
      );
    }
  }

  return { reminded };
}

export default {
  resolveBatchDate,
  getPostingBlockers,
  getPostingPreview,
  postAuction,
  pollGabsResults,
  resendFailedPayments,
  sendPostingReminders,
  assertCanManageAuction,
  getAccessibleAuctionIds,
};
