import { ClientSession } from 'mongoose';
import { GabsAccount, IGabsAccount } from '../models/gabs-account-model';
import { Collection, ICollection } from '../models/collection-model';
import { GabsRefundRequest, EGabsRefundRequestStatus } from '../models/gabs-refund-request-model';
import { Item } from '../models/item-model';
import { ITransaction, IGabsPaymentCopy, Transaction } from '../models/transaction-model';
import { ISeller, User } from '../models/user-model';
import {
  ECollectionStatus,
  EGabsPaymentStatus,
  EGabsVerificationStatus,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
  GABS_POST_CUTOFF_REFUND_MESSAGE,
} from '../globals';
import { BadRequestError, ForbiddenError } from '../shared/errors';

export type RefundHoldReason = 'HELD' | 'NO_GABS' | 'POSTED' | 'IN_PROGRESS';

export interface RefundHoldResult {
  allowed: boolean;
  reason: RefundHoldReason;
}

/**
 * Build the GABS copy a payment records at creation time.
 *
 * @param opts.useRegistrationFee — reservation in a fee auction uses the auction's
 *   registration-fee account; every other payment uses the lot's account.
 * @param opts.enforce — when true, a government payment with no verified+active account
 *   is refused. Placeholders created in the background pass false.
 */
async function getGabsCopyForPayment(opts: {
  item: { sellerId: any; gabsAccountId?: any };
  auction?: { hasRegistrationFee?: boolean; registrationFeeGabsAccountId?: any } | null;
  useRegistrationFee?: boolean;
  enforce?: boolean;
}): Promise<IGabsPaymentCopy | undefined> {
  const seller = await User.findById(opts.item.sellerId, { sectorType: 1 }) as ISeller | null;
  const isGovernment = seller?.sectorType === ESectorType.GOVERNMENT;
  const accountId = opts.useRegistrationFee
    ? opts.auction?.registrationFeeGabsAccountId
    : opts.item.gabsAccountId;

  if (!accountId) {
    if (isGovernment && opts.enforce) {
      throw new BadRequestError('A GABS account is required for this payment');
    }
    return undefined;
  }

  const account = await GabsAccount.findById(accountId);
  if (!account) {
    if (opts.enforce) {
      throw new BadRequestError('The GABS account for this payment was not found');
    }
    return undefined;
  }

  if (
    opts.enforce &&
    (!account.active || account.verificationStatus !== EGabsVerificationStatus.VERIFIED)
  ) {
    throw new ForbiddenError('This payment cannot be started because its GABS account is not verified and active');
  }

  return {
    accountId: account._id,
    segment1: account.department,
    segment2: account.accountNumber,
    accountName: account.accountName,
    status: EGabsPaymentStatus.NOT_READY,
  };
}

/**
 * Refund transactions carry a copy of the original payment's account. Refunds are
 * never posted to GABS, so their own copy is marked EXCLUDED.
 */
function buildRefundGabsCopy(original: ITransaction): IGabsPaymentCopy | undefined {
  if (!original.gabs) {
    return undefined;
  }
  return {
    accountId: original.gabs.accountId,
    segment1: original.gabs.segment1,
    segment2: original.gabs.segment2,
    accountName: original.gabs.accountName,
    status: EGabsPaymentStatus.EXCLUDED,
  };
}

/**
 * Atomically claim an original payment for refund by moving its GABS state from
 * NOT_READY/READY to REFUND_HOLD. If no row is updated the payment has moved on
 * (batched/posted, already excluded, or a refund is already in flight).
 */
async function holdOriginalForRefund(
  original: ITransaction,
  session?: ClientSession,
): Promise<RefundHoldResult> {
  if (!original.gabs) {
    return { allowed: true, reason: 'NO_GABS' };
  }

  const updated = await Transaction.findOneAndUpdate(
    {
      _id: original._id,
      'gabs.status': { $in: [EGabsPaymentStatus.NOT_READY, EGabsPaymentStatus.READY] },
    },
    { $set: { 'gabs.status': EGabsPaymentStatus.REFUND_HOLD } },
    { new: true, session },
  );
  if (updated) {
    original.gabs.status = EGabsPaymentStatus.REFUND_HOLD;
    return { allowed: true, reason: 'HELD' };
  }

  const fresh = await Transaction.findById(original._id, { 'gabs.status': 1 });
  const status = fresh?.gabs?.status;
  if (status === EGabsPaymentStatus.REFUND_HOLD || status === EGabsPaymentStatus.EXCLUDED) {
    return { allowed: false, reason: 'IN_PROGRESS' };
  }
  return { allowed: false, reason: 'POSTED' };
}

