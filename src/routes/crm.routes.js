import { Router } from 'express';
import * as Crm from '../services/crm.service.js';
import * as Staff from '../services/staff.service.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  crmActivitySchema,
  crmAssignSchema,
  crmBookSchema,
  crmIdSchema,
  crmLeadCreateSchema,
  crmLeadUpdateSchema,
  staffCreateSchema,
  staffUpdateSchema,
} from '../validators/crm.validators.js';

/**
 * Used by the owner (admin) and by sales staff. The service receives the signed-in user on every
 * call and limits staff to the leads assigned to them.
 */
const router = Router();
router.use(requireAuth, requireRole('admin', 'staff'));
const ownerOnly = requireRole('admin');

router.get('/dashboard', asyncHandler(async (req, res) => res.json(await Crm.dashboard(req.user))));
router.get('/report', asyncHandler(async (req, res) => res.json(await Crm.report(req.user, req.query))));
router.get('/leads', asyncHandler(async (req, res) => res.json(await Crm.listLeads(req.user, req.query))));
router.post('/leads', validate(crmLeadCreateSchema), asyncHandler(async (req, res) => res.status(201).json(await Crm.createLead(req.user, req.validated.body))));
router.post('/leads/assign', ownerOnly, validate(crmAssignSchema), asyncHandler(async (req, res) => res.json(await Crm.assignLeads(req.user, req.validated.body))));
router.get('/leads/:id', validate(crmIdSchema), asyncHandler(async (req, res) => res.json(await Crm.getLead(req.user, req.params.id))));
router.patch('/leads/:id', validate(crmLeadUpdateSchema), asyncHandler(async (req, res) => res.json(await Crm.updateLead(req.user, req.params.id, req.validated.body))));
router.post('/leads/:id/activities', validate(crmActivitySchema), asyncHandler(async (req, res) => res.status(201).json(await Crm.addActivity(req.user, req.params.id, req.validated.body))));
router.post('/leads/:id/book', validate(crmBookSchema), asyncHandler(async (req, res) => res.status(201).json(await Crm.bookDeal(req.user, req.params.id, req.validated.body))));

router.get('/customers', ownerOnly, asyncHandler(async (req, res) => res.json(await Crm.listCustomers(req.query))));
router.get('/staff', ownerOnly, asyncHandler(async (_req, res) => res.json(await Staff.listStaff())));
router.post('/staff', ownerOnly, validate(staffCreateSchema), asyncHandler(async (req, res) => res.status(201).json(await Staff.createStaff(req.user, req.validated.body))));
router.patch('/staff/:id', ownerOnly, validate(staffUpdateSchema), asyncHandler(async (req, res) => res.json(await Staff.updateStaff(req.user, req.params.id, req.validated.body))));

export default router;
