/**
 * gabs-payment-service tests.
 *
 * Covers the GABS payment state machine and refund lock:
 *   - GABS copy creation at payment initiation (with enforcement)
 *   - Refund copy / refund hold / post-GABS refund request / cutoff message
 *   - READY transitions on collection completion and winner payment deadlines
 *   - Posting-time sweep
 */

// ─── Module mocks (hoisted by Jest before imports) ───────────────────────────

jest.mock('axios', () => {
  const mockMethods = {
    get: jest.fn().mockResolvedValue({ data: {} }),
    post: jest.fn().mockResolvedValue({ data: {} }),
    put: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  };
  return { __esModule: true, ...mockMethods, default: mockMethods };
});

jest.mock('../../../src/services/elasticsearch-service', () => ({
  esService: {
    indexItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
    indexAuction: jest.fn().mockResolvedValue(undefined),
    removeAuction: jest.fn().mockResolvedValue(undefined),
    updateItemsWithAuction: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../../src/index', () => ({
  firebase: {
    messaging: () => ({ send: jest.fn().mockResolvedValue(undefined) }),
  },
}));

// ─── Imports ─────────────────────────────────────────────────────────────────

import { Types } from 'mongoose';
import gabsPaymentService from '../../../src/services/gabs-payment-service';
import { GabsAccount } from '../../../src/models/gabs-account-model';
import { GabsRefundRequest, EGabsRefundRequestStatus } from '../../../src/models/gabs-refund-request-model';
import { Collection } from '../../../src/models/collection-model';
import { Auction } from '../../../src/models/auction-model';
import { Item } from '../../../src/models/item-model';
import { Transaction, ITransaction } from '../../../src/models/transaction-model';
import { User } from '../../../src/models/user-model';
import {
  ECollectionStatus,
  EGabsPaymentStatus,
  ERefundReason,
  EGabsVerificationStatus,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
  GABS_POST_CUTOFF_REFUND_MESSAGE,
} from '../../../src/globals';
import { BadRequestError, ForbiddenError } from '../../../src/shared/errors';
import { connectTestDb, disconnectTestDb, clearTestDb } from '../../helpers/db';
import { buildAuction } from '../../helpers/factories/auction.factory';
import { buildItem } from '../../helpers/factories/item.factory';
import { buildSeller } from '../../helpers/factories/user.factory';

// ─── Fixtures / helpers ──────────────────────────────────────────────────────

const VERIFIED_ACCOUNT = {
  ministry: 'Ministry of Agriculture',
  department: '1000',
  parentAccount: '100000',
  accountNumber: '00001',
  accountName: 'Vet Services Fees',
};

async function seedSeller(sectorType = ESectorType.GOVERNMENT) {
  return User.create({ ...buildSeller({ sectorType }), __t: 'Seller' } as any);
}

async function seedAccount(overrides: Record<string, unknown> = {}, sellerId?: Types.ObjectId) {
  const seller = sellerId ? { _id: sellerId } : await seedSeller();
  return GabsAccount.create({
    sellerId: seller._id,
    ...VERIFIED_ACCOUNT,
    verificationStatus: EGabsVerificationStatus.VERIFIED,
    active: true,
    ...overrides,
  });
}

function gabsCopy(overrides: Record<string, unknown> = {}) {
  return {
    accountId: new Types.ObjectId(),
    segment1: '1000',
    segment2: '00001',
    accountName: 'Vet Services Fees',
    status: EGabsPaymentStatus.NOT_READY,
    ...overrides,
  };
}

async function seedTransaction(overrides: Record<string, unknown> = {}): Promise<ITransaction> {
  return Transaction.create({
    auctionId: new Types.ObjectId(),
    itemId: new Types.ObjectId(),
    buyerId: new Types.ObjectId(),
    sellerId: new Types.ObjectId(),
    currency: 'BWP',
    amount: 1000,
    status: EPaymentStatus.COMPLETED,
    transactionType: ETransactionType.PURCHASE,
    metadata: {},
    ...overrides,
  });
}

// ─── Suite setup ─────────────────────────────────────────────────────────────

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('getGabsCopyForPayment', () => {
  it('returns a NOT_READY copy from the lot account for a government seller', async () => {
    const seller = await seedSeller();
    const account = await seedAccount({}, seller._id as any);
    const copy = await gabsPaymentService.getGabsCopyForPayment({
      item: { sellerId: seller._id, gabsAccountId: account._id },
      enforce: true,
    });
    expect(copy).toBeDefined();
    expect(copy!.accountId.toString()).toBe(account._id.toString());
    expect(copy!.segment1).toBe('1000');
    expect(copy!.segment2).toBe('00001');
    expect(copy!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('uses the registration fee account when useRegistrationFee is set', async () => {
    const seller = await seedSeller();
    const lotAccount = await seedAccount({ department: '1111', accountNumber: '11111' }, seller._id as any);
    const feeAccount = await seedAccount({ department: '2222', accountNumber: '22222', accountName: 'Registration Fees' }, seller._id as any);
    const copy = await gabsPaymentService.getGabsCopyForPayment({
      item: { sellerId: seller._id, gabsAccountId: lotAccount._id },
      auction: { hasRegistrationFee: true, registrationFeeGabsAccountId: feeAccount._id },
      useRegistrationFee: true,
      enforce: true,
    });
    expect(copy!.accountId.toString()).toBe(feeAccount._id.toString());
    expect(copy!.segment1).toBe('2222');
    expect(copy!.segment2).toBe('22222');
  });

  it('refuses a government payment with no account when enforce is true', async () => {
    const seller = await seedSeller();
    await expect(
      gabsPaymentService.getGabsCopyForPayment({
        item: { sellerId: seller._id },
        enforce: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('returns undefined for a government payment with no account when enforce is false', async () => {
    const seller = await seedSeller();
    const copy = await gabsPaymentService.getGabsCopyForPayment({
      item: { sellerId: seller._id },
      enforce: false,
    });
    expect(copy).toBeUndefined();
  });

  it('returns undefined for a private seller with no account', async () => {
    const seller = await seedSeller(ESectorType.PRIVATE);
    const copy = await gabsPaymentService.getGabsCopyForPayment({
      item: { sellerId: seller._id },
      enforce: true,
    });
    expect(copy).toBeUndefined();
  });

  it('refuses an unverified account when enforce is true', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(
      { verificationStatus: EGabsVerificationStatus.UNVERIFIED },
      seller._id as any,
    );
    await expect(
      gabsPaymentService.getGabsCopyForPayment({
        item: { sellerId: seller._id, gabsAccountId: account._id },
        enforce: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('refuses an inactive account when enforce is true', async () => {
    const seller = await seedSeller();
    const account = await seedAccount({ active: false }, seller._id as any);
    await expect(
      gabsPaymentService.getGabsCopyForPayment({
        item: { sellerId: seller._id, gabsAccountId: account._id },
        enforce: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('buildRefundGabsCopy', () => {
  it('returns undefined when the original has no gabs copy', async () => {
    const tx = await seedTransaction();
    expect(gabsPaymentService.buildRefundGabsCopy(tx)).toBeUndefined();
  });

  it('copies the account and marks the refund copy EXCLUDED', async () => {
    const tx = await seedTransaction({ gabs: gabsCopy({ status: EGabsPaymentStatus.READY }) });
    const copy = gabsPaymentService.buildRefundGabsCopy(tx);
    expect(copy).toBeDefined();
    expect(copy!.accountId.toString()).toBe(tx.gabs!.accountId.toString());
    expect(copy!.segment1).toBe('1000');
    expect(copy!.segment2).toBe('00001');
    expect(copy!.status).toBe(EGabsPaymentStatus.EXCLUDED);
  });
});

describe('holdOriginalForRefund', () => {
  it('allows refund when the original has no gabs copy', async () => {
    const tx = await seedTransaction();
    const result = await gabsPaymentService.holdOriginalForRefund(tx);
    expect(result).toEqual({ allowed: true, reason: 'NO_GABS' });
  });

  it.each([EGabsPaymentStatus.NOT_READY, EGabsPaymentStatus.READY])(
    'holds a %s payment and reports allowed',
    async (status) => {
      const tx = await seedTransaction({ gabs: gabsCopy({ status }) });
      const result = await gabsPaymentService.holdOriginalForRefund(tx);
      expect(result).toEqual({ allowed: true, reason: 'HELD' });
      const fresh = await Transaction.findById(tx._id);
      expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.REFUND_HOLD);
    },
  );

  it.each([
    EGabsPaymentStatus.BATCHED,
    EGabsPaymentStatus.POSTED,
    EGabsPaymentStatus.ERROR,
  ])('refuses refund of a %s payment with reason POSTED', async (status) => {
    const tx = await seedTransaction({ gabs: gabsCopy({ status }) });
    const result = await gabsPaymentService.holdOriginalForRefund(tx);
    expect(result).toEqual({ allowed: false, reason: 'POSTED' });
    const fresh = await Transaction.findById(tx._id);
    expect(fresh!.gabs!.status).toBe(status);
  });

  it.each([EGabsPaymentStatus.REFUND_HOLD, EGabsPaymentStatus.EXCLUDED])(
    'refuses refund of a %s payment with reason IN_PROGRESS',
    async (status) => {
      const tx = await seedTransaction({ gabs: gabsCopy({ status }) });
      const result = await gabsPaymentService.holdOriginalForRefund(tx);
      expect(result).toEqual({ allowed: false, reason: 'IN_PROGRESS' });
    },
  );
});

describe('post-GABS refund requests', () => {
  it('records a post-GABS refund request idempotently', async () => {
    const tx = await seedTransaction({ gabs: gabsCopy({ status: EGabsPaymentStatus.POSTED }) });
    await gabsPaymentService.recordPostGabsRefundRequest({ original: tx, reason: 'First reason' });
    await gabsPaymentService.recordPostGabsRefundRequest({ original: tx, reason: 'Second reason' });

    const requests = await GabsRefundRequest.find({ transactionId: tx._id });
    expect(requests).toHaveLength(1);
    expect(requests[0].status).toBe(EGabsRefundRequestStatus.OPEN);
    expect(requests[0].reason).toBe('First reason');
    expect(requests[0].amount).toBe(tx.amount);
  });

  it('refusePostGabsRefund records the request and throws the exact cutoff message', async () => {
    const tx = await seedTransaction({ gabs: gabsCopy({ status: EGabsPaymentStatus.BATCHED }) });
    await expect(
      gabsPaymentService.refusePostGabsRefund({ original: tx, reason: 'Too late' }),
    ).rejects.toThrow(GABS_POST_CUTOFF_REFUND_MESSAGE);

    const request = await GabsRefundRequest.findOne({ transactionId: tx._id });
    expect(request).not.toBeNull();
    expect(request!.reason).toBe('Too late');
  });

  it('markOriginalExcluded moves a gabs payment to EXCLUDED', async () => {
    const tx = await seedTransaction({ gabs: gabsCopy({ status: EGabsPaymentStatus.REFUND_HOLD }) });
    await gabsPaymentService.markOriginalExcluded(tx._id);
    const fresh = await Transaction.findById(tx._id);
    expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
  });

  it('markOriginalExcluded also excludes the winner reservation when a purchase is refunded', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.REFUND_HOLD }),
    });
    const winnerReservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.READY }),
    });
    const otherBuyerReservation = await seedTransaction({
      itemId,
      buyerId: new Types.ObjectId(),
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });

    await gabsPaymentService.markOriginalExcluded(purchase._id);

    expect((await Transaction.findById(purchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
    expect((await Transaction.findById(winnerReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
    expect((await Transaction.findById(otherBuyerReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('markOriginalExcluded does not touch the purchase when a reservation is refunded', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const reservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.REFUND_HOLD }),
    });
    const purchase = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });

    await gabsPaymentService.markOriginalExcluded(reservation._id);

    expect((await Transaction.findById(reservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
    expect((await Transaction.findById(purchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });
});

describe('markCollectionRevenueReady', () => {
  it('moves the purchase and winner reservation from NOT_READY to READY', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy(),
    });
    const winnerReservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    const otherBuyerReservation = await seedTransaction({
      itemId,
      buyerId: new Types.ObjectId(),
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });

    const collection = await Collection.create({
      itemId,
      auctionId: purchase.auctionId,
      buyerId,
      sellerId: purchase.sellerId,
      purchaseTransactionId: purchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.COLLECTED,
    });

    const moved = await gabsPaymentService.markCollectionRevenueReady(collection);
    expect(moved).toBe(2);

    const purchaseFresh = await Transaction.findById(purchase._id);
    const winnerFresh = await Transaction.findById(winnerReservation._id);
    const otherFresh = await Transaction.findById(otherBuyerReservation._id);
    expect(purchaseFresh!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect(purchaseFresh!.gabs!.readyAt).toBeInstanceOf(Date);
    expect(winnerFresh!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect(otherFresh!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('does not overwrite a payment that is already past NOT_READY', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.REFUND_HOLD }),
    });
    const collection = await Collection.create({
      itemId,
      auctionId: purchase.auctionId,
      buyerId,
      sellerId: purchase.sellerId,
      purchaseTransactionId: purchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.COLLECTED,
    });

    await gabsPaymentService.markCollectionRevenueReady(collection);
    const fresh = await Transaction.findById(purchase._id);
    expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.REFUND_HOLD);
  });
});

describe('processWinnerPaymentDeadlines', () => {
  it('cancels an overdue unpaid winner placeholder and makes the reservation READY', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const reservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    const placeholder = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.PENDING,
      paymentDueAt: new Date(Date.now() - 60_000),
      gabs: gabsCopy(),
    });

    const result = await gabsPaymentService.processWinnerPaymentDeadlines();
    expect(result.cancelled).toBe(1);

    const placeholderFresh = await Transaction.findById(placeholder._id);
    const reservationFresh = await Transaction.findById(reservation._id);
    expect(placeholderFresh!.status).toBe(EPaymentStatus.CANCELLED);
    expect(reservationFresh!.gabs!.status).toBe(EGabsPaymentStatus.READY);
  });

  it('skips a placeholder with a PayGate session under way', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const reservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    const placeholder = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.PENDING,
      paymentDueAt: new Date(Date.now() - 60_000),
      metadata: { PAY_REQUEST_ID: 'pay-123' },
      gabs: gabsCopy(),
    });

    const result = await gabsPaymentService.processWinnerPaymentDeadlines();
    expect(result.cancelled).toBe(0);
    expect((await Transaction.findById(placeholder._id))!.status).toBe(EPaymentStatus.PENDING);
    expect((await Transaction.findById(reservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('skips when a completed purchase already exists for the lot', async () => {
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const reservation = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.COMPLETED,
      paymentDueAt: new Date(Date.now() - 60_000),
    });
    const placeholder = await seedTransaction({
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.PENDING,
      paymentDueAt: new Date(Date.now() - 60_000),
      gabs: gabsCopy(),
    });

    const result = await gabsPaymentService.processWinnerPaymentDeadlines();
    expect(result.cancelled).toBe(0);
    expect((await Transaction.findById(placeholder._id))!.status).toBe(EPaymentStatus.PENDING);
    expect((await Transaction.findById(reservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });
});

describe('sweepAuctionReady', () => {
  it('moves finished collections, overdue winner reservations and leaves losing reservations alone', async () => {
    const auction = await Auction.create({
      ...buildAuction(),
      thumbnailUrl: 'https://example.com/t.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.9, -24.6] },
      publishedBy: new Types.ObjectId(),
    });
    const auctionId = auction._id;

    // Finished collection -> purchase + winner reservation READY.
    const collectedItemId = new Types.ObjectId();
    const collectedBuyerId = new Types.ObjectId();
    const collectedPurchase = await seedTransaction({
      auctionId,
      itemId: collectedItemId,
      buyerId: collectedBuyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy(),
    });
    const collectedReservation = await seedTransaction({
      auctionId,
      itemId: collectedItemId,
      buyerId: collectedBuyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    await Collection.create({
      itemId: collectedItemId,
      auctionId,
      buyerId: collectedBuyerId,
      sellerId: collectedPurchase.sellerId,
      purchaseTransactionId: collectedPurchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.COLLECTED,
    });

    // Winner with overdue placeholder -> reservation READY.
    const overdueBuyerId = new Types.ObjectId();
    const overdueSellerId = new Types.ObjectId();
    const overdueItem = await Item.create(buildItem({
      auctionId,
      sellerId: overdueSellerId,
      winningBidder: overdueBuyerId,
      metadata: { isLivestock: false },
    } as any));
    const overdueReservation = await seedTransaction({
      auctionId,
      itemId: overdueItem._id,
      buyerId: overdueBuyerId,
      sellerId: overdueSellerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });
    await seedTransaction({
      auctionId,
      itemId: overdueItem._id,
      buyerId: overdueBuyerId,
      sellerId: overdueSellerId,
      transactionType: ETransactionType.PURCHASE,
      status: EPaymentStatus.PENDING,
      paymentDueAt: new Date(Date.now() - 60_000),
      gabs: gabsCopy(),
    });

    // Losing bidder reservation -> never posts.
    const losingItem = await Item.create(buildItem({
      auctionId,
      sellerId: new Types.ObjectId(),
      winningBidder: new Types.ObjectId(),
      metadata: { isLivestock: false },
    } as any));
    const losingReservation = await seedTransaction({
      auctionId,
      itemId: losingItem._id,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy(),
    });

    const moved = await gabsPaymentService.sweepAuctionReady(auctionId.toString());
    expect(moved).toBeGreaterThanOrEqual(3);

    expect((await Transaction.findById(collectedPurchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect((await Transaction.findById(collectedReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect((await Transaction.findById(overdueReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect((await Transaction.findById(losingReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('skips a RESOLVED collection that has a refund', async () => {
    const auction = await Auction.create({
      ...buildAuction(),
      thumbnailUrl: 'https://example.com/t.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.9, -24.6] },
      publishedBy: new Types.ObjectId(),
    });
    const auctionId = auction._id;
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.EXCLUDED }),
    });
    const winnerReservation = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });
    const refund = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.REFUND,
      relatedTransaction: purchase._id,
      gabs: gabsCopy({ status: EGabsPaymentStatus.EXCLUDED }),
    });
    await Collection.create({
      itemId,
      auctionId,
      buyerId,
      sellerId: purchase.sellerId,
      purchaseTransactionId: purchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.RESOLVED,
      refundReason: ERefundReason.DISPUTE_RESOLVED,
      refundTransactionId: refund._id,
    });

    await gabsPaymentService.sweepAuctionReady(auctionId.toString());

    expect((await Transaction.findById(purchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
    expect((await Transaction.findById(winnerReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('skips a RESOLVED collection whose purchase was excluded with no refund row found', async () => {
    const auction = await Auction.create({
      ...buildAuction(),
      thumbnailUrl: 'https://example.com/t.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.9, -24.6] },
      publishedBy: new Types.ObjectId(),
    });
    const auctionId = auction._id;
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.EXCLUDED }),
    });
    const winnerReservation = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });
    await Collection.create({
      itemId,
      auctionId,
      buyerId,
      sellerId: purchase.sellerId,
      purchaseTransactionId: purchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.RESOLVED,
    });

    await gabsPaymentService.sweepAuctionReady(auctionId.toString());

    expect((await Transaction.findById(purchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.EXCLUDED);
    expect((await Transaction.findById(winnerReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
  });

  it('moves a RESOLVED collection with no refund to READY', async () => {
    const auction = await Auction.create({
      ...buildAuction(),
      thumbnailUrl: 'https://example.com/t.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.9, -24.6] },
      publishedBy: new Types.ObjectId(),
    });
    const auctionId = auction._id;
    const itemId = new Types.ObjectId();
    const buyerId = new Types.ObjectId();
    const purchase = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });
    const winnerReservation = await seedTransaction({
      auctionId,
      itemId,
      buyerId,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({ status: EGabsPaymentStatus.NOT_READY }),
    });
    await Collection.create({
      itemId,
      auctionId,
      buyerId,
      sellerId: purchase.sellerId,
      purchaseTransactionId: purchase._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.RESOLVED,
    });

    await gabsPaymentService.sweepAuctionReady(auctionId.toString());

    expect((await Transaction.findById(purchase._id))!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect((await Transaction.findById(winnerReservation._id))!.gabs!.status).toBe(EGabsPaymentStatus.READY);
  });
});
