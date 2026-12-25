import { Request, Response, Router } from 'express';
import StatusCodes from 'http-status-codes';
import * as Joi from 'joi';
import { isStringNumberLike, mongoIdValidation } from '../shared/functions';
import { createAuctionSchema, updateAuctionSchema } from '../shared/auction-validation';
import { requirePermission, SellerOnly, AuctionApproverOnly } from '../shared/middleware';
import { IAdmin, IAuctionApprover, ISeller, IUser } from '../models/user-model';
import auctionService from '../services/auction-service';
import { EAuctionStatus, EAuctionSortType, EPermission, ESortOrderType, EPublishedStatus, EAttachmentType } from '../globals';

// Constants
const router = Router();
const { OK, CREATED, NOT_FOUND } = StatusCodes;

// Paths
export const p = {
  createAuction: '/createAuction',
  createRequiredAttribute: '/createRequiredAttribute',
  deleteAuction: '/deleteAuction',
  getAuctionReport: '/getAuctionReport',
  getRequiredAttributes: '/getRequiredAttributes',
  publishAuction: '/publishAuction',
  unpublishAuction: '/unpublishAuction',
  rejectAuction: '/rejectAuction',
  getAllAuctions: '/getAllAuctions',
  updateAuction: '/updateAuction',
  updateAuctionCoordinates: '/updateAuctionCoordinates',
  addInvitedBidders: '/addInvitedBidders',
  removeInvitedBidder: '/removeInvitedBidder',
  revokeInvitedBidder: '/revokeInvitedBidder',
  getInvitedBidders: '/getInvitedBidders',
  inviteByEmail: '/inviteByEmail',
  setCurrentLot: '/setCurrentLot',
  addAttachment: '/addAttachment',
  removeAttachment: '/removeAttachment',
  getAttachments: '/getAttachments',
} as const;

/**
 * Create an auction
 */
router.post(p.createAuction, requirePermission(EPermission.AUCTION_CREATE), async (req: Request, res: Response) => {
  try {
    // Validate schema against input
    Joi.assert(req.body, createAuctionSchema);

    const auction = await auctionService.createAuction(req.user as IAdmin, req.body as any);
    return res.status(CREATED).json({auction});
  } catch (error) {
    throw error;
  }
});

/**
 * Create a required attribute
 */
router.post(p.createRequiredAttribute, requirePermission(EPermission.AUCTION_MANAGE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      name: Joi.string().required().messages({
        'any.required': '"name" is a required field'
      })
    }).required();
    
    // Validate schema against input
    Joi.assert(req.body, schema);

    const requiredAttribute = await auctionService.createRequiredAttribute(req.user as IAdmin, req.body as any);
    return res.status(CREATED).json({requiredAttribute});
  } catch (error) {
    throw error;
  }
});

/**
 * Delete an auction
 */
router.delete(p.deleteAuction, requirePermission(EPermission.AUCTION_DELETE), async (req: Request, res: Response) => {
  try {

    // Query checks
    const qSchema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      })
    }).required();
    
    // Validate schema against query
    Joi.assert(req.query, qSchema);

    const { auctionId } = req.query;

    await auctionService.deleteAuction(req.user as IAdmin, auctionId as string);

    return res.status(OK).json({"message": "OK"});
  } catch (error) {
    throw error;
  }
});

/**
 * Get auction report
 */
router.get(p.getAuctionReport, requirePermission(EPermission.AUCTION_REPORT), async (req: Request, res: Response) => {
  try {

    // Query checks
    const qSchema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      })
    }).required();
    
    // Validate schema against query
    Joi.assert(req.query, qSchema);

    const { auctionId } = req.query;

    const report = await auctionService.getAuctionReport(auctionId as string);

    return res.status(OK).json({ report });
  } catch (error) {
    throw error;
  }
});

/**
 * Get a list of required attributes
 */
router.get(p.getRequiredAttributes, requirePermission(EPermission.AUCTION_READ), async (req: Request, res: Response) => {
  try {
    const caller = req.user as IUser;
    let requiredAttributes = await auctionService.getRequiredAttributes();

    if (caller.userType === 'SELLER') {
      const seller = req.user as ISeller;
      const allowed = new Set((seller.allowedRequiredAttributes ?? []).map(id => id.toString()));
      requiredAttributes = requiredAttributes.filter(a => allowed.has(a._id.toString()));
    }

    return res.status(OK).json({ requiredAttributes });
  } catch (error) {
    throw error;
  }
});

/**
 * Publish an auction by an auction approver
 */
router.put(p.publishAuction, requirePermission(EPermission.AUCTION_APPROVE), async (req: Request, res: Response) => {
  try {
    // Query validation
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      })
    }).required();
    
    Joi.assert(req.body, schema);

    const { auctionId } = req.body;

    const auction = await auctionService.publishAuction(
      req.user as IAuctionApprover, 
      auctionId as string
    );

    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Unpublish an auction (approver or seller)
 */
