import type { Types } from 'mongoose';
import {
  BranchModel,
  MemberModel,
  TrainerProfileModel,
  UserModel,
  type BranchDocument,
  type MemberDocument,
  type TrainerProfileDocument,
  type UserDocument,
} from '../models/index.js';

export interface TrainingRelationRefs {
  member: Types.ObjectId;
  trainer: Types.ObjectId;
  branch: Types.ObjectId;
}

export interface TrainingRelations {
  members: Map<string, MemberDocument>;
  memberUsers: Map<string, UserDocument>;
  trainers: Map<string, TrainerProfileDocument>;
  trainerUsers: Map<string, UserDocument>;
  branches: Map<string, BranchDocument>;
}

export async function loadTrainingRelations(
  items: TrainingRelationRefs[],
): Promise<TrainingRelations> {
  const memberIds = [...new Set(items.map((item) => item.member.toString()))];
  const trainerIds = [...new Set(items.map((item) => item.trainer.toString()))];
  const branchIds = [...new Set(items.map((item) => item.branch.toString()))];

  const [members, trainers, branches] = await Promise.all([
    MemberModel.find({ _id: { $in: memberIds } }),
    TrainerProfileModel.find({ _id: { $in: trainerIds } }),
    BranchModel.find({ _id: { $in: branchIds } }),
  ]);

  const userIds = [
    ...new Set([
      ...members.map((member) => member.user.toString()),
      ...trainers.map((trainer) => trainer.user.toString()),
    ]),
  ];
  const users = await UserModel.find({ _id: { $in: userIds } });

  return {
    members: new Map(members.map((member) => [member._id.toString(), member])),
    memberUsers: new Map(users.map((user) => [user._id.toString(), user])),
    trainers: new Map(trainers.map((trainer) => [trainer._id.toString(), trainer])),
    trainerUsers: new Map(users.map((user) => [user._id.toString(), user])),
    branches: new Map(branches.map((branch) => [branch._id.toString(), branch])),
  };
}

export function relationsFor(item: TrainingRelationRefs, relations: TrainingRelations) {
  const member = relations.members.get(item.member.toString());
  const trainer = relations.trainers.get(item.trainer.toString());
  return {
    member,
    memberUser: member ? relations.memberUsers.get(member.user.toString()) : undefined,
    trainer,
    trainerUser: trainer ? relations.trainerUsers.get(trainer.user.toString()) : undefined,
    branch: relations.branches.get(item.branch.toString()),
  };
}
