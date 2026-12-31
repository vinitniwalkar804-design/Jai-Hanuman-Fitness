import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import {
  AttendanceModel,
  AuditLogModel,
  BranchModel,
  ConversationModel,
  GymSettingsModel,
  MemberModel,
  MessageModel,
  NotificationModel,
  MembershipPlanModel,
  OtpRecordModel,
  PasswordResetTokenModel,
  PaymentModel,
  PaymentWebhookEventModel,
  QrTokenModel,
  RefreshTokenModel,
  SubscriptionModel,
  TrainerAssignmentModel,
  TrainerAvailabilityModel,
  TrainerProfileModel,
  TrainingSessionModel,
  UserModel,
} from '../../src/models/index.js';

const TEST_DATABASE_NAME = 'jai_hanuman_fitness_test';
const TEST_MONGODB_VERSION = '8.2.6';
const TEST_MONGODB_DOWNLOAD_DIR = path.resolve('.cache/mongodb-binaries');

/**
 * Starts an isolated in-memory MongoDB instance and connects every model to it.
 * Tests must always use this helper rather than MONGODB_URI from the environment.
 */
export async function startTestDatabase(): Promise<MongoMemoryServer> {
  const mongo = await MongoMemoryServer.create({
    binary: {
      version: TEST_MONGODB_VERSION,
      downloadDir: TEST_MONGODB_DOWNLOAD_DIR,
    },
    instance: { dbName: TEST_DATABASE_NAME },
  });

  await connectDatabase({
    uri: mongo.getUri(),
    databaseName: TEST_DATABASE_NAME,
    serverSelectionTimeoutMS: 5_000,
  });

  await Promise.all([
    UserModel.init(),
    BranchModel.init(),
    ConversationModel.init(),
    MessageModel.init(),
    NotificationModel.init(),
    TrainerProfileModel.init(),
    TrainerAvailabilityModel.init(),
    TrainerAssignmentModel.init(),
    TrainingSessionModel.init(),
    MemberModel.init(),
    MembershipPlanModel.init(),
    GymSettingsModel.init(),
    RefreshTokenModel.init(),
    OtpRecordModel.init(),
    PasswordResetTokenModel.init(),
    AuditLogModel.init(),
    SubscriptionModel.init(),
    PaymentModel.init(),
    PaymentWebhookEventModel.init(),
    AttendanceModel.init(),
    QrTokenModel.init(),
  ]);

  return mongo;
}

export async function stopTestDatabase(mongo: MongoMemoryServer): Promise<void> {
  await disconnectDatabase();
  await mongo.stop();
}

export async function clearTestDatabase(): Promise<void> {
  await Promise.all(
    Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})),
  );
}
