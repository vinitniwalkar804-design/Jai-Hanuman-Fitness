import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import { serializeBranch } from '../serializers/catalog.serializer.js';
import {
  createBranch,
  getAdminBranch,
  getPublicBranch,
  listAdminBranches,
  listPublicBranches,
  setBranchStatus,
  updateBranch,
} from '../services/branch.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  branchAdminListQuerySchema,
  branchCreateSchema,
  branchListQuerySchema,
  branchUpdateSchema,
  objectIdParamsSchema,
  statusUpdateSchema,
  type BranchAdminListQuery,
  type BranchCreateInput,
  type BranchListQuery,
  type BranchUpdateInput,
} from '../validators/catalog.validator.js';

export const branchRouter = Router();

branchRouter.get(
  '/admin/all',
  authenticate,
  authorize('admin'),
  validateQuery(branchAdminListQuerySchema),
  async (req, res) => {
    const result = await listAdminBranches(req.validatedQuery as BranchAdminListQuery);
    res.json({
      success: true,
      data: {
        items: result.branches.map(serializeBranch),
        pagination: result.pagination,
      },
    });
  },
);

branchRouter.get(
  '/admin/:id',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  async (req, res) => {
    const branch = await getAdminBranch((req.validatedParams as { id: string }).id);
    res.json({ success: true, data: { branch: serializeBranch(branch) } });
  },
);

branchRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validateBody(branchCreateSchema),
  async (req, res) => {
    const branch = await createBranch(
      req.body as BranchCreateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.status(201).json({ success: true, data: { branch: serializeBranch(branch) } });
  },
);

branchRouter.patch(
  '/:id/status',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  validateBody(statusUpdateSchema),
  async (req, res) => {
    const branch = await setBranchStatus(
      (req.validatedParams as { id: string }).id,
      (req.body as { isActive: boolean }).isActive,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { branch: serializeBranch(branch) } });
  },
);

branchRouter.patch(
  '/:id',
  authenticate,
  authorize('admin'),
  validateParams(objectIdParamsSchema),
  validateBody(branchUpdateSchema),
  async (req, res) => {
    const branch = await updateBranch(
      (req.validatedParams as { id: string }).id,
      req.body as BranchUpdateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { branch: serializeBranch(branch) } });
  },
);

branchRouter.get('/', validateQuery(branchListQuerySchema), async (req, res) => {
  const result = await listPublicBranches(req.validatedQuery as BranchListQuery);
  res.json({
    success: true,
    data: {
      items: result.branches.map(serializeBranch),
      pagination: result.pagination,
    },
  });
});

branchRouter.get('/:slug', async (req, res) => {
  const branch = await getPublicBranch(req.params.slug);
  res.json({ success: true, data: { branch: serializeBranch(branch) } });
});
