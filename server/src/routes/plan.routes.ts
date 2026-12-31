import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  createPlan,
  getAdminPlan,
  getPublicPlan,
  listAdminPlans,
  listPublicPlans,
  setPlanStatus,
  updatePlan,
} from '../services/plan.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  objectIdParamsSchema,
  planAdminListQuerySchema,
  planCreateSchema,
  planListQuerySchema,
  planUpdateSchema,
  statusUpdateSchema,
  type PlanAdminListQuery,
  type PlanCreateInput,
  type PlanListQuery,
  type PlanUpdateInput,
} from '../validators/catalog.validator.js';

export const planRouter = Router();

planRouter.get(
  '/admin/all',
  authenticate,
  authorize('admin'),
  validateQuery(planAdminListQuerySchema),
  async (req, res) => {
    const result = await listAdminPlans(req.validatedQuery as PlanAdminListQuery);
    res.json({ success: true, data: result });
  },
);

planRouter.get(
  '/admin/:id',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  async (req, res) => {
    const plan = await getAdminPlan((req.validatedParams as { id: string }).id);
    res.json({ success: true, data: { plan } });
  },
);

planRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validateBody(planCreateSchema),
  async (req, res) => {
    const plan = await createPlan(req.body as PlanCreateInput, req.auth!, getRequestMeta(req));
    res.status(201).json({ success: true, data: { plan } });
  },
);

planRouter.patch(
  '/:id/status',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  validateBody(statusUpdateSchema),
  async (req, res) => {
    const plan = await setPlanStatus(
      (req.validatedParams as { id: string }).id,
      (req.body as { isActive: boolean }).isActive,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { plan } });
  },
);

planRouter.patch(
  '/:id',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  validateBody(planUpdateSchema),
  async (req, res) => {
    const plan = await updatePlan(
      (req.validatedParams as { id: string }).id,
      req.body as PlanUpdateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { plan } });
  },
);

planRouter.get('/', validateQuery(planListQuerySchema), async (req, res) => {
  const result = await listPublicPlans(req.validatedQuery as PlanListQuery);
  res.json({ success: true, data: result });
});

planRouter.get('/:slug', async (req, res) => {
  const plan = await getPublicPlan(req.params.slug);
  res.json({ success: true, data: { plan } });
});
