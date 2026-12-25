/**
 * gabs-validation-service tests.
 *
 * Covers the GABS account seller-consistency rules from the GABS spec:
 *   - assertPickableAccount (exists, active, verified)
 *   - validateItemGabsAccount rules 1–3, government requirement, payment lock
 *   - validateAuctionRegistrationFeeGabsAccount rule 4, requirement, fee lock
 *   - lock helpers isItemGabsAccountLocked / isAuctionRegistrationFeeGabsAccountLocked
 */

// Avoid real HTTP calls from the User welcome-email post-save hook.
jest.mock('axios', () => {
  const mockMethods = {
    get: jest.fn().mockResolvedValue({ data: {} }),
    post: jest.fn().mockResolvedValue({ data: {} }),
    put: jest.fn().mockResolvedValue({ data: {} }),
    delete: jest.fn().mockResolvedValue({ data: {} }),
  };
  return { __esModule: true, ...mockMethods, default: mockMethods };
});

// Avoid loading the full server entrypoint (jose ESM) via the Transaction model.
jest.mock('../../../src/index', () => ({
  firebase: {
    messaging: () => ({ send: jest.fn().mockResolvedValue(undefined) }),
  },
}));

import { Types } from 'mongoose';
import gabsValidationService from '../../../src/services/gabs-validation-service';
import { GabsAccount, IGabsAccount } from '../../../src/models/gabs-account-model';
import { Form } from '../../../src/models/form-model';
import { Transaction } from '../../../src/models/transaction-model';
import { User } from '../../../src/models/user-model';
import { Item } from '../../../src/models/item-model';
import { Auction } from '../../../src/models/auction-model';
import {
  EGabsVerificationStatus,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
} from '../../../src/globals';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../src/shared/errors';
import { connectTestDb, disconnectTestDb, clearTestDb } from '../../helpers/db';
import {
  buildAdmin,
  buildSeller,
} from '../../helpers/factories/user.factory';

const {
  assertPickableAccount,
  validateItemGabsAccount,
  validateAuctionRegistrationFeeGabsAccount,
  isItemGabsAccountLocked,
  isAuctionRegistrationFeeGabsAccountLocked,
  findLotsBreakingSellerConsistency,
} = gabsValidationService;

// ─── Fixtures / helpers ──────────────────────────────────────────────────────

const VERIFIED_ACCOUNT = {
  ministry: 'Ministry of Agriculture',
  department: '1000',
  parentAccount: '100000',
  accountNumber: '00001',
  accountName: 'Vet Services Fees',
};

let accountNumberSeq = 0;

async function seedSeller(sectorType = ESectorType.GOVERNMENT) {
  return User.create({ ...buildSeller({ sectorType }), __t: 'Seller' } as any);
}

async function seedAdmin() {
  return User.create({ ...buildAdmin(), __t: 'Admin' } as any);
}

async function seedAccount(
  sellerId: Types.ObjectId,
  overrides: Record<string, unknown> = {},
): Promise<IGabsAccount> {
  return GabsAccount.create({
    sellerId,
    ...VERIFIED_ACCOUNT,
    accountNumber: String(++accountNumberSeq).padStart(5, '0'),
    verificationStatus: EGabsVerificationStatus.VERIFIED,
    active: true,
    ...overrides,
  });
}

async function seedForm(sellerId: Types.ObjectId, gabsAccountId?: Types.ObjectId) {
  return Form.create({
    creatorId: new Types.ObjectId(),
    sellerId,
    categoryId: new Types.ObjectId(),
    gabsAccountId,
    identificationNumber: `FORM-${++accountNumberSeq}-${Date.now()}`,
    formAttributes: { title: 'Test Form', sections: [] },
    description: 'Test form',
  });
}

async function seedTransaction(overrides: Record<string, unknown> = {}) {
  const { gabs, ...rest } = overrides;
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
    ...rest,
    ...(gabs
      ? {
          gabs: {
            segment1: '1000',
            segment2: '00001',
            accountName: 'Vet Services Fees',
            status: 'READY',
            ...(gabs as Record<string, unknown>),
          },
        }
      : {}),
  });
}

