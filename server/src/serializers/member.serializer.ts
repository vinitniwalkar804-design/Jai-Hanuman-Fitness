import type { BranchDocument } from '../models/branch.model.js';
import type { MemberDocument } from '../models/member.model.js';
import type { UserDocument } from '../models/user.model.js';
import { serializeBranchSummary } from './catalog.serializer.js';

function emergencyContactView(member: MemberDocument) {
  const contact = member.emergencyContact;
  if (!contact) {
    return null;
  }

  const view = {
    name: contact.name ?? null,
    relationship: contact.relationship ?? null,
    phone: contact.phone ?? null,
  };

  return view.name || view.relationship || view.phone ? view : null;
}

export function serializeMember(
  member: MemberDocument,
  user: UserDocument | undefined,
  branch: BranchDocument | undefined,
) {
  return {
    id: member._id.toString(),
    memberCode: member.memberCode,
    user: user
      ? {
          id: user._id.toString(),
          fullName: user.fullName,
          email: user.email,
          phone: user.phone ?? null,
          role: user.role,
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        }
      : null,
    branch: branch ? serializeBranchSummary(branch) : null,
    status: member.status,
    joiningDate: member.joiningDate?.toISOString() ?? null,
    dateOfBirth: member.dateOfBirth?.toISOString() ?? null,
    gender: member.gender ?? null,
    heightCm: member.heightCm ?? null,
    weightKg: member.weightKg ?? null,
    goal: member.goal ?? null,
    bloodGroup: member.bloodGroup ?? null,
    emergencyContact: emergencyContactView(member),
    medicalNotes: member.medicalNotes ?? null,
    createdAt: member.createdAt.toISOString(),
    updatedAt: member.updatedAt.toISOString(),
  };
}