/**
 * Record a refund request that must be handled outside the platform after the
 * payment has been sent to GABS. Idempotent per payment while the request is OPEN.
 */
async function recordPostGabsRefundRequest(input: {
  original: ITransaction;
  reason: string;
  requestedBy?: any;
  notes?: string;
}): Promise<void> {
  const { original } = input;
  await GabsRefundRequest.findOneAndUpdate(
    { transactionId: original._id, status: EGabsRefundRequestStatus.OPEN },
    {
      $setOnInsert: {
        transactionId: original._id,
        auctionId: original.auctionId,
        itemId: original.itemId,
        buyerId: original.buyerId,
        amount: original.amount,
        currency: original.currency,
        reason: input.reason,
        requestedBy: input.requestedBy,
        notes: input.notes,
      },
    },
    { upsert: true, new: true },
  );
}

/**
 * Throw the exact post-cut-off error and record the request. Callers use this when
 * holdOriginalForRefund reports POSTED.
 */
async function refusePostGabsRefund(input: {
  original: ITransaction;
  reason: string;
  requestedBy?: any;
  notes?: string;
}): Promise<never> {
  await recordPostGabsRefundRequest(input);
  throw new ForbiddenError(GABS_POST_CUTOFF_REFUND_MESSAGE);
}

/**
 * Move the original payment to EXCLUDED once its refund has completed.
 * Must run in the same database transaction as the refund status update.
 *
 * When the refunded payment is a purchase (including a buyout), the winner's
 * reservation for the same lot must also be EXCLUDED: the spec says it is never
 * posted when the purchase is refunded in a dispute.
 */
async function markOriginalExcluded(originalId: any, session?: ClientSession): Promise<void> {
  const lookup = Transaction.findById(originalId, {
    transactionType: 1,
    itemId: 1,
    buyerId: 1,
    'gabs.status': 1,
  });
  if (session) lookup.session(session);
  const original = await lookup;
  if (!original?.gabs) {
    return;
  }

  await Transaction.updateOne(
    { _id: originalId, 'gabs.status': { $exists: true } },
    { $set: { 'gabs.status': EGabsPaymentStatus.EXCLUDED } },
    { session },
  );

  if (original.transactionType === ETransactionType.PURCHASE) {
    await Transaction.updateMany(
      {
        itemId: original.itemId,
        buyerId: original.buyerId,
        transactionType: ETransactionType.RESERVATION,
        status: EPaymentStatus.COMPLETED,
        'gabs.status': {
          $in: [
            EGabsPaymentStatus.NOT_READY,
            EGabsPaymentStatus.READY,
            EGabsPaymentStatus.REFUND_HOLD,
          ],
        },
      },
      { $set: { 'gabs.status': EGabsPaymentStatus.EXCLUDED } },
      { session },
    );
  }
}

async function setReady(
  filter: Record<string, any>,
  session?: ClientSession,
): Promise<number> {
  const result = await Transaction.updateMany(
    { ...filter, 'gabs.status': EGabsPaymentStatus.NOT_READY },
    {
      $set: {
        'gabs.status': EGabsPaymentStatus.READY,
        'gabs.readyAt': new Date(),
      },
    },
    { session },
  );
  return result.modifiedCount ?? 0;
}

/**
 * Collection COLLECTED/FORFEITED or dispute RESOLVED without refund: the purchase
 * and the winner's reservation become READY. The winner's reservation is found by
 * lot + buyer, not relatedTransaction.
 */
async function markCollectionRevenueReady(
  collection: ICollection,
  session?: ClientSession,
): Promise<number> {
  const purchaseMoved = await setReady(
    { _id: collection.purchaseTransactionId, transactionType: ETransactionType.PURCHASE },
    session,
  );
  const reservationMoved = await setReady(
    {
      itemId: collection.itemId,
      buyerId: collection.buyerId,
      transactionType: ETransactionType.RESERVATION,
      status: EPaymentStatus.COMPLETED,
    },
    session,
  );
  return purchaseMoved + reservationMoved;
}

async function markWinnerReservationReady(
  itemId: any,
  buyerId: any,
  session?: ClientSession,
): Promise<number> {
  return setReady(
    {
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      status: EPaymentStatus.COMPLETED,
    },
    session,
  );
}

/**
 * Hourly job: winner purchase placeholders past paymentDueAt with no completed
 * purchase are cancelled and the winner's reservation becomes READY (kept as revenue).
 * A payment under way at the deadline (PayGate session pending) is left to finish.
 */