// ─── Suite setup ─────────────────────────────────────────────────────────────

beforeAll(connectTestDb);
afterAll(disconnectTestDb);
afterEach(clearTestDb);

// ─── assertPickableAccount ───────────────────────────────────────────────────

describe('assertPickableAccount', () => {
  it('throws BadRequestError when the account does not exist', async () => {
    await expect(assertPickableAccount(new Types.ObjectId())).rejects.toThrow(
      new BadRequestError('The GABS account was not found'),
    );
  });

  it('throws BadRequestError when the account is inactive', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, { active: false });
    await expect(assertPickableAccount(account._id)).rejects.toThrow(
      new BadRequestError('This GABS account is inactive and cannot be selected'),
    );
  });

  it('throws BadRequestError when the account is unverified', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, {
      verificationStatus: EGabsVerificationStatus.UNVERIFIED,
    });
    await expect(assertPickableAccount(account._id)).rejects.toThrow(
      new BadRequestError('This GABS account is not verified with GABS and cannot be selected'),
    );
  });

  it('throws BadRequestError when the account is invalid', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, {
      verificationStatus: EGabsVerificationStatus.INVALID,
    });
    await expect(assertPickableAccount(account._id)).rejects.toThrow(
      new BadRequestError('This GABS account is not verified with GABS and cannot be selected'),
    );
  });

  it('returns an active, verified account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const result = await assertPickableAccount(account._id);
    expect(result._id.toString()).toBe(account._id.toString());
  });
});

// ─── validateItemGabsAccount ─────────────────────────────────────────────────

