/**
 * GABS data model tests.
 *
 * Covers the schema additions from the GABS revenue posting spec:
 *   - GabsAccount.active / verificationStatus / verifiedAt
 *   - Item.gabsAccountId
 *   - Auction.registrationFeeGabsAccountId / paymentWindowDays / unique auctionNumber
 *   - Transaction.gabs payment copy
 *   - GabsBatch model (unique orgBatchNo)
 */

// ─── Module mocks (hoisted by Jest before imports) ───────────────────────────

jest.mock('axios', () => {
  const m = {
    get: jest.fn().mockResolvedValue({ data: {} }),
    post: jest.fn().mockResolvedValue({ data: {} }),
    put: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  };
  return { __esModule: true, ...m, default: m };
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

// transaction-model.ts imports `{ firebase } from '../index'` at module level.
jest.mock('../../../src/index', () => ({
  firebase: {
    messaging: () => ({ send: jest.fn().mockResolvedValue(undefined) }),
  },
}));

// ─── Imports ─────────────────────────────────────────────────────────────────

import { Types } from 'mongoose';
import { GabsAccount } from '../../../src/models/gabs-account-model';
import { GabsBatch } from '../../../src/models/gabs-batch-model';
import { Auction, IAuction } from '../../../src/models/auction-model';
import { Item } from '../../../src/models/item-model';
import { Transaction } from '../../../src/models/transaction-model';
import {
  EGabsBatchStatus,
  EGabsPaymentStatus,
  EGabsVerificationStatus,
  ETransactionType,
} from '../../../src/globals';
import { ConflictError } from '../../../src/shared/errors';
import { connectTestDb, disconnectTestDb, clearTestDb } from '../../helpers/db';
import { buildAuction } from '../../helpers/factories/auction.factory';
import { buildItem } from '../../helpers/factories/item.factory';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function validGabsAccount(overrides: Record<string, unknown> = {}) {
  return {
    sellerId: new Types.ObjectId(),
    ministry: 'Ministry of Agriculture',
    department: 'Department of Veterinary Services',
    parentAccount: '100000',
    accountNumber: '100000-01',
    accountName: 'Vet Services Fees',
    ...overrides,
  };
}

function validGabsBatch(overrides: Record<string, unknown> = {}) {
  return {
    auctionId: new Types.ObjectId(),
    postedBy: new Types.ObjectId(),
    orgBatchNo: 'MOA/20261220/001',
    batchDate: new Date('2026-12-20T00:00:00Z'),
    lines: [
      {
        batchRecordNo: 1,
        segment1: '1000',
        segment2: '00001',
        amount: 250.5,
        transactionIds: [new Types.ObjectId()],
      },
    ],
    ...overrides,
  };
}

function validTransaction(overrides: Record<string, unknown> = {}) {
  return {
    auctionId: new Types.ObjectId(),
    itemId: new Types.ObjectId(),
    buyerId: new Types.ObjectId(),
    sellerId: new Types.ObjectId(),
    currency: 'BWP',
    amount: 1000,
    transactionType: ETransactionType.PURCHASE,
    ...overrides,
  };
}

function validGabsCopy(overrides: Record<string, unknown> = {}) {
  return {
    accountId: new Types.ObjectId(),
    segment1: '1000',
    segment2: '00001',
    accountName: 'Vet Services Fees',
    ...overrides,
  };
}

async function seedAuction(overrides: Partial<IAuction> = {}): Promise<IAuction> {
  const data = {
    ...buildAuction(),
    thumbnailUrl: 'https://example.com/thumb.jpg',
    auctionCoordinates: { type: 'Point', coordinates: [25.91, -24.65] },
    publishedBy: new Types.ObjectId(),
    ...overrides,
  };
  return Auction.create(data);
}

// ─── Suite setup ─────────────────────────────────────────────────────────────

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(async () => {
  await clearTestDb();
  jest.clearAllMocks();
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('GabsAccount model', () => {
  it('defaults active=true and verificationStatus=UNVERIFIED', async () => {
    const created = await GabsAccount.create(validGabsAccount());
    const saved = (await GabsAccount.findById(created._id))!;
    expect(saved.active).toBe(true);
    expect(saved.verificationStatus).toBe(EGabsVerificationStatus.UNVERIFIED);
    expect(saved.verifiedAt).toBeUndefined();
  });

  it('persists a verified state with verifiedAt', async () => {
    const verifiedAt = new Date('2026-12-01T10:00:00Z');
    const created = await GabsAccount.create(validGabsAccount({
      active: false,
      verificationStatus: EGabsVerificationStatus.VERIFIED,
      verifiedAt,
    }));
    const saved = (await GabsAccount.findById(created._id))!;
    expect(saved.active).toBe(false);
    expect(saved.verificationStatus).toBe(EGabsVerificationStatus.VERIFIED);
    expect(saved.verifiedAt?.toISOString()).toBe(verifiedAt.toISOString());
  });

  it.each(Object.values(EGabsVerificationStatus))(
    'accepts verificationStatus %s',
    async (status) => {
      const doc = await GabsAccount.create(validGabsAccount({ verificationStatus: status }));
      expect(doc.verificationStatus).toBe(status);
    },
  );

  it('rejects an unknown verificationStatus', async () => {
    await expect(
      GabsAccount.create(validGabsAccount({ verificationStatus: 'MAYBE' }))
    ).rejects.toThrow();
  });
});

describe('Item.gabsAccountId', () => {
  it('persists the gabsAccountId reference', async () => {
    const auction = await seedAuction();
    const gabsAccountId = new Types.ObjectId();
    const created = await Item.create(buildItem({
      auctionId: auction._id,
      gabsAccountId: gabsAccountId as any,
      metadata: { isLivestock: false },
    }));
    const saved = (await Item.findById(created._id))!;
    expect(saved.gabsAccountId?.toString()).toBe(gabsAccountId.toString());
  });

  it('leaves gabsAccountId undefined when not supplied', async () => {
    const auction = await seedAuction();
    const created = await Item.create(buildItem({
      auctionId: auction._id,
      metadata: { isLivestock: false },
    }));
    const saved = (await Item.findById(created._id))!;
    expect(saved.gabsAccountId).toBeUndefined();
  });
});

describe('Auction GABS fields', () => {
  it('defaults paymentWindowDays to 5', async () => {
    // buildAuction does not set paymentWindowDays, so the schema default must apply.
    const data = {
      ...buildAuction(),
      thumbnailUrl: 'https://example.com/thumb.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.91, -24.65] },
      publishedBy: new Types.ObjectId(),
    } as any;
    delete data.paymentWindowDays;
    const created = await Auction.create(data);
    const saved = (await Auction.findById(created._id))!;
    expect(saved.paymentWindowDays).toBe(5);
  });

  it('treats legacy documents with no paymentWindowDays as 5', async () => {
    const auction = await seedAuction();
    await Auction.collection.updateOne({ _id: auction._id }, { $unset: { paymentWindowDays: 1 } });
    const saved = (await Auction.findById(auction._id))!;
    expect(saved.paymentWindowDays).toBe(5);
  });

  it('rejects paymentWindowDays below 1', async () => {
    const doc = new Auction({
      ...buildAuction(),
      paymentWindowDays: 0,
      thumbnailUrl: 'https://example.com/thumb.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.91, -24.65] },
      publishedBy: new Types.ObjectId(),
    } as any);
    await expect(doc.validate()).rejects.toThrow(/paymentWindowDays/);
  });

  it('persists registrationFeeGabsAccountId', async () => {
    const gabsAccountId = new Types.ObjectId();
    const auction = await seedAuction({ registrationFeeGabsAccountId: gabsAccountId as any });
    const saved = (await Auction.findById(auction._id))!;
    expect(saved.registrationFeeGabsAccountId?.toString()).toBe(gabsAccountId.toString());
  });

  it('rejects a second auction with the same auctionNumber', async () => {
    const first = await seedAuction();
    const duplicate = new Auction({
      ...buildAuction({ auctionNumber: first.auctionNumber }),
      title: { en: 'Duplicate Number Auction', tn: 'Duplicate Number Auction' },
      thumbnailUrl: 'https://example.com/thumb.jpg',
      auctionCoordinates: { type: 'Point', coordinates: [25.91, -24.65] },
      publishedBy: new Types.ObjectId(),
    } as any);
    await expect(duplicate.save()).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('Transaction.gabs copy', () => {
  it('stores the gabs copy with default status NOT_READY', async () => {
    const created = await Transaction.create(validTransaction({ gabs: validGabsCopy() }));
    const saved = (await Transaction.findById(created._id))!;
    expect(saved.gabs).toBeDefined();
    expect(saved.gabs!.status).toBe(EGabsPaymentStatus.NOT_READY);
    expect(saved.gabs!.segment1).toBe('1000');
    expect(saved.gabs!.segment2).toBe('00001');
    expect(saved.gabs!.accountName).toBe('Vet Services Fees');
  });

  it('leaves gabs undefined when not supplied', async () => {
    const created = await Transaction.create(validTransaction());
    const saved = (await Transaction.findById(created._id))!;
    expect(saved.gabs).toBeUndefined();
  });

  it('persists batchId and all payment status values', async () => {
    const batchId = new Types.ObjectId();
    for (const status of Object.values(EGabsPaymentStatus)) {
      const created = await Transaction.create(validTransaction({
        gabs: validGabsCopy({ status, batchId }),
      }));
      const saved = (await Transaction.findById(created._id))!;
      expect(saved.gabs!.status).toBe(status);
      expect(saved.gabs!.batchId?.toString()).toBe(batchId.toString());
    }
  });

  it('rejects an unknown gabs status', async () => {
    await expect(
      Transaction.create(validTransaction({ gabs: validGabsCopy({ status: 'NOPE' }) }))
    ).rejects.toThrow();
  });

  it('rejects segment1 not exactly 4 characters', async () => {
    await expect(
      Transaction.create(validTransaction({ gabs: validGabsCopy({ segment1: '123' }) }))
    ).rejects.toThrow();
    await expect(
      Transaction.create(validTransaction({ gabs: validGabsCopy({ segment1: '12345' }) }))
    ).rejects.toThrow();
  });

  it('rejects segment2 not exactly 5 characters', async () => {
    await expect(
      Transaction.create(validTransaction({ gabs: validGabsCopy({ segment2: '1234' }) }))
    ).rejects.toThrow();
    await expect(
      Transaction.create(validTransaction({ gabs: validGabsCopy({ segment2: '123456' }) }))
    ).rejects.toThrow();
  });
});

describe('GabsBatch model', () => {
  it('defaults status to SENDING and stores lines', async () => {
    const created = await GabsBatch.create(validGabsBatch());
    const saved = (await GabsBatch.findById(created._id))!;
    expect(saved.status).toBe(EGabsBatchStatus.SENDING);
    expect(saved.orgBatchNo).toBe('MOA/20261220/001');
    expect(saved.lines).toHaveLength(1);
    expect(saved.lines[0].batchRecordNo).toBe(1);
    expect(saved.lines[0].amount).toBe(250.5);
    expect(saved.lines[0].transactionIds).toHaveLength(1);
  });

  it.each(Object.values(EGabsBatchStatus))('accepts status %s', async (status) => {
    const doc = await GabsBatch.create(validGabsBatch({ status }));
    const saved = (await GabsBatch.findById(doc._id))!;
    expect(saved.status).toBe(status);
  });

  it('rejects an unknown status', async () => {
    await expect(
      GabsBatch.create(validGabsBatch({ status: 'UNKNOWN' }))
    ).rejects.toThrow();
  });

  it('rejects an orgBatchNo longer than 60 characters', async () => {
    await expect(
      GabsBatch.create(validGabsBatch({ orgBatchNo: 'MOA/' + '9'.repeat(60) }))
    ).rejects.toThrow();
  });

  it('rejects a duplicate orgBatchNo', async () => {
    await GabsBatch.init();
    await GabsBatch.create(validGabsBatch());
    await expect(
      GabsBatch.create(validGabsBatch({ auctionId: new Types.ObjectId() }))
    ).rejects.toThrow();
  });
});
