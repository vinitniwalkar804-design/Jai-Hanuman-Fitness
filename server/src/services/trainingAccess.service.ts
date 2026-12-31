import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  MemberModel,
  SubscriptionModel,
  TrainerProfileModel,
  UserModel,
  type BranchDocument,
  type MemberDocument,
  type SubscriptionDocument,
  type TrainerProfileDocument,
  type UserDocument,
  type UserRole,
} from '../models/index.js';
import { WEEK_DAYS, type WeekDay } from '../models/shared/weekly-hours.schema.js';
import { parseDateKey, startOfIstDay } from '../utils/date.util.js';

export interface TrainingActor {
  userId: string;
  role: UserRole;
}

export function isAdminActor(actor: TrainingActor): boolean {
  return actor.role === 'admin';
}

export function isTrainerActor(actor: TrainingActor): boolean {
  return actor.role === 'trainer';
}

export function isMemberActor(actor: TrainingActor): boolean {
  return actor.role === 'member';
}

export function requireStaffActor(actor: TrainingActor): void {
  if (!isAdminActor(actor) && !isTrainerActor(actor)) {
    throw new HttpError(403, 'You do not have permission to manage training.', 'FORBIDDEN');
  }
}

export function minuteToTime(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function timeToMinute(value: string): number {
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3, 5));
  return hours * 60 + minutes;
}

export function getWeekdayForDateKey(dateKey: string): WeekDay {
  const parsed = parseDateKey(dateKey);
  if (!parsed) {
    throw new HttpError(400, 'dateKey must be a valid YYYY-MM-DD date.', 'INVALID_DATE_KEY');
  }
  const utcDay = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
  return WEEK_DAYS[(utcDay + 6) % 7] as WeekDay;
}

export function sessionInstant(dateKey: string, minute: number): Date {
  return new Date(startOfIstDay(dateKey).getTime() + minute * 60_000);
}

export async function getTrainerByUser(userId: string): Promise<TrainerProfileDocument> {
  const profile = await TrainerProfileModel.findOne({ user: userId });
  if (!profile) {
    throw new HttpError(
      403,
      'A trainer profile is required for this action.',
      'TRAINER_PROFILE_REQUIRED',
    );
  }
  return profile;
}

export async function getMemberByUser(userId: string): Promise<MemberDocument> {
  const member = await MemberModel.findOne({ user: userId });
  if (!member) {
    throw new HttpError(
      403,
      'A member profile is required for this action.',
      'MEMBER_PROFILE_REQUIRED',
    );
  }
  return member;
}

export async function loadActiveTrainer(trainerId: string): Promise<{
  profile: TrainerProfileDocument;
  user: UserDocument;
  branches: BranchDocument[];
}> {
  const profile = await TrainerProfileModel.findById(trainerId);
  if (!profile) {
    throw new HttpError(404, 'Trainer profile not found.', 'TRAINER_NOT_FOUND');
  }
  if (!profile.isActive) {
    throw new HttpError(409, 'This trainer profile is inactive.', 'TRAINER_INACTIVE');
  }

  const [user, branches] = await Promise.all([
    UserModel.findById(profile.user),
    BranchModel.find({ _id: { $in: profile.branches } }),
  ]);
  if (!user || !user.isActive || !user.isEmailVerified) {
    throw new HttpError(409, 'The trainer account is not available.', 'TRAINER_USER_INELIGIBLE');
  }

  const activeBranches = branches.filter((branch) => branch.isActive);
  if (activeBranches.length === 0) {
    throw new HttpError(
      409,
      'This trainer is not assigned to an active branch.',
      'TRAINER_NO_ACTIVE_BRANCH',
    );
  }

  return { profile, user, branches: activeBranches };
}

export async function assertTrainerBranchAccess(
  profile: TrainerProfileDocument,
  branchId: string,
): Promise<BranchDocument> {
  const branchIds = profile.branches.map((id) => id.toString());
  if (!branchIds.includes(branchId)) {
    throw new HttpError(
      403,
      'This trainer is not assigned to the selected branch.',
      'TRAINER_BRANCH_NOT_ALLOWED',
    );
  }

  const branch = await BranchModel.findById(branchId);
  if (!branch || !branch.isActive) {
    throw new HttpError(409, 'The selected branch is not active.', 'BRANCH_UNAVAILABLE');
  }
  return branch;
}

export async function assertTrainerActorAccess(
  actor: TrainingActor,
  trainerId: string,
): Promise<TrainerProfileDocument> {
  if (isTrainerActor(actor)) {
    const ownProfile = await getTrainerByUser(actor.userId);
    if (ownProfile._id.toString() !== trainerId) {
      throw new HttpError(403, 'Trainers may only access their own schedule.', 'FORBIDDEN');
    }
    return ownProfile;
  }
  if (!isAdminActor(actor)) {
    throw new HttpError(
      403,
      'You do not have permission to manage trainer schedules.',
      'FORBIDDEN',
    );
  }

  const profile = await TrainerProfileModel.findById(trainerId);
  if (!profile) {
    throw new HttpError(404, 'Trainer profile not found.', 'TRAINER_NOT_FOUND');
  }
  return profile;
}

export async function assertMemberActorAccess(
  actor: TrainingActor,
  memberId: string,
): Promise<MemberDocument> {
  if (isMemberActor(actor)) {
    const ownMember = await getMemberByUser(actor.userId);
    if (ownMember._id.toString() !== memberId) {
      throw new HttpError(403, 'Members may only access their own training records.', 'FORBIDDEN');
    }
    return ownMember;
  }
  if (!isAdminActor(actor) && !isTrainerActor(actor)) {
    throw new HttpError(403, 'You do not have permission to access training records.', 'FORBIDDEN');
  }

  const member = await MemberModel.findById(memberId);
  if (!member) {
    throw new HttpError(404, 'Member not found.', 'MEMBER_NOT_FOUND');
  }
  return member;
}

export async function loadEligibleMember(
  memberId: string,
  branchId: string,
): Promise<{
  member: MemberDocument;
  user: UserDocument;
  subscription: SubscriptionDocument;
  branch: BranchDocument;
}> {
  const member = await MemberModel.findById(memberId);
  if (!member) {
    throw new HttpError(404, 'Member not found.', 'MEMBER_NOT_FOUND');
  }
  if (member.status !== 'active') {
    throw new HttpError(409, 'This membership is not active.', 'MEMBER_NOT_ACTIVE');
  }

  const [user, branch, subscription] = await Promise.all([
    UserModel.findById(member.user),
    BranchModel.findById(branchId),
    SubscriptionModel.findOne({
      member: member._id,
      status: 'active',
      endDate: { $gte: new Date() },
    }).sort({ endDate: -1 }),
  ]);

  if (!user || !user.isActive) {
    throw new HttpError(409, 'The member account is not active.', 'MEMBER_ACCOUNT_INACTIVE');
  }
  if (!branch || !branch.isActive) {
    throw new HttpError(409, 'The selected branch is not active.', 'BRANCH_UNAVAILABLE');
  }
  if (member.branch.toString() !== branchId) {
    throw new HttpError(
      403,
      'The member profile belongs to a different branch.',
      'MEMBER_BRANCH_MISMATCH',
    );
  }
  if (!subscription) {
    throw new HttpError(
      409,
      'An active subscription is required for training.',
      'SUBSCRIPTION_REQUIRED',
    );
  }
  if (subscription.branch.toString() !== branchId) {
    throw new HttpError(
      403,
      'The active subscription is not valid at the selected branch.',
      'SUBSCRIPTION_BRANCH_MISMATCH',
    );
  }

  return { member, user, subscription, branch };
}