describe('validateItemGabsAccount', () => {
  async function setup() {
    const seller = await seedSeller();
    const auction = { creatorId: seller._id };
    return { seller, auction };
  }

  it('throws NotFoundError when the seller does not exist', async () => {
    await expect(
      validateItemGabsAccount({
        sellerId: new Types.ObjectId(),
        auction: { creatorId: new Types.ObjectId() },
      }),
    ).rejects.toThrow(new NotFoundError('Seller not found'));
  });

  it('rule 3: rejects a seller creating a lot in another seller’s auction', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        auction: { creatorId: otherSeller._id },
      }),
    ).rejects.toThrow(
      new ForbiddenError('This seller can only add lots to their own auctions'),
    );
  });

  it('rule 3: allows a seller creating a lot in their own auction', async () => {
    const { seller, auction } = await setup();
    const account = await seedAccount(seller._id);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: account._id,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(account._id.toString());
  });

  it('rule 3: allows an admin auction creator with any seller', async () => {
    const seller = await seedSeller();
    const admin = await seedAdmin();
    const account = await seedAccount(seller._id);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: account._id,
      auction: { creatorId: admin._id },
    });
    expect(result.gabsAccountId.toString()).toBe(account._id.toString());
  });

  it('throws NotFoundError when the form does not exist', async () => {
    const { seller, auction } = await setup();
    const account = await seedAccount(seller._id);
    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        formId: new Types.ObjectId(),
        gabsAccountId: account._id,
        auction,
      }),
    ).rejects.toThrow(new NotFoundError('Form not found'));
  });

  it('rule 2: rejects a form that belongs to another seller', async () => {
    const { seller, auction } = await setup();
    const otherSeller = await seedSeller();
    const form = await seedForm(otherSeller._id);
    const account = await seedAccount(seller._id);
    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        formId: form._id,
        gabsAccountId: account._id,
        auction,
      }),
    ).rejects.toThrow(new ForbiddenError('The form does not belong to this seller'));
  });

  it('requires a GABS account for a government lot', async () => {
    const { seller, auction } = await setup();
    await expect(
      validateItemGabsAccount({ sellerId: seller._id, auction }),
    ).rejects.toThrow(new BadRequestError('A GABS account is required for this lot'));
  });

  it('allows a private lot with no account', async () => {
    const seller = await seedSeller(ESectorType.PRIVATE);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      auction: { creatorId: seller._id },
    });
    expect(result).toEqual({ gabsAccountId: undefined });
  });

  it('prefills the account from the form when none is requested', async () => {
    const { seller, auction } = await setup();
    const account = await seedAccount(seller._id);
    const form = await seedForm(seller._id, account._id);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      formId: form._id,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(account._id.toString());
    expect(result.account?.accountName).toBe(account.accountName);
  });

  it('prefers an explicit account over the existing and form accounts', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const explicit = await seedAccount(seller._id);
    const formAccount = await seedAccount(seller._id);
    const form = await seedForm(seller._id, formAccount._id);

    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      formId: form._id,
      gabsAccountId: explicit._id,
      existingGabsAccountId: existing._id,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(explicit._id.toString());
  });

  it('keeps the existing account on update when none is requested', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      existingGabsAccountId: existing._id,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(existing._id.toString());
  });

  it('rule 1: rejects an account owned by another seller', async () => {
    const { seller, auction } = await setup();
    const otherSeller = await seedSeller();
    const otherAccount = await seedAccount(otherSeller._id);
    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        gabsAccountId: otherAccount._id,
        auction,
      }),
    ).rejects.toThrow(new ForbiddenError('The GABS account does not belong to this seller'));
  });

  it('rejects an unverified account', async () => {
    const { seller, auction } = await setup();
    const account = await seedAccount(seller._id, {
      verificationStatus: EGabsVerificationStatus.UNVERIFIED,
    });
    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        gabsAccountId: account._id,
        auction,
      }),
    ).rejects.toThrow(
      new BadRequestError('This GABS account is not verified with GABS and cannot be selected'),
    );
  });

  it('locks the account once a completed payment has used it', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const replacement = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      status: EPaymentStatus.COMPLETED,
      transactionType: ETransactionType.PURCHASE,
      gabs: {
        accountId: existing._id,
        segment1: '1000',
        segment2: existing.accountNumber,
        accountName: existing.accountName,
        status: 'READY',
      },
    });

    await expect(
      validateItemGabsAccount({
        sellerId: seller._id,
        gabsAccountId: replacement._id,
        existingGabsAccountId: existing._id,
        itemId,
        auction,
      }),
    ).rejects.toThrow(
      new ForbiddenError(
        'The GABS account cannot be changed after a completed payment has used it',
      ),
    );
  });

  it('allows a locked change when allowLockedChange is set', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const replacement = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      gabs: {
        accountId: existing._id,
        segment1: '1000',
        segment2: existing.accountNumber,
        accountName: existing.accountName,
        status: 'READY',
      },
    });

    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: replacement._id,
      existingGabsAccountId: existing._id,
      itemId,
      auction,
      allowLockedChange: true,
    });
    expect(result.gabsAccountId.toString()).toBe(replacement._id.toString());
  });

  it('allows keeping the same account even when it is locked', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      gabs: {
        accountId: existing._id,
        segment1: '1000',
        segment2: existing.accountNumber,
        accountName: existing.accountName,
        status: 'READY',
      },
    });

    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: existing._id,
      existingGabsAccountId: existing._id,
      itemId,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(existing._id.toString());
  });

  it('allows changing the account when no completed payment uses it', async () => {
    const { seller, auction } = await setup();
    const existing = await seedAccount(seller._id);
    const replacement = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    // A PENDING payment does not lock the account.
    await seedTransaction({
      itemId,
      status: EPaymentStatus.PENDING,
      gabs: {
        accountId: existing._id,
        segment1: '1000',
        segment2: existing.accountNumber,
        accountName: existing.accountName,
        status: 'READY',
      },
    });

    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: replacement._id,
      existingGabsAccountId: existing._id,
      itemId,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(replacement._id.toString());
  });

  it('does not check the lock when creating a lot', async () => {
    const { seller, auction } = await setup();
    const account = await seedAccount(seller._id);
    const result = await validateItemGabsAccount({
      sellerId: seller._id,
      gabsAccountId: account._id,
      auction,
    });
    expect(result.gabsAccountId.toString()).toBe(account._id.toString());
  });
});

