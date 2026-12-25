/**
 * gabs-posting-service tests.
 *
 * Covers the posting flow from the GABS revenue posting spec:
 *   - Posting blockers and posting-time account recheck
 *   - Preview grouped by (segment1, segment2) with lot breakdown
 *   - Post: claim READY -> BATCHED, batch number, Oracle send, rollback, uncertain commit
 *   - Poll: SENT/POSTED/ERROR mapping, SENDING reconcile, 24h admin alert
 *   - Resend failed payments as a new run number
 *   - Daily posting reminder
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

jest.mock('../../../src/shared/gabs-oracle', () => {
  class GabsOracleCommitUncertainError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'GabsOracleCommitUncertainError';
    }
  }
  return {
    __esModule: true,
    GabsOracleCommitUncertainError,
    insertGabsBatch: jest.fn(),
    readGabsBatchResults: jest.fn(),
  };
});

jest.mock('../../../src/services/gabs-account-service', () => ({
  __esModule: true,
  default: {
    recheckAccountForPosting: jest.fn(),
  },
}));

jest.mock('../../../src/services/bid-service', () => ({
  __esModule: true,
  default: {
    getWinningBid: jest.fn(),
  },
}));

// ─── Imports ─────────────────────────────────────────────────────────────────

import axios from 'axios';
import { Types } from 'mongoose';
import gabsPostingService from '../../../src/services/gabs-posting-service';
import gabsAccountService from '../../../src/services/gabs-account-service';
import bidService from '../../../src/services/bid-service';
import {
  GabsOracleCommitUncertainError,
  insertGabsBatch,
  readGabsBatchResults,
} from '../../../src/shared/gabs-oracle';
import { Auction, IAuction } from '../../../src/models/auction-model';
import { Collection } from '../../../src/models/collection-model';
import { GabsAccount } from '../../../src/models/gabs-account-model';
import { GabsBatch } from '../../../src/models/gabs-batch-model';
import { Item } from '../../../src/models/item-model';
import { Transaction } from '../../../src/models/transaction-model';
import { User } from '../../../src/models/user-model';
import {
  EAuctionStatus,
  ECollectionStatus,
  EGabsBatchStatus,
  EGabsPaymentStatus,
  EGabsVerificationStatus,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
} from '../../../src/globals';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../src/shared/errors';
import { connectTestDb, disconnectTestDb, clearTestDb } from '../../helpers/db';
import { buildAuction } from '../../helpers/factories/auction.factory';
import { buildItem } from '../../helpers/factories/item.factory';
import { buildAdmin, buildSeller } from '../../helpers/factories/user.factory';

const insertMock = insertGabsBatch as jest.Mock;
const readResultsMock = readGabsBatchResults as jest.Mock;
const recheckMock = gabsAccountService.recheckAccountForPosting as jest.Mock;
const winningBidMock = bidService.getWinningBid as jest.Mock;
const postMock = (axios as any).post as jest.Mock;

// ─── Fixtures / helpers ──────────────────────────────────────────────────────

async function seedSeller(sectorType = ESectorType.GOVERNMENT) {
  return User.create({ ...buildSeller({ sectorType }), __t: 'Seller' } as any);
}

async function seedAdmin() {
  return User.create({ ...buildAdmin(), __t: 'Admin' } as any);
}

async function seedAccount(sellerId: any, overrides: Record<string, unknown> = {}) {
  return GabsAccount.create({
    sellerId,
    ministry: 'Ministry of Agriculture',
    department: '1000',
    parentAccount: '100000',
    accountNumber: '00001',
    accountName: 'Vet Services Fees',
    active: true,
    verificationStatus: EGabsVerificationStatus.VERIFIED,
    ...overrides,
  });
}

async function seedAuction(overrides: Partial<IAuction> = {}) {
  return Auction.create({
    ...buildAuction({
      status: EAuctionStatus.ENDED,
      sectorType: ESectorType.GOVERNMENT,
      hasRegistrationFee: false,
      ...overrides,
    }),
    thumbnailUrl: 'https://example.com/t.jpg',
    auctionCoordinates: { type: 'Point', coordinates: [25.9, -24.6] },
    publishedBy: new Types.ObjectId(),
  } as any);
}

function gabsCopy(overrides: Record<string, unknown> = {}) {
  return {
    accountId: new Types.ObjectId(),
    segment1: '1000',
    segment2: '00001',
    accountName: 'Vet Services Fees',
    status: EGabsPaymentStatus.READY,
    ...overrides,
  };
}

async function seedReadyPayment(overrides: Record<string, unknown> = {}) {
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
    gabs: gabsCopy(),
    ...overrides,
  });
}

/**
 * One eligible auction: ENDED, no fee, one gov seller selling one lot whose
 * account is verified, one READY completed purchase on that lot.
 */
