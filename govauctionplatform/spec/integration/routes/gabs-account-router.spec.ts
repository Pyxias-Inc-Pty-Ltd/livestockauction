/**
 * Integration tests for src/routes/gabs-account-router.ts
 *
 * Strategy: mock middleware (requirePermission) and gabsAccountService so tests
 * focus on route-level permission enforcement and the GABS code-format Joi rules.
 */

// ─── Module mocks (hoisted before imports) ────────────────────────────────────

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

jest.mock('../../../src/services/gabs-account-service', () => ({
  __esModule: true,
  default: {
    getBySellerId: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  },
}));

jest.mock('../../../src/services/gabs-validation-service', () => ({
  __esModule: true,
  default: {
    findLotsBreakingSellerConsistency: jest.fn(),
  },
}));

// ─── Imports ─────────────────────────────────────────────────────────────────

import express, { NextFunction, Request, Response } from 'express';
import 'express-async-errors';
import request from 'supertest';
import { Types } from 'mongoose';
import gabsAccountService from '../../../src/services/gabs-account-service';
import gabsValidationService from '../../../src/services/gabs-validation-service';
import gabsAccountRouter, { p } from '../../../src/routes/gabs-account-router';
import { CustomError } from '../../../src/shared/errors';
import { buildAdmin } from '../../helpers/factories/user.factory';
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
  app.use(gabsAccountRouter);
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof CustomError ? err.HttpStatus : 400;
    res.status(status).json({ error: err.message });
  });
  return app;
}

const app = buildApp();

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const ACCOUNT_ID = new Types.ObjectId().toHexString();
const SELLER_ID = new Types.ObjectId().toHexString();

const VALID_CREATE_BODY = {
  sellerId: SELLER_ID,
  ministry: 'Ministry of Agriculture',
  department: '0507',
  parentAccount: 'Revenue Fund',
  accountNumber: '21843',
  accountName: 'Livestock Sales',
};

const STUB_ACCOUNT = {
  id: ACCOUNT_ID,
  ...VALID_CREATE_BODY,
};