// ─── isItemGabsAccountLocked ─────────────────────────────────────────────────

describe('isItemGabsAccountLocked', () => {
  it('returns false when there is no current account', async () => {
    expect(await isItemGabsAccountLocked(new Types.ObjectId(), undefined)).toBe(false);
  });

  it('returns true for a completed PURCHASE using the account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      transactionType: ETransactionType.PURCHASE,
      gabs: { accountId: account._id },
    });
    expect(await isItemGabsAccountLocked(itemId, account._id)).toBe(true);
  });

  it('returns true for a completed RESERVATION using the account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: account._id },
    });
    expect(await isItemGabsAccountLocked(itemId, account._id)).toBe(true);
  });

  it('returns false when the completed payment used a different account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const other = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      transactionType: ETransactionType.PURCHASE,
      gabs: { accountId: other._id },
    });
    expect(await isItemGabsAccountLocked(itemId, account._id)).toBe(false);
  });

  it('returns false for a non-completed payment', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const itemId = new Types.ObjectId();
    await seedTransaction({
      itemId,
      status: EPaymentStatus.CANCELLED,
      transactionType: ETransactionType.PURCHASE,
      gabs: { accountId: account._id },
    });
    expect(await isItemGabsAccountLocked(itemId, account._id)).toBe(false);
  });

  it('returns false when no payment exists for the lot', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    expect(await isItemGabsAccountLocked(new Types.ObjectId(), account._id)).toBe(false);
  });
});

// ─── validateAuctionRegistrationFeeGabsAccount ───────────────────────────────