router.put(p.unpublishAuction, requirePermission(EPermission.AUCTION_APPROVE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      })
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId } = req.body;

    const auction = await auctionService.unpublishAuction(
      req.user as IAuctionApprover,
      auctionId as string
    );

    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Reject an auction
 */
router.put(p.rejectAuction, requirePermission(EPermission.AUCTION_REJECT), async (req: Request, res: Response) => {
  try {
    // Body validation
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      }),
      reason: Joi.string().required().messages({
        'any.required': '"reason" is required for rejection'
      })
    }).required();
    
    Joi.assert(req.body, schema);

    const { auctionId, reason } = req.body;

    const auction = await auctionService.rejectAuction(
      req.user as IAuctionApprover,
      auctionId as string,
      reason
    );

    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Get all auctions (protected route - for backend admins only).
 */
router.get(p.getAllAuctions, requirePermission(EPermission.AUCTION_READ), async (req: Request, res: Response) => {
  try {
    const conditions = new Map<string, any>();

    // Query checks
    const qSchema = Joi.object().keys({
      sortOrder: Joi.string().required().valid(ESortOrderType.ASC, ESortOrderType.DESC, ESortOrderType.asc, ESortOrderType.desc).messages({
        'any.required': '"sortOrder" is a required field'
      }),
      sortBy: Joi.string().required().valid(EAuctionSortType.DATE).messages({
        'any.required': '"sortBy" is a required field'
      }),
      categoryId: mongoIdValidation,
      creatorId: mongoIdValidation,
      status: Joi.string().valid(EAuctionStatus.ALL, EAuctionStatus.NOT_BEGUN, EAuctionStatus.ACTIVE, EAuctionStatus.CANCELLED, EAuctionStatus.ENDED),
      publishedStatus: Joi.string().valid(EPublishedStatus.PUBLISHED, EPublishedStatus.REJECTED, EPublishedStatus.UNPUBLISHED),
      limit: isStringNumberLike.required().messages({
        'any.required': '"limit" is a required field'
      }),
      lastDocumentId: mongoIdValidation
    }).required();

    // Validate schema against query
    Joi.assert(req.query, qSchema);

    const { limit, sortBy, sortOrder, lastDocumentId, categoryId, creatorId, status, publishedStatus } = req.query;

    conditions.set('limit', parseInt(limit as string));
    conditions.set('sortBy', sortBy);
    conditions.set('sortOrder', sortOrder);

    if (lastDocumentId) {
      conditions.set('lastDocumentId', lastDocumentId);
    }

    if ((req.user as IAuctionApprover).createdBySeller) {
      conditions.set('creatorId', (req.user as IAuctionApprover).createdBySeller.toString());
    } else if ((req.user as IUser).userType === 'SELLER') {
      conditions.set('creatorId', (req.user as IUser)._id.toString());
    } else if (creatorId) {
      conditions.set('creatorId', creatorId);
    }

    if (categoryId) {
      conditions.set('categoryId', categoryId);
    }

    if (publishedStatus) {
      conditions.set('publishedStatus', publishedStatus);
    }

    if (status) {
      conditions.set('status', status);
    }

    const auctions = await auctionService.getAuctions(conditions);
    return res.status(OK).json({ auctions });
  } catch (error) {
    throw error;
  }
});

/**
 * Update an auction (creator, or admin with USER_MANAGE; UNPUBLISHED or REJECTED status only)
 */
router.put(p.updateAuction, requirePermission(EPermission.AUCTION_UPDATE), async (req: Request, res: Response) => {
  try {
    Joi.assert(req.body, updateAuctionSchema);

    const { auctionId, ...updateData } = req.body;

    const auction = await auctionService.updateAuction(req.user as ISeller, auctionId, updateData, req.permissions);
    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Update auction coordinates
 */
router.put(p.updateAuctionCoordinates, requirePermission(EPermission.AUCTION_UPDATE),
  async (req: Request, res: Response) => {
      try {
        const schema = Joi.object().keys({
          auctionId: mongoIdValidation.required().messages({
            'any.required': '"auctionId" is a required field'
          }),
          auctionCoordinates: Joi.array()
            .items(Joi.number().min(-180).max(180))
            .length(2)
            .required()
            .messages({
              'array.base': '"auctionCoordinates" should be an array of [longitude, latitude]',
              'array.length': '"auctionCoordinates" must contain exactly 2 numbers [longitude, latitude]',
              'any.required': '"auctionCoordinates" is a required field'
            })
        });

        // Validate request body
        Joi.assert(req.body, schema);

        const { auctionId, auctionCoordinates } = req.body;

        // Update auction in the database
        const updatedAuction = await auctionService.updateAuctionCoordinates(
          auctionId,
          { type: 'Point', coordinates: auctionCoordinates }
        );

        if (!updatedAuction) {
          return res.status(NOT_FOUND).json({ message: 'Auction not found' });
        }

        return res.status(OK).json({ auction: updatedAuction });
      } catch (error) {
        throw error;
      }
    }
  );

/**
 * Add invited bidders to an auction.
 */
router.post(p.addInvitedBidders, requirePermission(EPermission.AUCTION_UPDATE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field',
      }),
      bidderIds: Joi.array().items(mongoIdValidation).min(1).required().messages({
        'any.required': '"bidderIds" is a required field',
      }),
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, bidderIds } = req.body;
    const auction = await auctionService.addInvitedBidders(auctionId, bidderIds);
    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Remove an invited bidder from an auction.
 */
router.post(p.removeInvitedBidder, requirePermission(EPermission.AUCTION_UPDATE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field',
      }),
      bidderId: mongoIdValidation.required().messages({
        'any.required': '"bidderId" is a required field',
      }),
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, bidderId } = req.body;
    const auction = await auctionService.removeInvitedBidder(auctionId, bidderId);
    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Revoke an invited bidder from a NOT_BEGUN auction.
 * Cascades: removes from item.eligibleBidders, creates REFUND for any paid reservations.
 */
router.post(p.revokeInvitedBidder, requirePermission(EPermission.AUCTION_UPDATE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field',
      }),
      bidderId: mongoIdValidation.required().messages({
        'any.required': '"bidderId" is a required field',
      }),
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, bidderId } = req.body;
    const auction = await auctionService.revokeInvitedBidder(auctionId, bidderId);
    return res.status(OK).json({ auction });
  } catch (error) {
    throw error;
  }
});

