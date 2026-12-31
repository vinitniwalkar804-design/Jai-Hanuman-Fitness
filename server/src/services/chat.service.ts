import { Types } from 'mongoose';
import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  ConversationModel,
  MemberModel,
  MessageModel,
  TrainerProfileModel,
  UserModel,
  type ConversationDocument,
  type MessageDocument,
  type TrainerAssignmentDocument,
} from '../models/index.js';
import {
  publishConversationUnreadCount,
  publishConversationUpdated,
  publishMessageRead,
  publishNewMessage,
  type RoomConversationView,
} from '../realtime/chatEvents.js';
import {
  paginationView,
  serializeConversation,
  serializeMessage,
  type ConversationView,
  type MessageView,
} from '../serializers/chat.serializer.js';
import { recordAuditEvent } from './audit.service.js';
import { notifyUsers } from './notification.service.js';
import { assertActiveAssignment } from './trainerAssignment.service.js';
import {
  getMemberByUser,
  getTrainerByUser,
  isMemberActor,
  isTrainerActor,
  type TrainingActor,
} from './trainingAccess.service.js';
import { loadTrainingRelations, relationsFor } from './trainingRelations.service.js';
import { isDuplicateKeyError } from '../utils/mongo.js';
import type { RequestMeta } from '../utils/request.js';
import type {
  ConversationCreateInput,
  ConversationListQuery,
  MessageListQuery,
  MessageReadInput,
  MessageSendInput,
} from '../validators/chat.validator.js';

type ChatRole = 'member' | 'trainer';

interface ChatParticipant {
  userId: string;
  role: ChatRole;
  memberId?: string;
  trainerId?: string;
}

async function resolveParticipant(actor: TrainingActor): Promise<ChatParticipant> {
  if (isMemberActor(actor)) {
    const member = await getMemberByUser(actor.userId);
    return {
      userId: actor.userId,
      role: 'member',
      memberId: member._id.toString(),
    };
  }
  if (isTrainerActor(actor)) {
    const profile = await getTrainerByUser(actor.userId);
    return {
      userId: actor.userId,
      role: 'trainer',
      trainerId: profile._id.toString(),
    };
  }
  throw new HttpError(403, 'Only members and trainers may use chat.', 'FORBIDDEN');
}

async function getEligibleAssignment(
  memberId: string,
  trainerId: string,
): Promise<TrainerAssignmentDocument> {
  const assignment = await assertActiveAssignment(memberId, trainerId);
  const member = await MemberModel.findById(memberId);
  const profile = await TrainerProfileModel.findById(trainerId);
  const [memberUser, trainerUser, branch] = await Promise.all([
    member ? UserModel.findById(member.user) : Promise.resolve(null),
    profile ? UserModel.findById(profile.user) : Promise.resolve(null),
    BranchModel.findById(assignment.branch),
  ]);

  if (
    !member ||
    member.status !== 'active' ||
    member.branch.toString() !== assignment.branch.toString()
  ) {
    throw new HttpError(409, 'The member is not eligible for messaging.', 'CHAT_MEMBER_INELIGIBLE');
  }
  if (!memberUser || !memberUser.isActive) {
    throw new HttpError(409, 'The member account is not active.', 'CHAT_MEMBER_INELIGIBLE');
  }
  if (!profile || !profile.isActive || !trainerUser || !trainerUser.isActive) {
    throw new HttpError(409, 'The trainer account is not active.', 'CHAT_TRAINER_INELIGIBLE');
  }
  if (!profile.branches.some((id) => id.toString() === assignment.branch.toString())) {
    throw new HttpError(403, 'The trainer is not assigned to this branch.', 'FORBIDDEN');
  }
  if (!branch || !branch.isActive) {
    throw new HttpError(409, 'The branch is not active.', 'BRANCH_UNAVAILABLE');
  }

  return assignment;
}

async function unreadCountFor(conversationId: string, role: ChatRole): Promise<number> {
  const readField = role === 'member' ? 'readByMemberAt' : 'readByTrainerAt';
  return MessageModel.countDocuments({
    conversation: conversationId,
    senderRole: { $ne: role },
    [readField]: { $exists: false },
  });
}

