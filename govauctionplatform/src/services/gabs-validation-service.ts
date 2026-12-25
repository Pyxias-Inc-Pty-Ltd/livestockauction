import { GabsAccount, IGabsAccount } from '../models/gabs-account-model';
import { Form } from '../models/form-model';
import { ISeller, User } from '../models/user-model';
import { Transaction } from '../models/transaction-model';
import { Item } from '../models/item-model';
import { Auction } from '../models/auction-model';
import {
  EGabsVerificationStatus,
  EPaymentStatus,
  ESectorType,
  ETransactionType,
  EUserType,
} from '../globals';
import { BadRequestError, ForbiddenError, NotFoundError } from '../shared/errors';

const ACCOUNT_NOT_FOUND = 'The GABS account was not found';
const ACCOUNT_INACTIVE = 'This GABS account is inactive and cannot be selected';
const ACCOUNT_NOT_VERIFIED = 'This GABS account is not verified with GABS and cannot be selected';

function sameId(a: any, b: any): boolean {
  return Boolean(a && b && a.toString() === b.toString());
}

interface IUserSummary {
  userType: string;
  sectorType?: string;
}

async function getUserSummary(userId: any): Promise<IUserSummary | null> {
  const user = await User.findById(userId, { userType: 1, sectorType: 1 });
  if (!user) {
    return null;
  }
  return {
    userType: user.userType,
    sectorType: (user as ISeller).sectorType,
  };
}

/**
 * Load a GABS account and assert it may be picked for a lot or registration fee:
 * it must exist, be active and be verified against GABS.
 */
export async function assertPickableAccount(accountId: any): Promise<IGabsAccount> {
  const account = await GabsAccount.findById(accountId);
  if (!account) {
    throw new BadRequestError(ACCOUNT_NOT_FOUND);
  }
  if (!account.active) {
    throw new BadRequestError(ACCOUNT_INACTIVE);
  }
  if (account.verificationStatus !== EGabsVerificationStatus.VERIFIED) {
    throw new BadRequestError(ACCOUNT_NOT_VERIFIED);
  }
  return account;
}

export interface IItemGabsValidationInput {
  sellerId: any;
  formId?: any;
  /** Requested account; when undefined the existing account (update) or Form default (create) is kept. */
  gabsAccountId?: any;
  /** The account currently stored on the lot (update only). */
  existingGabsAccountId?: any;
  /** The lot being updated (update only), used for the lock check. */
  itemId?: any;
  auction: { creatorId: any };
  allowLockedChange?: boolean;
}

export interface IItemGabsValidationResult {
  gabsAccountId?: any;
  account?: IGabsAccount;
}

/**
 * Seller consistency rules 1–3 (GABS spec, Validations):
 *  - Form.sellerId = Item.sellerId
 *  - When the auction's creator is a seller: Item.sellerId = Auction.creatorId
 *  - GabsAccount.sellerId = Item.sellerId
 * plus: government lots must have an account, the account must be pickable, and
 * an existing account is locked once a completed payment uses it.
 */
export async function validateItemGabsAccount(
  input: IItemGabsValidationInput,
): Promise<IItemGabsValidationResult> {
  const seller = await getUserSummary(input.sellerId);
  if (!seller) {
    throw new NotFoundError('Seller not found');
  }

  // Rule 3: a seller may only create lots in their own auctions.
  if (seller.userType === EUserType.SELLER) {
    const creator = await getUserSummary(input.auction.creatorId);
    if (creator?.userType === EUserType.SELLER && !sameId(input.sellerId, input.auction.creatorId)) {
      throw new ForbiddenError('This seller can only add lots to their own auctions');
    }
  }

  // Rule 2: form and lot belong to the same seller.
  const form = input.formId ? await Form.findById(input.formId, { sellerId: 1, gabsAccountId: 1 }) : null;
  if (input.formId && !form) {
    throw new NotFoundError('Form not found');
  }
  if (form && !sameId(form.sellerId, input.sellerId)) {
    throw new ForbiddenError('The form does not belong to this seller');
  }

  let accountId: any;
  if (input.gabsAccountId !== undefined) {
    accountId = input.gabsAccountId;
  } else if (input.existingGabsAccountId !== undefined) {
    accountId = input.existingGabsAccountId;
  } else {
    accountId = form?.gabsAccountId;
  }

  const isCreate = input.existingGabsAccountId === undefined;
  if (!accountId) {
    if (seller.sectorType === ESectorType.GOVERNMENT) {
      throw new BadRequestError('A GABS account is required for this lot');
    }
    return { gabsAccountId: undefined };
  }

  const account = await assertPickableAccount(accountId);

  // Rule 1: the picked account belongs to the lot's seller.
  if (!sameId(account.sellerId, input.sellerId)) {
    throw new ForbiddenError('The GABS account does not belong to this seller');
  }

  // Lock: once a completed payment has used the lot's account, only an admin with
  // USER_MANAGE may change it.
  if (
    !isCreate &&
    !input.allowLockedChange &&
    input.existingGabsAccountId !== undefined &&
    input.itemId &&
    !sameId(accountId, input.existingGabsAccountId) &&
    await isItemGabsAccountLocked(input.itemId, input.existingGabsAccountId)
  ) {
    throw new ForbiddenError(
      'The GABS account cannot be changed after a completed payment has used it',
    );
  }

  return { gabsAccountId: account._id, account };
}

