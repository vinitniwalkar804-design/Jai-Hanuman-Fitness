import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.middleware.js';
import {
  endAssignment,
  createAssignment,
  getMemberAssignmentHistory,
  getMyAssignment,
  listAssignments,
  listTrainerMembers,
} from '../services/trainerAssignment.service.js';
import {
  getTrainerAvailabilityForActor,
  getAvailableSlots,
  getPublicTrainer,
  listPublicTrainers,
  upsertTrainerAvailability,
} from '../services/trainerAvailability.service.js';
import {
  createSession,
  getSchedule,
  getSessionForActor,
  listSessions,
  rescheduleSession,
  updateSessionStatus,
} from '../services/trainingSession.service.js';
import { getRequestMeta } from '../utils/request.js';
import {
  assignmentCreateSchema,
  assignmentEndSchema,
  assignmentListQuerySchema,
  availabilityParamsSchema,
  availabilityUpsertSchema,
  availableSlotsQuerySchema,
  memberIdParamsSchema,
  objectIdParamsSchema,
  scheduleQuerySchema,
  sessionCreateSchema,
  sessionListQuerySchema,
  sessionRescheduleSchema,
  sessionStatusUpdateSchema,
  trainerDetailParamsSchema,
  trainerPublicListQuerySchema,
  type AssignmentCreateInput,
  type AssignmentListQuery,
  type AvailableSlotsQuery,
  type ScheduleQuery,
  type SessionCreateInput,
  type SessionListQuery,
  type SessionRescheduleInput,
  type SessionStatusUpdateInput,
  type TrainerPublicListQuery,
  type AvailabilityUpsertInput,
} from '../validators/training.validator.js';

export const trainingRouter = Router();

trainingRouter.use(authenticate);

trainingRouter.get('/trainers', validateQuery(trainerPublicListQuerySchema), async (req, res) => {
  const result = await listPublicTrainers(req.validatedQuery as TrainerPublicListQuery);
  res.json({ success: true, data: result });
});

trainingRouter.get(
  '/trainers/:trainerId',
  validateParams(trainerDetailParamsSchema),
  async (req, res) => {
    const trainerId = (req.validatedParams as { trainerId: string }).trainerId;
    const trainer = await getPublicTrainer(trainerId);
    res.json({ success: true, data: { trainer } });
  },
);

trainingRouter.get(
  '/availability/:trainerId/slots',
  validateParams(availabilityParamsSchema),
  validateQuery(availableSlotsQuerySchema),
  async (req, res) => {
    const trainerId = (req.validatedParams as { trainerId: string }).trainerId;
    const query = req.validatedQuery as AvailableSlotsQuery;
    const slots = await getAvailableSlots(trainerId, query.dateKey, query.durationMinutes);
    res.json({ success: true, data: { slots } });
  },
);

trainingRouter.get(
  '/availability/:trainerId',
  authorize('admin', 'trainer'),
  validateParams(availabilityParamsSchema),
  async (req, res) => {
    const availability = await getTrainerAvailabilityForActor(
      req.auth!,
      (req.validatedParams as { trainerId: string }).trainerId,
    );
    res.json({ success: true, data: { availability } });
  },
);

trainingRouter.put(
  '/availability/:trainerId',
  authorize('admin', 'trainer'),
  validateParams(availabilityParamsSchema),
  validateBody(availabilityUpsertSchema),
  async (req, res) => {
    const availability = await upsertTrainerAvailability(
      (req.validatedParams as { trainerId: string }).trainerId,
      req.body as AvailabilityUpsertInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { availability } });
  },
);

trainingRouter.get(
  '/schedule',
  authorize('admin', 'trainer'),
  validateQuery(scheduleQuerySchema),
  async (req, res) => {
    const result = await getSchedule(req.validatedQuery as ScheduleQuery, req.auth!);
    res.json({ success: true, data: result });
  },
);

trainingRouter.get(
  '/assignments/me',
  validateQuery(assignmentListQuerySchema),
  async (_req, res) => {
    const assignment = await getMyAssignment(_req.auth!);
    res.json({ success: true, data: { assignment } });
  },
);

trainingRouter.get('/assignments/trainer', authorize('trainer'), async (req, res) => {
  const assignments = await listTrainerMembers(req.auth!);
  res.json({ success: true, data: { assignments } });
});

trainingRouter.get(
  '/assignments/history/:memberId',
  validateParams(memberIdParamsSchema),
  async (req, res) => {
    const assignments = await getMemberAssignmentHistory(
      (req.validatedParams as { memberId: string }).memberId,
      req.auth!,
    );
    res.json({ success: true, data: { assignments } });
  },
);

trainingRouter.get('/assignments', validateQuery(assignmentListQuerySchema), async (req, res) => {
  const result = await listAssignments(req.validatedQuery as AssignmentListQuery, req.auth!);
  res.json({ success: true, data: result });
});

trainingRouter.post(
  '/assignments',
  authorize('admin'),
  validateBody(assignmentCreateSchema),
  async (req, res) => {
    const assignment = await createAssignment(
      req.body as AssignmentCreateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.status(201).json({ success: true, data: { assignment } });
  },
);

trainingRouter.patch(
  '/assignments/:id/end',
  authorize('admin', 'trainer'),
  validateParams(objectIdParamsSchema),
  validateBody(assignmentEndSchema),
  async (req, res) => {
    const assignment = await endAssignment(
      (req.validatedParams as { id: string }).id,
      (req.body as { reason?: string }).reason,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { assignment } });
  },
);

trainingRouter.get('/sessions', validateQuery(sessionListQuerySchema), async (req, res) => {
  const result = await listSessions(req.validatedQuery as SessionListQuery, req.auth!);
  res.json({ success: true, data: result });
});

trainingRouter.post('/sessions', validateBody(sessionCreateSchema), async (req, res) => {
  const session = await createSession(
    req.body as SessionCreateInput,
    req.auth!,
    getRequestMeta(req),
  );
  res.status(201).json({ success: true, data: { session } });
});

trainingRouter.get('/sessions/:id', validateParams(objectIdParamsSchema), async (req, res) => {
  const session = await getSessionForActor((req.validatedParams as { id: string }).id, req.auth!);
  res.json({ success: true, data: { session } });
});

trainingRouter.patch(
  '/sessions/:id/status',
  validateParams(objectIdParamsSchema),
  validateBody(sessionStatusUpdateSchema),
  async (req, res) => {
    const session = await updateSessionStatus(
      (req.validatedParams as { id: string }).id,
      req.body as SessionStatusUpdateInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { session } });
  },
);

trainingRouter.post(
  '/sessions/:id/reschedule',
  validateParams(objectIdParamsSchema),
  validateBody(sessionRescheduleSchema),
  async (req, res) => {
    const session = await rescheduleSession(
      (req.validatedParams as { id: string }).id,
      req.body as SessionRescheduleInput,
      req.auth!,
      getRequestMeta(req),
    );
    res.json({ success: true, data: { session } });
  },
);