async function processWinnerPaymentDeadlines(): Promise<{ cancelled: number }> {
  const now = new Date();
  const overdue = await Transaction.find({
    transactionType: ETransactionType.PURCHASE,
    paymentDueAt: { $lt: now },
    status: {
      $in: [EPaymentStatus.PENDING, EPaymentStatus.FAILED, EPaymentStatus.CANCELLED],
    },
  });

  let cancelled = 0;
  for (const tx of overdue) {
    const meta = tx.metadata as Map<string, string> | undefined;
    const hasPaySession = Boolean(meta?.get?.('PAY_REQUEST_ID'));
    if (tx.status === EPaymentStatus.PENDING && hasPaySession) {
      continue;
    }

    const completedPurchase = await Transaction.exists({
      itemId: tx.itemId,
      buyerId: tx.buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.COMPLETED,
    });
    if (completedPurchase) {
      continue;
    }

    await Transaction.updateOne(
      {
        _id: tx._id,
        status: { $in: [EPaymentStatus.PENDING, EPaymentStatus.FAILED, EPaymentStatus.CANCELLED] },
      },
      { $set: { status: EPaymentStatus.CANCELLED } },
    );
    await markWinnerReservationReady(tx.itemId, tx.buyerId);
    cancelled++;
  }
  return { cancelled };
}

/**
 * Posting-time sweep: move this auction's NOT_READY payments to READY wherever
 * the refund-plan rules now hold (repairs anything a missed event left behind).
 */
async function sweepAuctionReady(auctionId: string): Promise<number> {
  let moved = 0;

  // 1. Collections that are finished: collected, forfeited, or resolved without refund.
  const collections = await Collection.find({
    auctionId,
    status: {
      $in: [ECollectionStatus.COLLECTED, ECollectionStatus.FORFEITED, ECollectionStatus.RESOLVED],
    },
  });
  for (const collection of collections) {
    if (collection.status === ECollectionStatus.RESOLVED) {
      // A RESOLVED collection with a refund is not revenue: skip it so neither
      // the purchase nor the winner's reservation can be moved to READY.
      const hasRefund = Boolean(collection.refundTransactionId) || Boolean(
        await Transaction.exists({
          relatedTransaction: collection.purchaseTransactionId,
          transactionType: ETransactionType.REFUND,
        }),
      );
      if (hasRefund) continue;

      const purchase = await Transaction.findById(collection.purchaseTransactionId, {
        'gabs.status': 1,
      });
      if (
        purchase?.gabs?.status === EGabsPaymentStatus.EXCLUDED ||
        purchase?.gabs?.status === EGabsPaymentStatus.REFUND_HOLD
      ) {
        continue;
      }
    }
    moved += await markCollectionRevenueReady(collection);
  }

  // 2. Winner reservations whose payment deadline has passed unpaid.
  const pendingReservations = await Transaction.find({
    auctionId,
    transactionType: ETransactionType.RESERVATION,
    status: EPaymentStatus.COMPLETED,
    'gabs.status': EGabsPaymentStatus.NOT_READY,
  });
  const now = new Date();
  for (const reservation of pendingReservations) {
    const item = await Item.findById(reservation.itemId, { winningBidder: 1 });
    if (!item?.winningBidder || item.winningBidder.toString() !== reservation.buyerId.toString()) {
      continue; // losing bidder reservations never post
    }
    const completedPurchase = await Transaction.exists({
      itemId: reservation.itemId,
      buyerId: reservation.buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.COMPLETED,
    });
    if (completedPurchase) continue;

    const overduePlaceholder = await Transaction.exists({
      itemId: reservation.itemId,
      buyerId: reservation.buyerId,
      transactionType: ETransactionType.PURCHASE,
      paymentDueAt: { $lt: now },
      status: { $ne: EPaymentStatus.COMPLETED },
    });
    if (overduePlaceholder) {
      moved += await setReady(
        {
          itemId: reservation.itemId,
          buyerId: reservation.buyerId,
          transactionType: ETransactionType.RESERVATION,
          status: EPaymentStatus.COMPLETED,
        },
      );
    }
  }

  return moved;
}

export default {
  getGabsCopyForPayment,
  buildRefundGabsCopy,
  holdOriginalForRefund,
  recordPostGabsRefundRequest,
  refusePostGabsRefund,
  markOriginalExcluded,
  markCollectionRevenueReady,
  markWinnerReservationReady,
  processWinnerPaymentDeadlines,
  sweepAuctionReady,
};