/**
 * Get invited bidders for an auction with full details.
 */
router.get(p.getInvitedBidders, async (req: Request, res: Response) => {
  try {
    const qSchema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field',
      }),
    }).required();

    Joi.assert(req.query, qSchema);

    const { auctionId } = req.query;
    const bidders = await auctionService.getInvitedBidders(auctionId as string);
    return res.status(OK).json({ bidders });
  } catch (error) {
    throw error;
  }
});

/**
 * Invite a bidder by email. If no account exists for that email, stores a pending
 * invite and sends an invitation email. Resolves automatically on registration.
 */
router.post(p.inviteByEmail, requirePermission(EPermission.AUCTION_UPDATE), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field',
      }),
      email: Joi.string().email().required().messages({
        'any.required': '"email" is a required field',
        'string.email': '"email" must be a valid email address',
      }),
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, email } = req.body;
    const result = await auctionService.inviteByEmail(auctionId, email);
    return res.status(OK).json(result);
  } catch (error) {
    throw error;
  }
});

/**
 * Set the current active lot (seller only — called on lot page mount and reconnect).
 */
router.put(p.setCurrentLot, SellerOnly(), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      }),
      lotId: mongoIdValidation.required().messages({
        'any.required': '"lotId" is a required field'
      }),
    }).required();
    Joi.assert(req.body, schema);
    const { auctionId, lotId } = req.body;
    await auctionService.setCurrentLot(req.user as ISeller, auctionId, lotId);
    return res.status(OK).json({ message: 'OK' });
  } catch (error) {
    throw error;
  }
});

/**
 * Attach a document (e.g. Form Gen 60) to an auction. Approver-only.
 */
router.post(p.addAttachment, AuctionApproverOnly(), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      }),
      name: Joi.string().required().messages({
        'any.required': '"name" is a required field'
      }),
      url: Joi.string().uri().required().messages({
        'any.required': '"url" is a required field'
      }),
      type: Joi.string().valid(EAttachmentType.FORM_GEN_60).required().messages({
        'any.required': '"type" is a required field'
      })
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, name, url, type } = req.body;

    const attachments = await auctionService.addAttachment(
      auctionId as string,
      { name, url, type },
      (req.user as IAuctionApprover)._id,
    );

    return res.status(OK).json({ attachments });
  } catch (error) {
    throw error;
  }
});

/**
 * Remove an attachment from an auction. Approver-only.
 */
router.delete(p.removeAttachment, AuctionApproverOnly(), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      }),
      attachmentId: Joi.string().required().messages({
        'any.required': '"attachmentId" is a required field'
      })
    }).required();

    Joi.assert(req.body, schema);

    const { auctionId, attachmentId } = req.body;

    const attachments = await auctionService.removeAttachment(
      auctionId as string,
      attachmentId as string,
    );

    return res.status(OK).json({ attachments });
  } catch (error) {
    throw error;
  }
});

/**
 * Get an auction's attachments. Approver-only.
 */
router.get(p.getAttachments, AuctionApproverOnly(), async (req: Request, res: Response) => {
  try {
    const schema = Joi.object().keys({
      auctionId: mongoIdValidation.required().messages({
        'any.required': '"auctionId" is a required field'
      })
    }).required();

    Joi.assert(req.query, schema);

    const { auctionId } = req.query;

    const attachments = await auctionService.getAttachments(auctionId as string);

    return res.status(OK).json({ attachments });
  } catch (error) {
    throw error;
  }
});

// Export default
export default router;