describe('validateAuctionRegistrationFeeGabsAccount', () => {
  it('throws NotFoundError when the creator does not exist', async () => {
    await expect(
      validateAuctionRegistrationFeeGabsAccount({
        creatorId: new Types.ObjectId(),
        registrationFeeGabsAccountId: new Types.ObjectId(),
      }),
    ).rejects.toThrow(new NotFoundError('Auction creator not found'));
  });

  it('does not require the creator when no account is supplied or needed', async () => {
    await expect(
      validateAuctionRegistrationFeeGabsAccount({ creatorId: new Types.ObjectId() }),
    ).resolves.toEqual({ registrationFeeGabsAccountId: undefined });
  });

  it('requires an account for a government fee auction', async () => {
    const seller = await seedSeller();
    await expect(
      validateAuctionRegistrationFeeGabsAccount({
        creatorId: seller._id,
        sectorType: ESectorType.GOVERNMENT,
        hasRegistrationFee: true,
      }),
    ).rejects.toThrow(new BadRequestError('A GABS account is required for the registration fee'));
  });

  it('allows no account when the auction has no registration fee', async () => {
    const seller = await seedSeller();
    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: seller._id,
      sectorType: ESectorType.GOVERNMENT,
      hasRegistrationFee: false,
    });
    expect(result).toEqual({ registrationFeeGabsAccountId: undefined });
  });

  it('allows no account for a private fee auction', async () => {
    const seller = await seedSeller(ESectorType.PRIVATE);
    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: seller._id,
      sectorType: ESectorType.PRIVATE,
      hasRegistrationFee: true,
    });
    expect(result).toEqual({ registrationFeeGabsAccountId: undefined });
  });

  it('rule 4: allows a seller to use their own account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: seller._id,
      sectorType: ESectorType.GOVERNMENT,
      hasRegistrationFee: true,
      registrationFeeGabsAccountId: account._id,
    });
    expect(result.registrationFeeGabsAccountId.toString()).toBe(account._id.toString());
  });

  it('rule 4: rejects another seller’s account', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    const otherAccount = await seedAccount(otherSeller._id);
    await expect(
      validateAuctionRegistrationFeeGabsAccount({
        creatorId: seller._id,
        registrationFeeGabsAccountId: otherAccount._id,
      }),
    ).rejects.toThrow(
      new ForbiddenError('The registration fee GABS account does not belong to this seller'),
    );
  });

  it('rule 4: allows an admin creator to pick any seller’s account', async () => {
    const admin = await seedAdmin();
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: admin._id,
      registrationFeeGabsAccountId: account._id,
    });
    expect(result.registrationFeeGabsAccountId.toString()).toBe(account._id.toString());
  });

  it('rejects an unverified fee account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id, {
      verificationStatus: EGabsVerificationStatus.UNVERIFIED,
    });
    await expect(
      validateAuctionRegistrationFeeGabsAccount({
        creatorId: seller._id,
        registrationFeeGabsAccountId: account._id,
      }),
    ).rejects.toThrow(
      new BadRequestError('This GABS account is not verified with GABS and cannot be selected'),
    );
  });

  it('locks the fee account once a registration fee has been paid', async () => {
    const seller = await seedSeller();
    const existing = await seedAccount(seller._id);
    const replacement = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: existing._id },
    });

    await expect(
      validateAuctionRegistrationFeeGabsAccount({
        creatorId: seller._id,
        registrationFeeGabsAccountId: replacement._id,
        existingRegistrationFeeGabsAccountId: existing._id,
        auctionId,
      }),
    ).rejects.toThrow(
      new ForbiddenError(
        'The registration fee GABS account cannot be changed after a registration fee has been paid',
      ),
    );
  });

  it('allows a locked fee-account change when allowLockedChange is set', async () => {
    const seller = await seedSeller();
    const existing = await seedAccount(seller._id);
    const replacement = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: existing._id },
    });

    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: seller._id,
      registrationFeeGabsAccountId: replacement._id,
      existingRegistrationFeeGabsAccountId: existing._id,
      auctionId,
      allowLockedChange: true,
    });
    expect(result.registrationFeeGabsAccountId.toString()).toBe(replacement._id.toString());
  });

  it('allows keeping the same fee account even when locked', async () => {
    const seller = await seedSeller();
    const existing = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: existing._id },
    });

    const result = await validateAuctionRegistrationFeeGabsAccount({
      creatorId: seller._id,
      registrationFeeGabsAccountId: existing._id,
      existingRegistrationFeeGabsAccountId: existing._id,
      auctionId,
    });
    expect(result.registrationFeeGabsAccountId.toString()).toBe(existing._id.toString());
  });
});

// ─── isAuctionRegistrationFeeGabsAccountLocked ───────────────────────────────

describe('isAuctionRegistrationFeeGabsAccountLocked', () => {
  it('returns false when there is no current account', async () => {
    expect(
      await isAuctionRegistrationFeeGabsAccountLocked(new Types.ObjectId(), undefined),
    ).toBe(false);
  });

  it('returns true for a completed RESERVATION using the account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: account._id },
    });
    expect(await isAuctionRegistrationFeeGabsAccountLocked(auctionId, account._id)).toBe(true);
  });

  it('returns false for a PURCHASE on the auction', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.PURCHASE,
      gabs: { accountId: account._id },
    });
    expect(await isAuctionRegistrationFeeGabsAccountLocked(auctionId, account._id)).toBe(false);
  });

  it('returns false when the completed reservation used a different account', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const other = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: other._id },
    });
    expect(await isAuctionRegistrationFeeGabsAccountLocked(auctionId, account._id)).toBe(false);
  });

  it('returns false when no completed fee payment exists', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const auctionId = new Types.ObjectId();
    await seedTransaction({
      auctionId,
      status: EPaymentStatus.PENDING,
      transactionType: ETransactionType.RESERVATION,
      gabs: { accountId: account._id },
    });
    expect(await isAuctionRegistrationFeeGabsAccountLocked(auctionId, account._id)).toBe(false);
  });
});

// ─── findLotsBreakingSellerConsistency ───────────────────────────────────────