async function conversationView(
  conversation: ConversationDocument,
  role: ChatRole,
): Promise<ConversationView> {
  const relations = await loadTrainingRelations([conversation]);
  const unreadCount = await unreadCountFor(conversation._id.toString(), role);
  return serializeConversation(conversation, relationsFor(conversation, relations), unreadCount);
}

interface ConversationAccessOptions {
  allowArchived?: boolean;
}

async function assertConversationAccess(
  conversationId: string,
  actor: TrainingActor,
  options: ConversationAccessOptions = {},
): Promise<{
  conversation: ConversationDocument;
  participant: ChatParticipant;
  assignment: TrainerAssignmentDocument | null;
}> {
  const participant = await resolveParticipant(actor);
  const conversation = await ConversationModel.findById(conversationId);
  if (!conversation) {
    throw new HttpError(404, 'Conversation not found.', 'CONVERSATION_NOT_FOUND');
  }
  if (conversation.status !== 'active' && !options.allowArchived) {
    throw new HttpError(409, 'This conversation is no longer active.', 'CONVERSATION_ARCHIVED');
  }

  if (participant.role === 'member' && conversation.member.toString() !== participant.memberId) {
    throw new HttpError(403, 'You do not have access to this conversation.', 'FORBIDDEN');
  }
  if (participant.role === 'trainer' && conversation.trainer.toString() !== participant.trainerId) {
    throw new HttpError(403, 'You do not have access to this conversation.', 'FORBIDDEN');
  }

  if (conversation.status !== 'active') {
    return { conversation, participant, assignment: null };
  }

  const assignment = await getEligibleAssignment(
    conversation.member.toString(),
    conversation.trainer.toString(),
  );
  if (assignment._id.toString() !== conversation.assignment.toString()) {
    throw new HttpError(409, 'This conversation is no longer active.', 'CONVERSATION_EXPIRED');
  }

  return { conversation, participant, assignment };
}

function roomConversationView(view: ConversationView): RoomConversationView {
  const { unreadCount: _unreadCount, ...roomView } = view;
  void _unreadCount;
  return roomView;
}

async function publishConversationUpdate(
  conversation: ConversationDocument,
  role: ChatRole,
): Promise<void> {
  publishConversationUpdated(roomConversationView(await conversationView(conversation, role)));
}

async function publishConversationUnread(
  conversation: ConversationDocument,
  userId: string,
  role: ChatRole,
): Promise<void> {
  publishConversationUnreadCount({
    userId,
    conversationId: conversation._id.toString(),
    count: await unreadCountFor(conversation._id.toString(), role),
  });
}

export async function createOrGetConversation(
  input: ConversationCreateInput,
  actor: TrainingActor,
  meta: RequestMeta,
): Promise<ConversationView> {
  const participant = await resolveParticipant(actor);
  let memberId: string;
  let trainerId: string;

  if (participant.role === 'member') {
    if (!input.trainerId) {
      throw new HttpError(400, 'trainerId is required for members.', 'TRAINER_REQUIRED');
    }
    memberId = participant.memberId!;
    trainerId = input.trainerId;
  } else {
    if (!input.memberId) {
      throw new HttpError(400, 'memberId is required for trainers.', 'MEMBER_REQUIRED');
    }
    memberId = input.memberId;
    trainerId = participant.trainerId!;
  }

  const assignment = await getEligibleAssignment(memberId, trainerId);
  let conversation = await ConversationModel.findOne({
    member: memberId,
    trainer: trainerId,
    assignment: assignment._id,
  });
  let created = false;

  if (conversation) {
    if (conversation.status !== 'active') {
      conversation.status = 'active';
      await conversation.save();
    }
  } else {
    try {
      conversation = await ConversationModel.create({
        member: memberId,
        trainer: trainerId,
        branch: assignment.branch,
        assignment: assignment._id,
        status: 'active',
      });
      created = true;
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      const existing = await ConversationModel.findOne({
        member: memberId,
        trainer: trainerId,
        assignment: assignment._id,
      });
      if (!existing) {
        throw error;
      }
      conversation = existing;
    }
  }

  if (created) {
    await recordAuditEvent({
      action: 'chat.conversation_created',
      outcome: 'success',
      actorId: actor.userId,
      actorRole: actor.role,
      entityType: 'Conversation',
      entityId: conversation._id.toString(),
      meta,
      metadata: {
        memberId,
        trainerId,
        assignmentId: assignment._id.toString(),
      },
    });
  }

  return conversationView(conversation, participant.role);
}

