import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  createTrainer,
  getAdminTrainer,
  listAdminTrainers,
  setTrainerStatus,
  updateTrainer,
} from '../services/trainer.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  objectIdParamsSchema,
  statusUpdateSchema,
  trainerAdminListQuerySchema,
  trainerCreateSchema,
  trainerUpdateSchema,
  type TrainerAdminListQuery,
  type TrainerCreateInput,
  type TrainerUpdateInput,
} from '../validators/catalog.validator.js';

export const trainerRouter = Router();

trainerRouter.use(authenticate, authorize('admin'));

trainerRouter.get('/admin/all', validateQuery(trainerAdminListQuerySchema), async (req, res) => {
  const result = await listAdminTrainers(req.validatedQuery as TrainerAdminListQuery);
  res.json({ success: true, data: result });
});

trainerRouter.get('/admin/:id', validateParams(objectIdParamsSchema), async (req, res) => {
  const trainer = await getAdminTrainer((req.validatedParams as { id: string }).id);
  res.json({ success: true, data: { trainer } });
});

trainerRouter.post('/', validateBody(trainerCreateSchema), async (req, res) => {
  const trainer = await createTrainer(
    req.body as TrainerCreateInput,
    req.auth!,
    getRequestMeta(req),
  );
  res.status(201).json({ success: true, data: { trainer } });
});

trainerRouter.patch(
  '/:id/status',
  validateParams(objectIdParamsSchema),
  validateBody(statusUpdateSchema),
  async (req, res) => {
    const trainer = await setTrainerStatus(
      (req.validatedParams as { id: string }).id,
      (req.body as { isActive: boolean }).isActive,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { trainer } });
  },
);

trainerRouter.patch(
  '/:id',
  validateParams(objectIdParamsSchema),
  validateBody(trainerUpdateSchema),
  async (req, res) => {
    const trainer = await updateTrainer(
      (req.validatedParams as { id: string }).id,
      req.body as TrainerUpdateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { trainer } });
  },
);