/**
 * True when a completed payment on the lot already uses its current GABS account.
 */
export async function isItemGabsAccountLocked(itemId: any, currentAccountId: any): Promise<boolean> {
  if (!currentAccountId) {
    return false;
  }
  const found = await Transaction.exists({
    itemId,
    transactionType: { $in: [ETransactionType.RESERVATION, ETransactionType.PURCHASE] },
    status: EPaymentStatus.COMPLETED,
    'gabs.accountId': currentAccountId,
  });
  return Boolean(found);
}

/**
 * True when a completed registration-fee reservation on the auction already uses
 * its current registration-fee account.
 */
export async function isAuctionRegistrationFeeGabsAccountLocked(
  auctionId: any,
  currentAccountId: any,
): Promise<boolean> {
  if (!currentAccountId) {
    return false;
  }
  const found = await Transaction.exists({
    auctionId,
    transactionType: ETransactionType.RESERVATION,
    status: EPaymentStatus.COMPLETED,
    'gabs.accountId': currentAccountId,
  });
  return Boolean(found);
}

export interface IAuctionGabsValidationInput {
  creatorId: any;
  sectorType?: string;
  hasRegistrationFee?: boolean;
  registrationFeeGabsAccountId?: any;
  existingRegistrationFeeGabsAccountId?: any;
  auctionId?: any;
  allowLockedChange?: boolean;
}

/**
 * Seller consistency rule 4: the registration-fee account must belong to the
 * auction's creator, or the creator must be an admin. Required for government
 * fee auctions, must be pickable, and locked once the first fee is paid.
 */
export async function validateAuctionRegistrationFeeGabsAccount(
  input: IAuctionGabsValidationInput,
): Promise<{ registrationFeeGabsAccountId?: any; account?: IGabsAccount }> {
  const accountId = input.registrationFeeGabsAccountId;
  const isUpdate = input.existingRegistrationFeeGabsAccountId !== undefined;

  if (!accountId) {
    if (input.hasRegistrationFee && input.sectorType === ESectorType.GOVERNMENT) {
      throw new BadRequestError('A GABS account is required for the registration fee');
    }
    return { registrationFeeGabsAccountId: undefined };
  }

  const creator = await getUserSummary(input.creatorId);
  if (!creator) {
    throw new NotFoundError('Auction creator not found');
  }

  const account = await assertPickableAccount(accountId);

  // Rule 4: seller-created auctions must use their own account; admins may pick any.
  if (creator.userType !== EUserType.ADMIN && !sameId(account.sellerId, input.creatorId)) {
    throw new ForbiddenError('The registration fee GABS account does not belong to this seller');
  }

  if (
    isUpdate &&
    input.auctionId &&
    !input.allowLockedChange &&
    !sameId(accountId, input.existingRegistrationFeeGabsAccountId)
  ) {
    if (
      await isAuctionRegistrationFeeGabsAccountLocked(
        input.auctionId,
        input.existingRegistrationFeeGabsAccountId,
      )
    ) {
      throw new ForbiddenError(
        'The registration fee GABS account cannot be changed after a registration fee has been paid',
      );
    }
  }

  return { registrationFeeGabsAccountId: account._id, account };
}

