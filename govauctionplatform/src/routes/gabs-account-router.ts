import { requirePermission } from '../shared/middleware';
import { Request, Response, Router } from 'express';
import * as Joi from 'joi';
import StatusCodes from 'http-status-codes';
import { mongoIdValidation, validateWithJoi } from '../shared/functions';
import { EPermission } from '../globals';
import gabsAccountService from '../services/gabs-account-service';
import gabsValidationService from '../services/gabs-validation-service';

const router = Router();
const { OK, CREATED } = StatusCodes;

// GABS code formats: department is SEGMENT1 (e.g. 0507), account number is SEGMENT2 (e.g. 21843).
const DEPARTMENT_PATTERN = /^\d{4}$/;
const ACCOUNT_NUMBER_PATTERN = /^\d{5}$/;
const DEPARTMENT_FORMAT_ERROR = 'Department must be the 4-digit GABS department code';
const ACCOUNT_NUMBER_FORMAT_ERROR = 'Account must be the 5-digit GABS revenue account';

export const p = {
  getBySeller: '/getBySeller',
  create: '/create',
  update: '/update',
  delete: '/delete',
  consistencyReport: '/consistencyReport',
} as const;

// List GABS accounts for a seller
router.get(p.getBySeller, requirePermission(EPermission.USER_MANAGE), async (req: Request, res: Response) => {
  const schema = Joi.object({
    sellerId: mongoIdValidation.required(),
  }).required();

  validateWithJoi(schema, req.query);

  const { sellerId } = req.query;
  const accounts = await gabsAccountService.getBySellerId(sellerId as string);
  return res.status(OK).json({ accounts });
});

// Create a GABS account
router.post(p.create, requirePermission(EPermission.USER_MANAGE), async (req: Request, res: Response) => {
  const schema = Joi.object({
    sellerId: mongoIdValidation.required(),
    ministry: Joi.string().required().trim(),
    department: Joi.string().trim().pattern(DEPARTMENT_PATTERN).required().messages({
      'string.pattern.base': DEPARTMENT_FORMAT_ERROR,
    }),
    parentAccount: Joi.string().required().trim(),
    accountNumber: Joi.string().trim().pattern(ACCOUNT_NUMBER_PATTERN).required().messages({
      'string.pattern.base': ACCOUNT_NUMBER_FORMAT_ERROR,
    }),
    accountName: Joi.string().required().trim(),
  }).required();

  validateWithJoi(schema, req.body);

  const { sellerId, ministry, department, parentAccount, accountNumber, accountName } = req.body;
  const account = await gabsAccountService.create(sellerId, ministry, department, parentAccount, accountNumber, accountName);
  return res.status(CREATED).json({ account });
});

// Update a GABS account
router.put(p.update, requirePermission(EPermission.USER_MANAGE), async (req: Request, res: Response) => {
  const schema = Joi.object({
    id: mongoIdValidation.required(),
    ministry: Joi.string().trim().optional(),
    department: Joi.string().trim().pattern(DEPARTMENT_PATTERN).optional().messages({
      'string.pattern.base': DEPARTMENT_FORMAT_ERROR,
    }),
    parentAccount: Joi.string().trim().optional(),
    accountNumber: Joi.string().trim().pattern(ACCOUNT_NUMBER_PATTERN).optional().messages({
      'string.pattern.base': ACCOUNT_NUMBER_FORMAT_ERROR,
    }),
    accountName: Joi.string().trim().optional(),
    active: Joi.boolean().optional(),
  }).required();

  validateWithJoi(schema, req.body);

  const { id, ...data } = req.body;
  const account = await gabsAccountService.update(id, data);

  if (!account) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: 'GABS account not found' });
  }

  return res.status(OK).json({ account });
});

// One-off read-only report: existing lots that break GABS seller-consistency rules 1–3.
router.get(p.consistencyReport, requirePermission(EPermission.USER_MANAGE), async (_req: Request, res: Response) => {
  const report = await gabsValidationService.findLotsBreakingSellerConsistency();
  return res.status(OK).json({ report });
});

// Delete a GABS account
router.delete(p.delete, requirePermission(EPermission.USER_MANAGE), async (req: Request, res: Response) => {
  const schema = Joi.object({
    id: mongoIdValidation.required(),
  }).required();

  validateWithJoi(schema, req.body);

  const { id } = req.body;
  const account = await gabsAccountService.remove(id);

  if (!account) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: 'GABS account not found' });
  }

  return res.status(OK).json({ message: 'GABS account deleted' });
});

export default router;
