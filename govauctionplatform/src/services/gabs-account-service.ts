import { GabsAccount, IGabsAccount } from '../models/gabs-account-model';
import { Item } from '../models/item-model';
import { Auction } from '../models/auction-model';
import { Transaction } from '../models/transaction-model';
import { EGabsPaymentStatus, EGabsVerificationStatus, EModels } from '../globals';
import { findAccountPair } from '../shared/gabs-oracle';
import { ConflictError, NotFoundError } from '../shared/errors';

/** How long the admin waits for the GABS pair check when creating/editing an account. */
export const GABS_ACCOUNT_CHECK_TIMEOUT_MS = 5000;

export interface IGabsAccountUpdateData {
  ministry?: string;
  department?: string;
  parentAccount?: string;
  accountNumber?: string;
  accountName?: string;
  active?: boolean;
}

/**
 * Run the GABS pair check with a 5-second timeout.
 * Returns true (exists), false (wrong combination), or null (GABS unreachable/unconfigured).
 */
async function checkPairWithTimeout(department: string, accountNumber: string): Promise<boolean | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      findAccountPair(department, accountNumber),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('GABS account check timed out')),
          GABS_ACCOUNT_CHECK_TIMEOUT_MS,
        );
      }),
    ]);
    return result;
  } catch (error) {
    console.error(`[gabs-account-service] GABS account check unavailable: ${(error as Error).message}`);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function verificationFromPairResult(pairResult: boolean | null): {
  verificationStatus: EGabsVerificationStatus;
  verifiedAt?: Date;
} {
  if (pairResult === true) {
    return { verificationStatus: EGabsVerificationStatus.VERIFIED, verifiedAt: new Date() };
  }
  if (pairResult === false) {
    return { verificationStatus: EGabsVerificationStatus.INVALID };
  }
  return { verificationStatus: EGabsVerificationStatus.UNVERIFIED };
}

async function getBySellerId(sellerId: string): Promise<IGabsAccount[]> {
  return GabsAccount.find({ sellerId }).sort({ createdAt: -1 });
}

async function getById(id: string): Promise<IGabsAccount | null> {
  return GabsAccount.findById(id);
}

async function create(
  sellerId: string,
  ministry: string,
  department: string,
  parentAccount: string,
  accountNumber: string,
  accountName: string,
): Promise<IGabsAccount> {
  const pairResult = await checkPairWithTimeout(department, accountNumber);
  return GabsAccount.create({
    sellerId,
    ministry,
    department,
    parentAccount,
    accountNumber,
    accountName,
    ...verificationFromPairResult(pairResult),
  });
}

async function update(id: string, data: IGabsAccountUpdateData): Promise<IGabsAccount | null> {
  const existing = await GabsAccount.findById(id);
  if (!existing) {
    return null;
  }

  const set: Record<string, any> = { ...data };

  // Re-run the GABS check whenever the department/account codes are edited.
  if (data.department !== undefined || data.accountNumber !== undefined) {
    const department = data.department ?? existing.department;
    const accountNumber = data.accountNumber ?? existing.accountNumber;
    const pairResult = await checkPairWithTimeout(department, accountNumber);
    Object.assign(set, verificationFromPairResult(pairResult));
  }

  return GabsAccount.findByIdAndUpdate(id, { $set: set }, { new: true });
}

/**
 * Check whether any lot, auction or unposted payment still references the account.
 */
async function isReferenced(id: string): Promise<boolean> {
  const [itemRef, auctionRef, transactionRef] = await Promise.all([
    Item.exists({ gabsAccountId: id }),
    Auction.exists({ registrationFeeGabsAccountId: id }),
    Transaction.exists({
      'gabs.accountId': id,
      'gabs.status': {
        $nin: [
          EGabsPaymentStatus.EXCLUDED,
          EGabsPaymentStatus.POSTED,
          EGabsPaymentStatus.ERROR,
        ],
      },
    }),
  ]);
  return Boolean(itemRef || auctionRef || transactionRef);
}

async function remove(id: string): Promise<IGabsAccount | null> {
  const existing = await GabsAccount.findById(id);
  if (!existing) {
    return null;
  }
  if (await isReferenced(id)) {
    throw new ConflictError(
      'This GABS account is used by a lot, auction or unposted payment and cannot be deleted. Deactivate it instead.',
    );
  }
  return GabsAccount.findByIdAndDelete(id);
}

/**
 * Run the GABS pair check for one account and persist the result.
 */
async function verifyAccount(account: IGabsAccount): Promise<IGabsAccount> {
  const pairResult = await checkPairWithTimeout(account.department, account.accountNumber);
  const next = verificationFromPairResult(pairResult);
  account.verificationStatus = next.verificationStatus;
  if (next.verifiedAt) {
    account.verifiedAt = next.verifiedAt;
  }
  await account.save();
  return account;
}

/**
 * Nightly recheck: accounts that could not be verified earlier (GABS unreachable or
 * wrong combination) are checked again until they resolve.
 */
async function recheckAccounts(): Promise<{ checked: number }> {
  const accounts = await GabsAccount.find({
    verificationStatus: {
      $in: [EGabsVerificationStatus.UNVERIFIED, EGabsVerificationStatus.INVALID],
    },
  });
  for (const account of accounts) {
    await verifyAccount(account);
  }
  return { checked: accounts.length };
}

/**
 * Ensure an account is verified right now (used at posting time for accounts that
 * are still UNVERIFIED). Returns the refreshed account.
 */
async function recheckAccountForPosting(id: string): Promise<IGabsAccount | null> {
  const account = await GabsAccount.findById(id);
  if (!account) {
    return null;
  }
  if (account.verificationStatus === EGabsVerificationStatus.VERIFIED) {
    return account;
  }
  return verifyAccount(account);
}

function isPickable(account: IGabsAccount | null): boolean {
  return Boolean(
    account &&
    account.active &&
    account.verificationStatus === EGabsVerificationStatus.VERIFIED,
  );
}

export default {
  getBySellerId,
  getById,
  create,
  update,
  remove,
  verifyAccount,
  recheckAccounts,
  recheckAccountForPosting,
  isPickable,
};
