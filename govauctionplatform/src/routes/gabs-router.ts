import { Request, Response, Router } from 'express';
import StatusCodes from 'http-status-codes';
import * as Joi from 'joi';
import { mongoIdValidation } from '../shared/functions';
import { requirePermission } from '../shared/middleware';
import { IUser } from '../models/user-model';
import { Auction } from '../models/auction-model';
import { GabsBatch } from '../models/gabs-batch-model';
import { GabsRefundRequest } from '../models/gabs-refund-request-model';
import { EGabsBatchStatus, EPermission } from '../globals';
import { ForbiddenError } from '../shared/errors';
import gabsPostingService from '../services/gabs-posting-service';

const router = Router();
const { OK, CREATED, NOT_FOUND } = StatusCodes;

export const p = {
  postingStatus: '/postingStatus',
  preview: '/preview',
  post: '/post',
  getBatches: '/getBatches',
  resendFailed: '/resendFailed',
  getRefundRequests: '/getRefundRequests',
  completeRefundRequest: '/completeRefundRequest',
} as const;

/**
 * List what still blocks an auction from being posted to GABS.
 */
router.get(p.postingStatus, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    auctionId: mongoIdValidation.required().messages({
      'any.required': '"auctionId" is a required field',
    }),
  }).required();

  Joi.assert(req.query, schema);

  const blockers = await gabsPostingService.getPostingBlockers(req.query.auctionId as string, {
    currentUser: req.user as IUser,
  });
  return res.status(OK).json({ blockers });
});

/**
 * Preview the GABS batch that posting this auction would send, with the blockers
 * that stand in the way (if any).
 */
router.get(p.preview, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    auctionId: mongoIdValidation.required().messages({
      'any.required': '"auctionId" is a required field',
    }),
  }).required();

  Joi.assert(req.query, schema);

  const preview = await gabsPostingService.getPostingPreview(
    req.query.auctionId as string,
    req.user as IUser,
  );
  return res.status(OK).json({ preview });
});

/**
 * Post an auction's READY payments to GABS as one batch.
 */
router.post(p.post, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    auctionId: mongoIdValidation.required().messages({
      'any.required': '"auctionId" is a required field',
    }),
  }).required();

  Joi.assert(req.body, schema);

  const batch = await gabsPostingService.postAuction(req.user as IUser, req.body.auctionId);
  return res.status(CREATED).json({ batch });
});

/**
 * List GABS batches, optionally filtered by auction or status.
 */
router.get(p.getBatches, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    auctionId: mongoIdValidation.optional(),
    status: Joi.string().valid(...Object.values(EGabsBatchStatus)).optional(),
  }).required();

  Joi.assert(req.query, schema);

  const currentUser = req.user as IUser;
  const accessibleAuctionIds = await gabsPostingService.getAccessibleAuctionIds(currentUser);
  const filter: Record<string, any> = {};
  if (req.query.auctionId) {
    if (accessibleAuctionIds !== null && !accessibleAuctionIds.includes(req.query.auctionId as string)) {
      throw new ForbiddenError('Only the auction creator or an admin can view GABS batches for this auction');
    }
    filter.auctionId = req.query.auctionId;
  } else if (accessibleAuctionIds !== null) {
    filter.auctionId = { $in: accessibleAuctionIds };
  }
  if (req.query.status) filter.status = req.query.status;

  const batches = await GabsBatch.find(filter).sort({ createdDate: -1 });
  return res.status(OK).json({ batches });
});

/**
 * Resend the failed lines of a batch as a new batch with a new ORG_BATCH_NO.
 */
router.post(p.resendFailed, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    batchId: mongoIdValidation.required().messages({
      'any.required': '"batchId" is a required field',
    }),
  }).required();

  Joi.assert(req.body, schema);

  const batch = await gabsPostingService.resendFailedPayments(req.user as IUser, req.body.batchId);
  return res.status(CREATED).json({ batch });
});

/**
 * List post-GABS refund requests (refunds that must be handled outside PayGate).
 */
router.get(p.getRefundRequests, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    auctionId: mongoIdValidation.optional(),
    status: Joi.string().valid('OPEN', 'COMPLETED').optional(),
  }).required();

  Joi.assert(req.query, schema);

  const currentUser = req.user as IUser;
  const accessibleAuctionIds = await gabsPostingService.getAccessibleAuctionIds(currentUser);
  const filter: Record<string, any> = {};
  if (req.query.auctionId) {
    if (accessibleAuctionIds !== null && !accessibleAuctionIds.includes(req.query.auctionId as string)) {
      throw new ForbiddenError('Only the auction creator or an admin can view GABS refund requests for this auction');
    }
    filter.auctionId = req.query.auctionId;
  } else if (accessibleAuctionIds !== null) {
    filter.auctionId = { $in: accessibleAuctionIds };
  }
  if (req.query.status) filter.status = req.query.status;

  const refundRequests = await GabsRefundRequest.find(filter).sort({ createdDate: -1 });
  return res.status(OK).json({ refundRequests });
});

/**
 * Mark a post-GABS refund request as completed (handled by the Accountant General).
 */
router.put(p.completeRefundRequest, requirePermission(EPermission.GABS_POST), async (req: Request, res: Response) => {
  const schema = Joi.object().keys({
    id: mongoIdValidation.required().messages({
      'any.required': '"id" is a required field',
    }),
    notes: Joi.string().allow('').optional(),
  }).required();

  Joi.assert(req.body, schema);

  const update: Record<string, any> = { status: 'COMPLETED' };
  if (req.body.notes !== undefined) update.notes = req.body.notes;

  const existing = await GabsRefundRequest.findById(req.body.id);
  if (!existing) {
    return res.status(NOT_FOUND).json({ message: 'GABS refund request not found' });
  }

  const auction = await Auction.findById(existing.auctionId, { creatorId: 1 });
  gabsPostingService.assertCanManageAuction(
    req.user as IUser,
    auction?.creatorId,
    'Only the auction creator or an admin can complete this GABS refund request',
  );

  const refundRequest = await GabsRefundRequest.findByIdAndUpdate(
    existing._id,
    { $set: update },
    { new: true },
  );

  return res.status(OK).json({ refundRequest });
});

export default router;
