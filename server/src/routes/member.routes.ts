import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  createMember,
  getAdminMember,
  listAdminMembers,
  setMemberStatus,
  updateMember,
} from '../services/member.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  memberAdminListQuerySchema,
  memberCreateSchema,
  memberStatusUpdateSchema,
  memberUpdateSchema,
  type MemberAdminListQuery,
  type MemberCreateInput,
  type MemberStatus,
  type MemberUpdateInput,
} from '../validators/member.validator.js';
import { objectIdParamsSchema } from '../validators/catalog.validator.js';

export const memberRouter = Router();

memberRouter.use(authenticate, authorize('admin'));

memberRouter.get('/', validateQuery(memberAdminListQuerySchema), async (req, res) => {
  const result = await listAdminMembers(req.validatedQuery as MemberAdminListQuery);
  res.json({ success: true, data: result });
});

memberRouter.get('/:id', validateParams(objectIdParamsSchema), async (req, res) => {
  const member = await getAdminMember((req.validatedParams as { id: string }).id);
  res.json({ success: true, data: { member } });
});

memberRouter.post('/', validateBody(memberCreateSchema), async (req, res) => {
  const member = await createMember(req.body as MemberCreateInput, req.auth!, getRequestMeta(req));
  res.status(201).json({ success: true, data: { member } });
});

memberRouter.patch(
  '/:id/status',
  validateParams(objectIdParamsSchema),
  validateBody(memberStatusUpdateSchema),
  async (req, res) => {
    const member = await setMemberStatus(
      (req.validatedParams as { id: string }).id,
      (req.body as { status: MemberStatus }).status,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { member } });
  },
);

memberRouter.patch(
  '/:id',
  validateParams(objectIdParamsSchema),
  validateBody(memberUpdateSchema),
  async (req, res) => {
    const member = await updateMember(
      (req.validatedParams as { id: string }).id,
      req.body as MemberUpdateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { member } });
  },
);