async function seedEligibleAuction() {
  const seller = await seedSeller();
  const account = await seedAccount(seller._id);
  const auction = await seedAuction();
  const item = await Item.create(buildItem({
    auctionId: auction._id,
    sellerId: seller._id,
    gabsAccountId: account._id,
    metadata: { isLivestock: false },
  } as any));
  const payment = await seedReadyPayment({
    auctionId: auction._id,
    itemId: item._id,
    sellerId: seller._id,
    gabs: gabsCopy({
      accountId: account._id,
      segment1: '1000',
      segment2: '00001',
    }),
  });
  return { seller, account, auction, item, payment };
}

// ─── Suite setup ─────────────────────────────────────────────────────────────

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

beforeEach(() => {
  jest.clearAllMocks();
  insertMock.mockResolvedValue(undefined);
  readResultsMock.mockResolvedValue([]);
  recheckMock.mockResolvedValue(null);
  winningBidMock.mockResolvedValue(null);
  postMock.mockResolvedValue({ data: {} });
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('resolveBatchDate', () => {
  it('uses GABS_TEST_BATCH_DATE outside production', () => {
    const date = gabsPostingService.resolveBatchDate();
    expect(date.toISOString()).toBe(new Date(process.env.GABS_TEST_BATCH_DATE!).toISOString());
  });
});

describe('getPostingBlockers', () => {
  it('blocks an auction that has not ended', async () => {
    const auction = await seedAuction({ status: EAuctionStatus.ACTIVE });
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('AUCTION_NOT_ENDED');
  });

  it('blocks while there are PENDING payments', async () => {
    const { auction, item, payment } = await seedEligibleAuction();
    await seedReadyPayment({
      auctionId: auction._id,
      itemId: item._id,
      sellerId: payment.sellerId,
      status: EPaymentStatus.PENDING,
    });
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers).toHaveLength(1);
    expect(blockers[0].code).toBe('PENDING_PAYMENTS');
  });

  it('blocks while a payment is on REFUND_HOLD', async () => {
    const { auction, item, payment } = await seedEligibleAuction();
    await seedReadyPayment({
      auctionId: auction._id,
      itemId: item._id,
      sellerId: payment.sellerId,
      gabs: gabsCopy({ status: EGabsPaymentStatus.REFUND_HOLD }),
    });
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('REFUNDS_OPEN');
  });

  it('blocks while a refund needs a manual refund', async () => {
    const { auction, item, payment } = await seedEligibleAuction();
    await Transaction.create({
      auctionId: auction._id,
      itemId: item._id,
      buyerId: payment.buyerId,
      sellerId: payment.sellerId,
      currency: 'BWP',
      amount: 500,
      status: EPaymentStatus.PENDING,
      transactionType: ETransactionType.REFUND,
      metadata: { needsManualRefund: 'true' },
    });
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('REFUNDS_OPEN');
  });

  it('blocks while a collection is awaiting collection or disputed', async () => {
    const { auction, item, payment } = await seedEligibleAuction();
    await Collection.create({
      itemId: item._id,
      auctionId: auction._id,
      buyerId: payment.buyerId,
      sellerId: payment.sellerId,
      purchaseTransactionId: payment._id,
      otpCodeHash: 'hash',
      collectionDeadline: new Date(),
      status: ECollectionStatus.AWAITING_COLLECTION,
    });
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('OPEN_COLLECTIONS');
  });

  it('blocks a government lot with no GABS account', async () => {
    const { auction } = await seedEligibleAuction();
    const seller = await seedSeller();
    await Item.create(buildItem({
      auctionId: auction._id,
      sellerId: seller._id,
      metadata: { isLivestock: false },
    } as any));
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('MISSING_GABS_ACCOUNT');
  });

  it('blocks a government fee auction with no registration-fee account', async () => {
    const { auction } = await seedEligibleAuction();
    await Auction.updateOne(
      { _id: auction._id },
      { $set: { hasRegistrationFee: true } },
    );
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    const missing = blockers.find((b) => b.code === 'MISSING_GABS_ACCOUNT');
    expect(missing).toBeDefined();
    expect(missing!.accountIds).toContain('registrationFeeGabsAccountId');
  });

  it('blocks an inactive GABS account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, { active: false });
    const auction = await seedAuction();
    await Item.create(buildItem({
      auctionId: auction._id,
      sellerId: seller._id,
      gabsAccountId: account._id,
      metadata: { isLivestock: false },
    } as any));
    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('INACTIVE_GABS_ACCOUNT');
  });

  it('blocks an unverified account, and passes when the posting recheck verifies it', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, {
      verificationStatus: EGabsVerificationStatus.UNVERIFIED,
    });
    const auction = await seedAuction();
    await Item.create(buildItem({
      auctionId: auction._id,
      sellerId: seller._id,
      gabsAccountId: account._id,
      metadata: { isLivestock: false },
    } as any));

    const blockers = await gabsPostingService.getPostingBlockers(auction._id.toString());
    expect(blockers.map((b) => b.code)).toContain('UNVERIFIED_GABS_ACCOUNT');
    expect(recheckMock).not.toHaveBeenCalled();

    recheckMock.mockResolvedValue({
      ...account.toObject(),
      verificationStatus: EGabsVerificationStatus.VERIFIED,
    });
    const rechecked = await gabsPostingService.getPostingBlockers(
      auction._id.toString(),
      { recheck: true },
    );
    expect(recheckMock).toHaveBeenCalledTimes(1);
    expect(rechecked.map((b) => b.code)).not.toContain('UNVERIFIED_GABS_ACCOUNT');
  });

  it('throws NotFoundError for an unknown auction', async () => {
    await expect(
      gabsPostingService.getPostingBlockers(new Types.ObjectId().toHexString()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('auction access scoping', () => {
  it('getPostingBlockers rejects a non-creator seller when a currentUser is supplied', async () => {
    const { auction } = await seedEligibleAuction();
    const otherUser = await seedSeller();
    await expect(
      gabsPostingService.getPostingBlockers(auction._id.toString(), { currentUser: otherUser }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('getPostingBlockers allows the auction creator and an admin', async () => {
    const creator = await seedSeller();
    const auction = await seedAuction({ creatorId: creator._id });
    const admin = await seedAdmin();

    await expect(
      gabsPostingService.getPostingBlockers(auction._id.toString(), { currentUser: creator }),
    ).resolves.toEqual([]);
    await expect(
      gabsPostingService.getPostingBlockers(auction._id.toString(), { currentUser: admin }),
    ).resolves.toEqual([]);
  });

  it('getPostingPreview rejects a non-creator seller', async () => {
    const { auction } = await seedEligibleAuction();
    const otherUser = await seedSeller();
    await expect(
      gabsPostingService.getPostingPreview(auction._id.toString(), otherUser),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('getAccessibleAuctionIds returns null for admins and only created auctions for sellers', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    const mine = await seedAuction({ creatorId: seller._id });
    const theirs = await seedAuction({ creatorId: otherSeller._id });
    const admin = await seedAdmin();

    expect(await gabsPostingService.getAccessibleAuctionIds(admin)).toBeNull();
    const ids = await gabsPostingService.getAccessibleAuctionIds(seller);
    expect(ids).toEqual([mine._id.toString()]);
    expect(ids).not.toContain(theirs._id.toString());
  });
});

describe('getPostingPreview', () => {
  it('groups READY payments by account and shows the lot breakdown', async () => {
    const seller = await seedSeller();
    const accountA = await seedAccount(seller._id, {
      department: '1000',
      accountNumber: '00001',
      accountName: 'Account A',
    });
    const accountB = await seedAccount(seller._id, {
      department: '2000',
      accountNumber: '00002',
      accountName: 'Account B',
    });
    const auction = await seedAuction();
    const itemA = await Item.create(buildItem({
      auctionId: auction._id,
      sellerId: seller._id,
      gabsAccountId: accountA._id,
      title: { en: 'Lot A', tn: 'Lot A' },
      metadata: { isLivestock: false },
    } as any));
    const itemB = await Item.create(buildItem({
      auctionId: auction._id,
      sellerId: seller._id,
      gabsAccountId: accountB._id,
      title: { en: 'Lot B', tn: 'Lot B' },
      metadata: { isLivestock: false },
    } as any));
    const buyerId = new Types.ObjectId();

    const reservation = await seedReadyPayment({
      auctionId: auction._id,
      itemId: itemA._id,
      buyerId,
      sellerId: seller._id,
      amount: 300,
      transactionType: ETransactionType.RESERVATION,
      gabs: gabsCopy({
        accountId: accountA._id,
        segment1: '1000',
        segment2: '00001',
        accountName: 'Account A',
      }),
    });
    await seedReadyPayment({
      auctionId: auction._id,
      itemId: itemA._id,
      buyerId,
      sellerId: seller._id,
      amount: 700.25,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({
        accountId: accountA._id,
        segment1: '1000',
        segment2: '00001',
        accountName: 'Account A',
      }),
    });
    await seedReadyPayment({
      auctionId: auction._id,
      itemId: itemB._id,
      buyerId,
      sellerId: seller._id,
      amount: 50,
      transactionType: ETransactionType.PURCHASE,
      gabs: gabsCopy({
        accountId: accountB._id,
        segment1: '2000',
        segment2: '00002',
        accountName: 'Account B',
      }),
    });
    winningBidMock.mockResolvedValue({ bidAmount: 1500 });

    const preview = await gabsPostingService.getPostingPreview(auction._id.toString());
    expect(preview.blockers).toHaveLength(0);
    expect(preview.lines).toHaveLength(2);
    expect(preview.lines[0].segment1).toBe('1000');
    expect(preview.lines[0].segment2).toBe('00001');
    expect(preview.lines[0].amount).toBe(1000.25);
    expect(preview.lines[0].paymentCount).toBe(2);
    expect(preview.lines[0].lots).toHaveLength(1);
    expect(preview.lines[0].lots[0].winningBid).toBe(1500);
    expect(preview.lines[0].lots[0].reservationCredited).toBe(300);
    expect(preview.lines[0].lots[0].amountPaid).toBe(700.25);
    expect(preview.lines[0].lots[0].transactionIds).toContain(reservation._id.toString());
    expect(preview.lines[1].segment1).toBe('2000');
    expect(preview.lines[1].amount).toBe(50);
    expect(preview.totalAmount).toBe(1050.25);
  });

  it('reports blockers instead of pretending the auction can post', async () => {
    const { auction, item, payment } = await seedEligibleAuction();
    await seedReadyPayment({
      auctionId: auction._id,
      itemId: item._id,
      sellerId: payment.sellerId,
      status: EPaymentStatus.PENDING,
    });
    const preview = await gabsPostingService.getPostingPreview(auction._id.toString());
    expect(preview.blockers.map((b) => b.code)).toContain('PENDING_PAYMENTS');
  });
});

describe('postAuction', () => {
  it('blocks when the auction has blockers', async () => {
    const admin = await seedAdmin();
    const { auction } = await seedEligibleAuction();
    await Auction.updateOne({ _id: auction._id }, { $set: { status: EAuctionStatus.ACTIVE } });
    await expect(
      gabsPostingService.postAuction(admin, auction._id.toString()),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('blocks a non-admin who is not the auction creator', async () => {
    const otherUser = await seedSeller();
    const { auction } = await seedEligibleAuction();
    await expect(
      gabsPostingService.postAuction(otherUser, auction._id.toString()),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('blocks when there are no READY payments', async () => {
    const admin = await seedAdmin();
    const { auction, payment } = await seedEligibleAuction();
    await Transaction.updateOne(
      { _id: payment._id },
      { $set: { 'gabs.status': EGabsPaymentStatus.NOT_READY } },
    );
    await expect(
      gabsPostingService.postAuction(admin, auction._id.toString()),
    ).rejects.toBeInstanceOf(BadRequestError);
  });

  it('claims READY payments, creates a SENDING batch, sends to Oracle and marks it SENT', async () => {
    const admin = await seedAdmin();
    const { auction, payment } = await seedEligibleAuction();

    const batch = await gabsPostingService.postAuction(admin, auction._id.toString());

    expect(batch.orgBatchNo).toBe(`MOA/${auction.auctionNumber}/1`);
    expect(batch.orgBatchNo.length).toBeLessThanOrEqual(60);
    expect(batch.batchDate.toISOString()).toBe('2026-12-20T00:00:00.000Z');
    expect(batch.status).toBe(EGabsBatchStatus.SENT);
    expect(batch.lines).toHaveLength(1);
    expect(batch.lines[0].batchRecordNo).toBe(1);
    expect(batch.lines[0].segment1).toBe('1000');
    expect(batch.lines[0].segment2).toBe('00001');
    expect(batch.lines[0].amount).toBe(1000);
    expect(batch.lines[0].transactionIds.map(String)).toEqual([payment._id.toString()]);

    expect(insertMock).toHaveBeenCalledTimes(1);
    const sent = insertMock.mock.calls[0][0];
    expect(sent.orgBatchNo).toBe(batch.orgBatchNo);
    expect(sent.lines).toEqual([
      { batchRecordNo: 1, segment1: '1000', segment2: '00001', amount: 1000 },
    ]);
    expect(sent.comments.length).toBeLessThanOrEqual(240);

    const paymentFresh = await Transaction.findById(payment._id);
    expect(paymentFresh!.gabs!.status).toBe(EGabsPaymentStatus.BATCHED);
    expect(paymentFresh!.gabs!.batchId!.toString()).toBe(batch._id.toString());
  });

  it('uses the next run number for a second batch on the same auction', async () => {
    const admin = await seedAdmin();
    const { auction, item, payment, seller, account } = await seedEligibleAuction();
    const first = await gabsPostingService.postAuction(admin, auction._id.toString());
    expect(first.orgBatchNo).toBe(`MOA/${auction.auctionNumber}/1`);

    await seedReadyPayment({
      auctionId: auction._id,
      itemId: item._id,
      sellerId: seller._id,
      gabs: gabsCopy({ accountId: account._id }),
    });
    const second = await gabsPostingService.postAuction(admin, auction._id.toString());
    expect(second.orgBatchNo).toBe(`MOA/${auction.auctionNumber}/2`);
  });

  it('rolls payments back to READY and deletes the batch when Oracle insert fails', async () => {
    const admin = await seedAdmin();
    const { auction, payment } = await seedEligibleAuction();
    insertMock.mockRejectedValueOnce(new Error('ORA-00942'));

    await expect(
      gabsPostingService.postAuction(admin, auction._id.toString()),
    ).rejects.toThrow('ORA-00942');

    const fresh = await Transaction.findById(payment._id);
    expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.READY);
    expect(fresh!.gabs!.batchId).toBeUndefined();
    expect(await GabsBatch.countDocuments({})).toBe(0);
  });

  it('confirms SENT when an uncertain commit is found in GABS', async () => {
    const admin = await seedAdmin();
    const { auction, payment } = await seedEligibleAuction();
    insertMock.mockRejectedValueOnce(new GabsOracleCommitUncertainError('connection lost'));
    readResultsMock.mockResolvedValueOnce([{ batchRecordNo: 1, gabsBatchNumber: 'G-1' }]);

    const batch = await gabsPostingService.postAuction(admin, auction._id.toString());
    expect(batch.status).toBe(EGabsBatchStatus.SENT);
    expect(readResultsMock).toHaveBeenCalledWith(batch.orgBatchNo);
    expect((await Transaction.findById(payment._id))!.gabs!.status).toBe(EGabsPaymentStatus.BATCHED);
  });

  it('leaves the batch SENDING and payments BATCHED when an uncertain commit cannot be confirmed', async () => {
    const admin = await seedAdmin();
    const { auction, payment } = await seedEligibleAuction();
    insertMock.mockRejectedValueOnce(new GabsOracleCommitUncertainError('connection lost'));
    readResultsMock.mockResolvedValueOnce([]);

    await expect(
      gabsPostingService.postAuction(admin, auction._id.toString()),
    ).rejects.toBeInstanceOf(GabsOracleCommitUncertainError);

    const batches = await GabsBatch.find({});
    expect(batches).toHaveLength(1);
    expect(batches[0].status).toBe(EGabsBatchStatus.SENDING);
    expect((await Transaction.findById(payment._id))!.gabs!.status).toBe(EGabsPaymentStatus.BATCHED);
  });
});

describe('pollGabsResults', () => {
  async function seedSentBatch(status = EGabsBatchStatus.SENT) {
    const batchId = new Types.ObjectId();
    const tx1 = await seedReadyPayment({
      gabs: gabsCopy({ status: EGabsPaymentStatus.BATCHED, batchId }),
    });
    const tx2 = await seedReadyPayment({
      gabs: gabsCopy({ status: EGabsPaymentStatus.BATCHED, batchId }),
    });
    const batch = await GabsBatch.create({
      _id: batchId,
      auctionId: new Types.ObjectId(),
      postedBy: new Types.ObjectId(),
      orgBatchNo: `MOA/${new Types.ObjectId().toHexString().slice(0, 8)}/1`,
      batchDate: new Date('2026-12-20T00:00:00.000Z'),
      status,
      lines: [
        {
          batchRecordNo: 1,
          segment1: '1000',
          segment2: '00001',
          amount: 1000,
          transactionIds: [tx1._id],
        },
        {
          batchRecordNo: 2,
          segment1: '2000',
          segment2: '00002',
          amount: 1000,
          transactionIds: [tx2._id],
        },
      ],
    });
    return { batch, tx1, tx2 };
  }

  it('marks posted payments POSTED and failed payments ERROR, batch PARTLY_FAILED', async () => {
    const { batch, tx1, tx2 } = await seedSentBatch();
    readResultsMock.mockResolvedValue([
      { batchRecordNo: 1, gabsBatchNumber: 'GABS-1' },
      { batchRecordNo: 2, errorCode: 'E01' },
    ]);

    const result = await gabsPostingService.pollGabsResults();
    expect(result.polled).toBe(1);

    const batchFresh = (await GabsBatch.findById(batch._id))!;
    expect(batchFresh.status).toBe(EGabsBatchStatus.PARTLY_FAILED);
    expect(batchFresh.lines[0].gabsBatchNumber).toBe('GABS-1');
    expect(batchFresh.lines[1].errorCode).toBe('E01');
    expect((await Transaction.findById(tx1._id))!.gabs!.status).toBe(EGabsPaymentStatus.POSTED);
    expect((await Transaction.findById(tx2._id))!.gabs!.status).toBe(EGabsPaymentStatus.ERROR);
  });

  it('marks a fully posted batch POSTED', async () => {
    const { batch, tx1, tx2 } = await seedSentBatch();
    readResultsMock.mockResolvedValue([
      { batchRecordNo: 1, gabsBatchNumber: 'GABS-1' },
      { batchRecordNo: 2, gabsBatchNumber: 'GABS-2' },
    ]);

    await gabsPostingService.pollGabsResults();
    expect((await GabsBatch.findById(batch._id))!.status).toBe(EGabsBatchStatus.POSTED);
    expect((await Transaction.findById(tx1._id))!.gabs!.status).toBe(EGabsPaymentStatus.POSTED);
    expect((await Transaction.findById(tx2._id))!.gabs!.status).toBe(EGabsPaymentStatus.POSTED);
  });

  it('reconciles a SENDING batch once GABS shows its rows', async () => {
    const { batch, tx1, tx2 } = await seedSentBatch(EGabsBatchStatus.SENDING);
    readResultsMock.mockResolvedValue([
      { batchRecordNo: 1, gabsBatchNumber: 'GABS-1' },
      { batchRecordNo: 2, gabsBatchNumber: 'GABS-2' },
    ]);

    await gabsPostingService.pollGabsResults();
    expect((await GabsBatch.findById(batch._id))!.status).toBe(EGabsBatchStatus.POSTED);
    expect((await Transaction.findById(tx1._id))!.gabs!.status).toBe(EGabsPaymentStatus.POSTED);
    expect((await Transaction.findById(tx2._id))!.gabs!.status).toBe(EGabsPaymentStatus.POSTED);
  });

  it('leaves a SENDING batch alone when GABS still has no rows', async () => {
    const { batch, tx1 } = await seedSentBatch(EGabsBatchStatus.SENDING);
    readResultsMock.mockResolvedValue([]);

    await gabsPostingService.pollGabsResults();
    expect((await GabsBatch.findById(batch._id))!.status).toBe(EGabsBatchStatus.SENDING);
    expect((await Transaction.findById(tx1._id))!.gabs!.status).toBe(EGabsPaymentStatus.BATCHED);
  });

  it('emails admins once when a batch has no result after 24 hours', async () => {
    const admin = await seedAdmin();
    const { batch } = await seedSentBatch();
    await GabsBatch.collection.updateOne(
      { _id: batch._id },
      { $set: { createdDate: new Date(Date.now() - 25 * 60 * 60 * 1000) } },
    );
    readResultsMock.mockResolvedValue([]);

    await gabsPostingService.pollGabsResults();
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock.mock.calls[0][1].data.email).toBe(admin.email);
    expect(postMock.mock.calls[0][1].data.subject).toContain(batch.orgBatchNo);

    const fresh = (await GabsBatch.findById(batch._id))!;
    expect(fresh.resultAlertSentAt).toBeInstanceOf(Date);

    await gabsPostingService.pollGabsResults();
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('does not alert before 24 hours have passed', async () => {
    await seedAdmin();
    await seedSentBatch();
    readResultsMock.mockResolvedValue([]);

    await gabsPostingService.pollGabsResults();
    expect(postMock).not.toHaveBeenCalled();
  });
});

describe('resendFailedPayments', () => {
  async function seedFailedBatch(auctionId?: any) {
    const previousId = new Types.ObjectId();
    const failedTx = await seedReadyPayment({
      auctionId,
      gabs: gabsCopy({ status: EGabsPaymentStatus.ERROR, batchId: previousId }),
    });
    const previous = await GabsBatch.create({
      _id: previousId,
      auctionId: auctionId ?? failedTx.auctionId,
      postedBy: new Types.ObjectId(),
      orgBatchNo: `MOA/OLD/1`,
      batchDate: new Date('2026-12-20T00:00:00.000Z'),
      status: EGabsBatchStatus.PARTLY_FAILED,
      lines: [
        {
          batchRecordNo: 1,
          segment1: '1000',
          segment2: '00001',
          amount: 1000,
          transactionIds: [failedTx._id],
          errorCode: 'E01',
        },
      ],
    });
    return { previous, failedTx };
  }

  it('resends ERROR payments as a new batch with the next run number', async () => {
    const admin = await seedAdmin();
    const auction = await seedAuction();
    const { previous, failedTx } = await seedFailedBatch(auction._id);

    const batch = await gabsPostingService.resendFailedPayments(admin, previous._id.toString());
    expect(batch._id.toString()).not.toBe(previous._id.toString());
    expect(batch.orgBatchNo).toBe(`MOA/${auction.auctionNumber}/2`);
    expect(batch.status).toBe(EGabsBatchStatus.SENT);

    const fresh = await Transaction.findById(failedTx._id);
    expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.BATCHED);
    expect(fresh!.gabs!.batchId!.toString()).toBe(batch._id.toString());
  });

  it('refuses a batch with no failed payments', async () => {
    const admin = await seedAdmin();
    const auction = await seedAuction();
    const batch = await GabsBatch.create({
      auctionId: auction._id,
      postedBy: admin._id,
      orgBatchNo: 'MOA/NONE/1',
      batchDate: new Date(),
      status: EGabsBatchStatus.POSTED,
      lines: [],
    });
    await expect(
      gabsPostingService.resendFailedPayments(admin, batch._id.toString()),
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('restores ERROR state and the old batchId when Oracle fails', async () => {
    const admin = await seedAdmin();
    const auction = await seedAuction();
    const { previous, failedTx } = await seedFailedBatch(auction._id);
    insertMock.mockRejectedValueOnce(new Error('ORA-1'));

    await expect(
      gabsPostingService.resendFailedPayments(admin, previous._id.toString()),
    ).rejects.toThrow('ORA-1');

    const fresh = await Transaction.findById(failedTx._id);
    expect(fresh!.gabs!.status).toBe(EGabsPaymentStatus.ERROR);
    expect(fresh!.gabs!.batchId!.toString()).toBe(previous._id.toString());
    expect(await GabsBatch.countDocuments({ auctionId: auction._id })).toBe(1);
  });
});

describe('sendPostingReminders', () => {
  it('emails the auction creator once for READY money that has waited long enough', async () => {
    const creator = await seedAdmin();
    const auction = await seedAuction({ creatorId: creator._id });
    const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await seedReadyPayment({
      auctionId: auction._id,
      amount: 400,
      gabs: gabsCopy({ status: EGabsPaymentStatus.READY, readyAt: old }),
    });

    const first = await gabsPostingService.sendPostingReminders();
    expect(first.reminded).toBe(1);
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock.mock.calls[0][1].data.email).toBe(creator.email);
    expect((await Auction.findById(auction._id))!.gabsReminderSentAt).toBeInstanceOf(Date);

    const second = await gabsPostingService.sendPostingReminders();
    expect(second.reminded).toBe(0);
    expect(postMock).toHaveBeenCalledTimes(1);
  });

  it('does not remind for READY money that only just became ready', async () => {
    const creator = await seedAdmin();
    const auction = await seedAuction({ creatorId: creator._id });
    await seedReadyPayment({
      auctionId: auction._id,
      gabs: gabsCopy({ status: EGabsPaymentStatus.READY, readyAt: new Date() }),
    });

    const result = await gabsPostingService.sendPostingReminders();
    expect(result.reminded).toBe(0);
    expect(postMock).not.toHaveBeenCalled();
  });

  it('skips auctions that are no longer ENDED', async () => {
    const creator = await seedAdmin();
    const auction = await seedAuction({ creatorId: creator._id });
    const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await seedReadyPayment({
      auctionId: auction._id,
      gabs: gabsCopy({ status: EGabsPaymentStatus.READY, readyAt: old }),
    });
    await Auction.updateOne({ _id: auction._id }, { $set: { status: EAuctionStatus.CANCELLED } });

    const result = await gabsPostingService.sendPostingReminders();
    expect(result.reminded).toBe(0);
    expect(postMock).not.toHaveBeenCalled();
  });
});
