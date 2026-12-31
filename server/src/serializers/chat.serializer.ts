import type { BranchDocument } from '../models/branch.model.js';
import type { ConversationDocument } from '../models/conversation.model.js';
import type { MemberDocument } from '../models/member.model.js';
import type { MessageDocument } from '../models/message.model.js';
import type { NotificationDocument } from '../models/notification.model.js';
import type { TrainerProfileDocument } from '../models/trainerProfile.model.js';
import type { UserDocument } from '../models/user.model.js';

export interface PaginationView {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function paginationView(page: number, limit: number, total: number): PaginationView {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

function serializeChatUser(user: UserDocument | undefined) {
  if (!user) {
    return null;
  }
  return {
    id: user._id.toString(),
    fullName: user.fullName,
  };
}

export function serializeBranchSummary(branch: BranchDocument | undefined) {
  if (!branch) {
    return null;
  }
  return {
    id: branch._id.toString(),
    name: branch.name,
    slug: branch.slug,
    city: branch.city,
  };
}

export interface ConversationRelations {
  member?: MemberDocument;
  memberUser?: UserDocument;
  trainer?: TrainerProfileDocument;
  trainerUser?: UserDocument;
  branch?: BranchDocument;
}

export function serializeConversation(
  conversation: ConversationDocument,
  relations: ConversationRelations,
  unreadCount = 0,
) {
  return {
    id: conversation._id.toString(),
    member: {
      id: (relations.member?._id ?? conversation.member).toString(),
      fullName: relations.memberUser?.fullName ?? null,
    },
    memberUserId: relations.memberUser?._id.toString() ?? null,
    trainer: {
      id: (relations.trainer?._id ?? conversation.trainer).toString(),
      fullName: relations.trainerUser?.fullName ?? null,
      photoUrl: relations.trainer?.photoUrl ?? null,
    },
    trainerUserId: relations.trainerUser?._id.toString() ?? null,
    branch: serializeBranchSummary(relations.branch),
    assignmentId: conversation.assignment.toString(),
    status: conversation.status,
    lastMessagePreview: conversation.lastMessagePreview || null,
    lastMessageAt: conversation.lastMessageAt.toISOString(),
    lastMessageSenderRole: conversation.lastMessageSenderRole ?? null,
    unreadCount,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

export type ConversationView = ReturnType<typeof serializeConversation>;

export function serializeMessage(
  message: MessageDocument,
  relations: { senderUser?: UserDocument } = {},
) {
  return {
    id: message._id.toString(),
    conversationId: message.conversation.toString(),
    sender: {
      id: message.sender.toString(),
      role: message.senderRole,
      fullName: relations.senderUser?.fullName ?? null,
    },
    body: message.body,
    clientMessageId: message.clientMessageId ?? null,
    readByMemberAt: message.readByMemberAt?.toISOString() ?? null,
    readByTrainerAt: message.readByTrainerAt?.toISOString() ?? null,
    createdAt: message.createdAt.toISOString(),
  };
}

export type MessageView = ReturnType<typeof serializeMessage>;

export function serializeNotification(notification: NotificationDocument) {
  return {
    id: notification._id.toString(),
    type: notification.type,
    category: notification.category,
    title: notification.title,
    body: notification.body,
    actionUrl: notification.actionUrl ?? null,
    entityType: notification.entityType,
    entityId: notification.entityId ?? null,
    metadata: notification.metadata ?? {},
    isRead: Boolean(notification.readAt),
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
  };
}

export type NotificationView = ReturnType<typeof serializeNotification>;

export { serializeChatUser };
