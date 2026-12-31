import { env } from '../config/env.js';
import { HttpError } from '../middleware/errorHandler.js';
import {
  BranchModel,
  SubscriptionModel,
  UserModel,
  type MemberDocument,
  type SubscriptionDocument,
} from '../models/index.js';

/**
 * Centralised attendance eligibility rules.
 *
 * A member may check in only when:
 * - their member profile is `active`;
 * - their sign-in account is enabled;
 * - they hold a subscription that is `active`, or expired no longer than the configured grace
 *   window; and
 * - when a branch is supplied, that subscription belongs to the same branch.
 *
 * The checks are intentionally shared by QR issue, self check-in, scan and manual marking so no
 * path can bypass membership rules.
 */
export async function assertMemberEligibleForAttendance(
  member: MemberDocument,
  branchId?: string,
): Promise<SubscriptionDocument> {
  if (member.status !== 'active') {
    throw new HttpError(
      403,
      'This membership is not active. Contact the gym front desk.',
      'MEMBER_NOT_ACTIVE',
    );
  }

  const user = await UserModel.findById(member.user);
  if (!user || !user.isActive) {
    throw new HttpError(
      403,
      'This sign-in account is disabled. Contact the gym front desk.',
      'MEMBER_ACCOUNT_DISABLED',
    );
  }

  const now = new Date();
  const graceMs = env.ATTENDANCE_GRACE_HOURS * 3_600_000;
  const subscription = await SubscriptionModel.findOne({
    member: member._id,
    status: { $in: ['active', 'expired'] },
    endDate: { $gte: new Date(now.getTime() - graceMs) },
  }).sort({ endDate: -1 });

  if (!subscription) {
    throw new HttpError(
      403,
      'An active membership plan is required to check in.',
      'SUBSCRIPTION_REQUIRED',
    );
  }

  if (branchId) {
    const branch = await BranchModel.findById(branchId);
    if (!branch || !branch.isActive) {
      throw new HttpError(
        403,
        'This branch is not currently accepting attendance.',
        'BRANCH_UNAVAILABLE',
      );
    }

    if (String(subscription.branch) !== branchId) {
      throw new HttpError(
        403,
        'This membership is not valid at the selected branch.',
        'BRANCH_NOT_ELIGIBLE',
      );
    }
  }

  return subscription;
}
