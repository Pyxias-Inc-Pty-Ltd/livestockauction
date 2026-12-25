/**
 * Integration tests for src/routes/gabs-router.ts
 *
 * Focuses on the GABS_POST access scoping: admins see everything, while a seller
 * may only see and complete GABS posting records for auctions they created.
 */

jest.mock('../../../src/shared/middleware', () => {
  const { UnauthorizedError } = jest.requireActual('../../../src/shared/errors');
  return {
    requirePermission: (...perms: string[]) => (req: any, _res: any, next: any) => {
      const missing = perms.filter((p: string) => !(req.permissions ?? []).includes(p));
      if (missing.length > 0) return next(new UnauthorizedError(`Missing: ${missing.join(', ')}`));
      next();
    },
    deserializeUser: (_req: any, _res: any, next: any) => next(),
  };
});

jest.mock('../../../src/services/gabs-posting-service', () => ({
  __esModule: true,
  default: {
    getPostingBlockers: jest.fn(),
    getPostingPreview: jest.fn(),
    postAuction: jest.fn(),
    resendFailedPayments: jest.fn(),
    assertCanManageAuction: jest.fn(),
    getAccessibleAuctionIds: jest.fn(),
  },
}));

jest.mock('../../../src/models/gabs-batch-model', () => ({
  GabsBatch: { find: jest.fn() },
}));

jest.mock('../../../src/models/gabs-refund-request-model', () => ({
  EGabsRefundRequestStatus: { OPEN: 'OPEN', COMPLETED: 'COMPLETED' },
  GabsRefundRequest: {
    find: jest.fn(),
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  },
}));

jest.mock('../../../src/models/auction-model', () => ({
  Auction: { findById: jest.fn() },
}));

import express, { NextFunction, Request, Response } from 'express';
import 'express-async-errors';
import request from 'supertest';
import { Types } from 'mongoose';
import gabsPostingService from '../../../src/services/gabs-posting-service';
import { GabsBatch } from '../../../src/models/gabs-batch-model';
import { GabsRefundRequest } from '../../../src/models/gabs-refund-request-model';
import { Auction } from '../../../src/models/auction-model';
import gabsRouter, { p } from '../../../src/routes/gabs-router';
import { CustomError, ForbiddenError } from '../../../src/shared/errors';
import { EPermission } from '../../../src/globals';

// ─── Mutable request context ─────────────────────────────────────────────────

let injectUser: any;
let injectPermissions: string[];

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.user = injectUser;
    req.permissions = injectPermissions;
    req.roles = [];
    next();
  });
  app.use(gabsRouter);
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof CustomError ? err.HttpStatus : 400;
    res.status(status).json({ error: err.message });
  });
  return app;
}

const app = buildApp();

const AUCTION_ID = new Types.ObjectId().toHexString();
const OTHER_AUCTION_ID = new Types.ObjectId().toHexString();
const REFUND_ID = new Types.ObjectId().toHexString();