const DEPARTMENT_FORMAT_ERROR = 'Department must be the 4-digit GABS department code';
const ACCOUNT_NUMBER_FORMAT_ERROR = 'Account must be the 5-digit GABS revenue account';

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('gabs-account-router', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    injectUser = { ...buildAdmin(), id: new Types.ObjectId().toHexString() };
    injectPermissions = [EPermission.USER_MANAGE];
  });

  // ─── POST /create ─────────────────────────────────────────────────────────

  describe(`POST ${p.create}`, () => {
    it('creates an account with all required fields', async () => {
      (gabsAccountService.create as jest.Mock).mockResolvedValue(STUB_ACCOUNT);

      const res = await request(app).post(p.create).send(VALID_CREATE_BODY);

      expect(res.status).toBe(201);
      expect(gabsAccountService.create).toHaveBeenCalledWith(
        SELLER_ID,
        'Ministry of Agriculture',
        '0507',
        'Revenue Fund',
        '21843',
        'Livestock Sales',
      );
    });

    it('rejects a department that is not 4 digits with the GABS message', async () => {
      const res = await request(app)
        .post(p.create)
        .send({ ...VALID_CREATE_BODY, department: '507' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(DEPARTMENT_FORMAT_ERROR);
      expect(gabsAccountService.create).not.toHaveBeenCalled();
    });

    it('rejects a non-numeric department with the GABS message', async () => {
      const res = await request(app)
        .post(p.create)
        .send({ ...VALID_CREATE_BODY, department: 'ABCD' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(DEPARTMENT_FORMAT_ERROR);
      expect(gabsAccountService.create).not.toHaveBeenCalled();
    });

    it('rejects an account number that is not 5 digits with the GABS message', async () => {
      const res = await request(app)
        .post(p.create)
        .send({ ...VALID_CREATE_BODY, accountNumber: '1234' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(ACCOUNT_NUMBER_FORMAT_ERROR);
      expect(gabsAccountService.create).not.toHaveBeenCalled();
    });

    it('rejects a missing field with a field-level validation error', async () => {
      const { ministry, ...withoutMinistry } = VALID_CREATE_BODY;
      const res = await request(app).post(p.create).send(withoutMinistry);

      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/ministry.*required/i);
      expect(gabsAccountService.create).not.toHaveBeenCalled();
    });

    it('returns 401 without USER_MANAGE permission', async () => {
      injectPermissions = [];
      const res = await request(app).post(p.create).send(VALID_CREATE_BODY);

      expect(res.status).toBe(401);
      expect(gabsAccountService.create).not.toHaveBeenCalled();
    });
  });

  // ─── PUT /update ──────────────────────────────────────────────────────────

  describe(`PUT ${p.update}`, () => {
    it('updates an account with valid codes', async () => {
      (gabsAccountService.update as jest.Mock).mockResolvedValue(STUB_ACCOUNT);

      const res = await request(app)
        .put(p.update)
        .send({ id: ACCOUNT_ID, department: '0507', accountNumber: '21843' });

      expect(res.status).toBe(200);
      expect(gabsAccountService.update).toHaveBeenCalledWith(ACCOUNT_ID, {
        department: '0507',
        accountNumber: '21843',
      });
    });

    it('rejects an invalid department on update', async () => {
      const res = await request(app)
        .put(p.update)
        .send({ id: ACCOUNT_ID, department: '12345' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(DEPARTMENT_FORMAT_ERROR);
      expect(gabsAccountService.update).not.toHaveBeenCalled();
    });

    it('rejects an invalid account number on update', async () => {
      const res = await request(app)
        .put(p.update)
        .send({ id: ACCOUNT_ID, accountNumber: '2184' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(ACCOUNT_NUMBER_FORMAT_ERROR);
      expect(gabsAccountService.update).not.toHaveBeenCalled();
    });

    it('returns 404 when the account does not exist', async () => {
      (gabsAccountService.update as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .put(p.update)
        .send({ id: ACCOUNT_ID, accountName: 'Renamed' });

      expect(res.status).toBe(404);
    });
  });

  // ─── GET /getBySeller ─────────────────────────────────────────────────────

  describe(`GET ${p.getBySeller}`, () => {
    it('lists accounts for a seller', async () => {
      (gabsAccountService.getBySellerId as jest.Mock).mockResolvedValue([STUB_ACCOUNT]);

      const res = await request(app).get(p.getBySeller).query({ sellerId: SELLER_ID });

      expect(res.status).toBe(200);
      expect(res.body.accounts).toHaveLength(1);
      expect(gabsAccountService.getBySellerId).toHaveBeenCalledWith(SELLER_ID);
    });
  });

  // ─── GET /consistencyReport ───────────────────────────────────────────────

  describe(`GET ${p.consistencyReport}`, () => {
    it('returns the seller-consistency report', async () => {
      const reportRow = {
        itemId: new Types.ObjectId().toHexString(),
        sellerId: SELLER_ID,
        issues: [{ rule: 1, message: 'The GABS account does not belong to the lot seller' }],
      };
      (gabsValidationService.findLotsBreakingSellerConsistency as jest.Mock).mockResolvedValue([reportRow]);

      const res = await request(app).get(p.consistencyReport);

      expect(res.status).toBe(200);
      expect(res.body.report).toHaveLength(1);
      expect(res.body.report[0].issues[0].rule).toBe(1);
      expect(gabsValidationService.findLotsBreakingSellerConsistency).toHaveBeenCalled();
    });

    it('returns 401 without USER_MANAGE permission', async () => {
      injectPermissions = [];
      const res = await request(app).get(p.consistencyReport);

      expect(res.status).toBe(401);
      expect(gabsValidationService.findLotsBreakingSellerConsistency).not.toHaveBeenCalled();
    });
  });
});
