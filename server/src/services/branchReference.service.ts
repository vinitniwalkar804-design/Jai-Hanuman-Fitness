import { HttpError } from '../middleware/errorHandler.js';
import { BranchModel } from '../models/index.js';

/** Ensures every branch assigned to a plan or trainer exists and can accept new assignments. */
export async function assertActiveBranches(branchIds: string[]): Promise<void> {
  if (branchIds.length === 0) {
    return;
  }

  const branches = await BranchModel.find({ _id: { $in: branchIds } }).select('_id isActive');
  const found = new Set(branches.map((branch) => branch._id.toString()));
  const missing = branchIds.filter((id) => !found.has(id));

  if (missing.length > 0) {
    throw new HttpError(400, 'One or more selected branches do not exist.', 'BRANCH_NOT_FOUND', {
      branchIds: missing,
    });
  }

  const inactive = branches
    .filter((branch) => !branch.isActive)
    .map((branch) => branch._id.toString());
  if (inactive.length > 0) {
    throw new HttpError(400, 'One or more selected branches are inactive.', 'BRANCH_INACTIVE', {
      branchIds: inactive,
    });
  }
}