function mockFindResult(model: any, rows: any[] = []) {
  model.find.mockReturnValue({ sort: jest.fn().mockResolvedValue(rows) });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('gabs-router', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    injectUser = {
      _id: new Types.ObjectId(),
      id: new Types.ObjectId().toHexString(),
      userType: 'ADMIN',
    };
    injectPermissions = [EPermission.GABS_POST];

    (gabsPostingService.assertCanManageAuction as jest.Mock).mockImplementation(() => undefined);
    (gabsPostingService.getAccessibleAuctionIds as jest.Mock).mockResolvedValue(null);
    (gabsPostingService.getPostingBlockers as jest.Mock).mockResolvedValue([]);
    (gabsPostingService.getPostingPreview as jest.Mock).mockResolvedValue({ lines: [] });
    mockFindResult(GabsBatch, []);
    mockFindResult(GabsRefundRequest, []);
  });

  // ─── postingStatus / preview ─────────────────────────────────────────────

  describe(`GET ${p.postingStatus}`, () => {
    it('passes the current user so access can be scoped', async () => {
      const res = await request(app).get(p.postingStatus).query({ auctionId: AUCTION_ID });

      expect(res.status).toBe(200);
      expect(gabsPostingService.getPostingBlockers).toHaveBeenCalledWith(AUCTION_ID, {
        currentUser: injectUser,
      });
    });
  });

  describe(`GET ${p.preview}`, () => {
    it('passes the current user so access can be scoped', async () => {
      const res = await request(app).get(p.preview).query({ auctionId: AUCTION_ID });

      expect(res.status).toBe(200);
      expect(gabsPostingService.getPostingPreview).toHaveBeenCalledWith(AUCTION_ID, injectUser);
    });
  });

  // ─── getBatches ──────────────────────────────────────────────────────────

  describe(`GET ${p.getBatches}`, () => {
    it('lets an admin list every batch', async () => {
      const res = await request(app).get(p.getBatches);

      expect(res.status).toBe(200);
      expect(GabsBatch.find).toHaveBeenCalledWith({});
    });

    it('scopes a seller to batches on their own auctions', async () => {
      (gabsPostingService.getAccessibleAuctionIds as jest.Mock).mockResolvedValue([AUCTION_ID]);

      const res = await request(app).get(p.getBatches);

      expect(res.status).toBe(200);
      expect(GabsBatch.find).toHaveBeenCalledWith({ auctionId: { $in: [AUCTION_ID] } });
    });

    it('forbids a seller from listing batches for another auction', async () => {
      (gabsPostingService.getAccessibleAuctionIds as jest.Mock).mockResolvedValue([AUCTION_ID]);

      const res = await request(app).get(p.getBatches).query({ auctionId: OTHER_AUCTION_ID });

      expect(res.status).toBe(403);
      expect(GabsBatch.find).not.toHaveBeenCalled();
    });
  });

  // ─── getRefundRequests ───────────────────────────────────────────────────

  describe(`GET ${p.getRefundRequests}`, () => {
    it('scopes a seller to refund requests on their own auctions', async () => {
      (gabsPostingService.getAccessibleAuctionIds as jest.Mock).mockResolvedValue([AUCTION_ID]);

      const res = await request(app).get(p.getRefundRequests);

      expect(res.status).toBe(200);
      expect(GabsRefundRequest.find).toHaveBeenCalledWith({ auctionId: { $in: [AUCTION_ID] } });
    });

    it('forbids a seller from listing refund requests for another auction', async () => {
      (gabsPostingService.getAccessibleAuctionIds as jest.Mock).mockResolvedValue([AUCTION_ID]);

      const res = await request(app)
        .get(p.getRefundRequests)
        .query({ auctionId: OTHER_AUCTION_ID });

      expect(res.status).toBe(403);
      expect(GabsRefundRequest.find).not.toHaveBeenCalled();
    });
  });

  // ─── completeRefundRequest ───────────────────────────────────────────────

  describe(`PUT ${p.completeRefundRequest}`, () => {
    it('returns 404 when the refund request does not exist', async () => {
      (GabsRefundRequest.findById as jest.Mock).mockResolvedValue(null);

      const res = await request(app).put(p.completeRefundRequest).send({ id: REFUND_ID });

      expect(res.status).toBe(404);
      expect(GabsRefundRequest.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('refuses a seller who does not own the auction', async () => {
      (GabsRefundRequest.findById as jest.Mock).mockResolvedValue({
        _id: REFUND_ID,
        auctionId: AUCTION_ID,
      });
      (Auction.findById as jest.Mock).mockResolvedValue({ creatorId: new Types.ObjectId() });
      (gabsPostingService.assertCanManageAuction as jest.Mock).mockImplementation(() => {
        throw new ForbiddenError(
          'Only the auction creator or an admin can complete this GABS refund request',
        );
      });

      const res = await request(app).put(p.completeRefundRequest).send({ id: REFUND_ID });

      expect(res.status).toBe(403);
      expect(gabsPostingService.assertCanManageAuction).toHaveBeenCalledWith(
        injectUser,
        expect.any(Object),
        'Only the auction creator or an admin can complete this GABS refund request',
      );
      expect(GabsRefundRequest.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    it('completes the refund request for an allowed user', async () => {
      (GabsRefundRequest.findById as jest.Mock).mockResolvedValue({
        _id: REFUND_ID,
        auctionId: AUCTION_ID,
      });
      (Auction.findById as jest.Mock).mockResolvedValue({ creatorId: injectUser._id });
      (GabsRefundRequest.findByIdAndUpdate as jest.Mock).mockResolvedValue({
        _id: REFUND_ID,
        status: 'COMPLETED',
      });

      const res = await request(app)
        .put(p.completeRefundRequest)
        .send({ id: REFUND_ID, notes: 'Done at AG' });

      expect(res.status).toBe(200);
      expect(res.body.refundRequest.status).toBe('COMPLETED');
      expect(GabsRefundRequest.findByIdAndUpdate).toHaveBeenCalledWith(
        REFUND_ID,
        { $set: { status: 'COMPLETED', notes: 'Done at AG' } },
        { new: true },
      );
    });
  });
});