export interface IGabsConsistencyIssue {
  rule: 1 | 2 | 3;
  message: string;
}

export interface IGabsConsistencyReportRow {
  itemId: string;
  auctionId?: string;
  sellerId?: string;
  title?: any;
  formId?: string;
  gabsAccountId?: string;
  issues: IGabsConsistencyIssue[];
}

/**
 * One-off data-quality report (GABS spec, Validations → Seller consistency):
 * list existing lots that break rules 1–3, so MoLA can correct them before go-live.
 * Read-only — makes no changes.
 */
export async function findLotsBreakingSellerConsistency(): Promise<IGabsConsistencyReportRow[]> {
  const items: any[] = await Item.find(
    {},
    { auctionId: 1, sellerId: 1, formId: 1, gabsAccountId: 1, title: 1 },
  ).lean();
  if (items.length === 0) {
    return [];
  }

  const auctionIds = [...new Set(items.map((i) => i.auctionId?.toString()).filter(Boolean))];
  const formIds = [...new Set(items.map((i) => i.formId?.toString()).filter(Boolean))];
  const accountIds = [...new Set(items.map((i) => i.gabsAccountId?.toString()).filter(Boolean))];

  const [auctions, forms, accounts] = await Promise.all([
    Auction.find({ _id: { $in: auctionIds } }, { creatorId: 1 }).lean(),
    Form.find({ _id: { $in: formIds } }, { sellerId: 1 }).lean(),
    GabsAccount.find({ _id: { $in: accountIds } }, { sellerId: 1 }).lean(),
  ]);

  const creatorIds = [
    ...new Set((auctions as any[]).map((a) => a.creatorId?.toString()).filter(Boolean)),
  ];
  const creators = await User.find({ _id: { $in: creatorIds } }, { userType: 1 }).lean();

  const auctionById = new Map<string, any>((auctions as any[]).map((a) => [a._id.toString(), a]));
  const formById = new Map<string, any>((forms as any[]).map((f) => [f._id.toString(), f]));
  const accountById = new Map<string, any>((accounts as any[]).map((a) => [a._id.toString(), a]));
  const creatorTypeById = new Map<string, any>((creators as any[]).map((u) => [u._id.toString(), u.userType]));

  const rows: IGabsConsistencyReportRow[] = [];

  for (const item of items) {
    const issues: IGabsConsistencyIssue[] = [];

    // Rule 1: the picked account must belong to the lot's seller.
    if (item.gabsAccountId) {
      const account = accountById.get(item.gabsAccountId.toString());
      if (!account) {
        issues.push({ rule: 1, message: 'The lot references a GABS account that does not exist' });
      } else if (!sameId(account.sellerId, item.sellerId)) {
        issues.push({
          rule: 1,
          message: 'The GABS account does not belong to the lot seller',
        });
      }
    }

    // Rule 2: the form must belong to the lot's seller.
    const form = item.formId ? formById.get(item.formId.toString()) : undefined;
    if (item.formId && !form) {
      issues.push({ rule: 2, message: 'The lot references a form that does not exist' });
    } else if (form && !sameId(form.sellerId, item.sellerId)) {
      issues.push({ rule: 2, message: 'The form does not belong to the lot seller' });
    }

    // Rule 3: when the auction's creator is a seller, the lot belongs to that seller.
    const auction = auctionById.get(item.auctionId?.toString());
    if (auction && creatorTypeById.get(auction.creatorId?.toString()) === EUserType.SELLER) {
      if (!sameId(item.sellerId, auction.creatorId)) {
        issues.push({
          rule: 3,
          message: 'The lot seller does not match the auction creator',
        });
      }
    }

    if (issues.length > 0) {
      rows.push({
        itemId: item._id.toString(),
        auctionId: item.auctionId?.toString(),
        sellerId: item.sellerId?.toString(),
        title: item.title,
        formId: item.formId?.toString(),
        gabsAccountId: item.gabsAccountId?.toString(),
        issues,
      });
    }
  }

  return rows;
}

export default {
  assertPickableAccount,
  validateItemGabsAccount,
  validateAuctionRegistrationFeeGabsAccount,
  isItemGabsAccountLocked,
  isAuctionRegistrationFeeGabsAccountLocked,
  findLotsBreakingSellerConsistency,
};