export async function listConversations(actor: TrainingActor, query: ConversationListQuery) {
  const participant = await resolveParticipant(actor);
  const filter: Record<string, unknown> = {
    status: query.status === 'all' ? { $in: ['active', 'archived'] } : query.status,
  };
  if (participant.role === 'member') {
    filter.member = participant.memberId;
  } else {
    filter.trainer = participant.trainerId;
  }

  const [conversations, total] = await Promise.all([
    ConversationModel.find(filter)
      .sort({ lastMessageAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    ConversationModel.countDocuments(filter),
  ]);

  const relations = await loadTrainingRelations(conversations);
  const readField = participant.role === 'member' ? 'readByMemberAt' : 'readByTrainerAt';
  const counts = await MessageModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    {
      $match: {
        conversation: { $in: conversations.map((item) => new Types.ObjectId(item._id.toString())) },
        senderRole: { $ne: participant.role },
        [readField]: { $exists: false },
      },
    },
    { $group: { _id: '$conversation', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((item) => [item._id.toString(), item.count]));

  return {
    items: conversations.map((conversation) =>
      serializeConversation(
        conversation,
        relationsFor(conversation, relations),
        countMap.get(conversation._id.toString()) ?? 0,
      ),
    ),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function getConversation(id: string, actor: TrainingActor) {
  const { conversation, participant } = await assertConversationAccess(id, actor, {
    allowArchived: true,
  });
  return conversationView(conversation, participant.role);
}

export async function listMessages(
  conversationId: string,
  actor: TrainingActor,
  query: MessageListQuery,
) {
  await assertConversationAccess(conversationId, actor, { allowArchived: true });
  const [messages, total] = await Promise.all([
    MessageModel.find({ conversation: conversationId })
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    MessageModel.countDocuments({ conversation: conversationId }),
  ]);
  const users = await UserModel.find({
    _id: { $in: [...new Set(messages.map((message) => message.sender.toString()))] },
  });
  const userMap = new Map(users.map((user) => [user._id.toString(), user]));

  return {
    items: messages
      .reverse()
      .map((message) =>
        serializeMessage(message, { senderUser: userMap.get(message.sender.toString()) }),
      ),
    pagination: paginationView(query.page, query.limit, total),
  };
}

export async function sendMessage(
  conversationId: string,
  input: MessageSendInput,
  actor: TrainingActor,
  meta: RequestMeta,
): Promise<MessageView> {
  const { conversation, participant, assignment } = await assertConversationAccess(
    conversationId,
    actor,
  );
  if (!assignment) {
    throw new HttpError(409, 'This conversation is no longer active.', 'CONVERSATION_ARCHIVED');
  }
  const body = input.body.trim();
  if (!body) {
    throw new HttpError(400, 'Message cannot be empty.', 'VALIDATION_ERROR');
  }

  let message: MessageDocument | undefined;
  let created = false;
  try {
    message = await MessageModel.create({
      conversation: conversation._id,
      sender: actor.userId,
      senderRole: participant.role,
      body,
      clientMessageId: input.clientMessageId,
    });
    created = true;
  } catch (error) {
    if (!isDuplicateKeyError(error) || !input.clientMessageId) {
      throw error;
    }
    const existing = await MessageModel.findOne({
      conversation: conversation._id,
      sender: actor.userId,
      clientMessageId: input.clientMessageId,
    });
    if (!existing) {
      throw error;
    }
    message = existing;
  }

  if (!message) {
    throw new HttpError(409, 'The message could not be saved.', 'MESSAGE_SAVE_FAILED');
  }

  const relations = await loadTrainingRelations([conversation]);
  const related = relationsFor(conversation, relations);
  const senderUser = participant.role === 'member' ? related.memberUser : related.trainerUser;
  const recipientUser = participant.role === 'member' ? related.trainerUser : related.memberUser;
  const messageView = serializeMessage(message, { senderUser });

  if (created) {
    conversation.lastMessageAt = message.createdAt;
    conversation.lastMessagePreview = body.slice(0, 240);
    conversation.lastMessageSenderRole = participant.role;
    await conversation.save();

    publishNewMessage(messageView);
    await publishConversationUpdate(conversation, participant.role);

    if (recipientUser) {
      await publishConversationUnread(
        conversation,
        recipientUser._id.toString(),
        participant.role === 'member' ? 'trainer' : 'member',
      );
      const senderName =
        senderUser?.fullName ?? (participant.role === 'member' ? 'A member' : 'Your trainer');
      await notifyUsers({
        userIds: [recipientUser._id.toString()],
        type: 'chat.message',
        category: 'chat',
        title: `New message from ${senderName}`,
        body: 'You received a new message. Sign in to view it.',
        dedupeKey: `chat.message:${message._id.toString()}`,
        entityType: 'Conversation',
        entityId: conversation._id.toString(),
        actionUrl: `/messages/${conversation._id.toString()}`,
        metadata: {
          conversationId: conversation._id.toString(),
          messageId: message._id.toString(),
        },
        emailSubject: 'New message from Jai Hanuman Fitness',
        emailText: `You received a new message from ${senderName}. Sign in to view it.`,
      });
    }

    await recordAuditEvent({
      action: 'chat.message_sent',
      outcome: 'success',
      actorId: actor.userId,
      actorRole: actor.role,
      entityType: 'Message',
      entityId: message._id.toString(),
      meta,
      metadata: {
        conversationId: conversation._id.toString(),
      },
    });
  }

  return messageView;
}

export async function markConversationRead(
  conversationId: string,
  input: MessageReadInput,
  actor: TrainingActor,
  meta: RequestMeta,
): Promise<{ readAt: string }> {
  const { conversation, participant, assignment } = await assertConversationAccess(
    conversationId,
    actor,
  );
  if (!assignment) {
    throw new HttpError(409, 'This conversation is no longer active.', 'CONVERSATION_ARCHIVED');
  }
  const readAt = new Date();
  const readField = participant.role === 'member' ? 'readByMemberAt' : 'readByTrainerAt';
  const filter: Record<string, unknown> = {
    conversation: conversation._id,
    senderRole: { $ne: participant.role },
    [readField]: { $exists: false },
  };

  if (input.messageId) {
    const message = await MessageModel.findOne({
      _id: input.messageId,
      conversation: conversation._id,
    });
    if (!message) {
      throw new HttpError(404, 'Message not found.', 'MESSAGE_NOT_FOUND');
    }
    filter._id = message._id;
  }

  await MessageModel.updateMany(filter, { $set: { [readField]: readAt } });
  publishMessageRead({
    conversationId: conversation._id.toString(),
    readerRole: participant.role,
    messageId: input.messageId,
    readAt: readAt.toISOString(),
  });
  await publishConversationUpdate(conversation, participant.role);
  await publishConversationUnread(conversation, actor.userId, participant.role);

  await recordAuditEvent({
    action: 'chat.message_read',
    outcome: 'success',
    actorId: actor.userId,
    actorRole: actor.role,
    entityType: 'Conversation',
    entityId: conversation._id.toString(),
    meta,
    metadata: input.messageId ? { messageId: input.messageId } : {},
  });

  return { readAt: readAt.toISOString() };
}

export async function getConversationParticipantUserIds(
  conversationId: string,
  actor: TrainingActor,
  options: { requireActive?: boolean } = {},
): Promise<{ conversationId: string; selfUserId: string; counterpartUserId: string }> {
  const { conversation, participant } = await assertConversationAccess(conversationId, actor, {
    allowArchived: !options.requireActive,
  });
  const relations = await loadTrainingRelations([conversation]);
  const related = relationsFor(conversation, relations);
  const self = participant.role === 'member' ? related.memberUser : related.trainerUser;
  const counterpart = participant.role === 'member' ? related.trainerUser : related.memberUser;
  if (!self || !counterpart) {
    throw new HttpError(
      409,
      'Conversation participants are unavailable.',
      'CHAT_PARTICIPANT_MISSING',
    );
  }
  return {
    conversationId: conversation._id.toString(),
    selfUserId: self._id.toString(),
    counterpartUserId: counterpart._id.toString(),
  };
}

export async function archiveConversationsForAssignment(assignmentId: string): Promise<void> {
  await ConversationModel.updateMany(
    { assignment: assignmentId, status: 'active' },
    { $set: { status: 'archived' } },
  );
}