describe('findLotsBreakingSellerConsistency', () => {
  async function seedAuctionRaw(creatorId: Types.ObjectId) {
    const doc = { _id: new Types.ObjectId(), creatorId, title: { en: 'Auction', tn: 'Auction' } };
    await Auction.collection.insertOne(doc as any);
    return doc;
  }

  async function seedItemRaw(overrides: Record<string, unknown> = {}) {
    const doc = {
      _id: new Types.ObjectId(),
      sellerId: new Types.ObjectId(),
      title: { en: 'Lot', tn: 'Lot' },
      ...overrides,
    };
    await Item.collection.insertOne(doc as any);
    return doc;
  }

  it('returns an empty report when there are no lots', async () => {
    await expect(findLotsBreakingSellerConsistency()).resolves.toEqual([]);
  });

  it('excludes lots that satisfy rules 1–3', async () => {
    const seller = await seedSeller();
    const account = await seedAccount(seller._id);
    const form = await seedForm(seller._id, account._id);
    const auction = await seedAuctionRaw(seller._id);
    await seedItemRaw({
      auctionId: auction._id,
      sellerId: seller._id,
      formId: form._id,
      gabsAccountId: account._id,
    });

    await expect(findLotsBreakingSellerConsistency()).resolves.toEqual([]);
  });

  it('reports rule 1 when the lot account belongs to another seller', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    const otherAccount = await seedAccount(otherSeller._id);
    const item = await seedItemRaw({
      sellerId: seller._id,
      gabsAccountId: otherAccount._id,
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].itemId).toBe(item._id.toString());
    expect(report[0].issues).toEqual([
      { rule: 1, message: 'The GABS account does not belong to the lot seller' },
    ]);
  });

  it('reports rule 1 when the lot references a missing account', async () => {
    const seller = await seedSeller();
    await seedItemRaw({
      sellerId: seller._id,
      gabsAccountId: new Types.ObjectId(),
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].issues).toEqual([
      { rule: 1, message: 'The lot references a GABS account that does not exist' },
    ]);
  });

  it('reports rule 2 when the form belongs to another seller', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    const form = await seedForm(otherSeller._id);
    await seedItemRaw({
      sellerId: seller._id,
      formId: form._id,
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].issues).toEqual([
      { rule: 2, message: 'The form does not belong to the lot seller' },
    ]);
  });

  it('reports rule 2 when the lot references a missing form', async () => {
    const seller = await seedSeller();
    await seedItemRaw({
      sellerId: seller._id,
      formId: new Types.ObjectId(),
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].issues).toEqual([
      { rule: 2, message: 'The lot references a form that does not exist' },
    ]);
  });

  it('reports rule 3 when a seller-created auction has a lot for another seller', async () => {
    const seller = await seedSeller();
    const auctionCreator = await seedSeller();
    const auction = await seedAuctionRaw(auctionCreator._id);
    await seedItemRaw({
      auctionId: auction._id,
      sellerId: seller._id,
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].issues).toEqual([
      { rule: 3, message: 'The lot seller does not match the auction creator' },
    ]);
  });

  it('does not apply rule 3 to an admin-created auction', async () => {
    const seller = await seedSeller();
    const admin = await seedAdmin();
    const auction = await seedAuctionRaw(admin._id);
    await seedItemRaw({
      auctionId: auction._id,
      sellerId: seller._id,
    });

    await expect(findLotsBreakingSellerConsistency()).resolves.toEqual([]);
  });

  it('reports multiple issues on one lot together', async () => {
    const seller = await seedSeller();
    const otherSeller = await seedSeller();
    const otherAccount = await seedAccount(otherSeller._id);
    const form = await seedForm(otherSeller._id);
    const auction = await seedAuctionRaw(otherSeller._id);
    const item = await seedItemRaw({
      auctionId: auction._id,
      sellerId: seller._id,
      formId: form._id,
      gabsAccountId: otherAccount._id,
    });

    const report = await findLotsBreakingSellerConsistency();

    expect(report).toHaveLength(1);
    expect(report[0].itemId).toBe(item._id.toString());
    expect(report[0].issues.map((i) => i.rule).sort()).toEqual([1, 2, 3]);
  });
});
