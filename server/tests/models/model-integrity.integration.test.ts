import type { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BranchModel,
  GymSettingsModel,
  MemberModel,
  TrainerProfileModel,
  UserModel,
} from '../../src/models/index.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from '../support/mongo.js';

let mongo: MongoMemoryServer;

beforeAll(async () => {
  mongo = await startTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase(mongo);
});

const validBranch = {
  name: 'Bhopal Central',
  slug: 'bhopal-central',
  addressLine1: '12 Fitness Road',
  city: 'Bhopal',
  state: 'Madhya Pradesh',
  pincode: '462001',
};

describe('model integrity on an isolated MongoDB', () => {
  it('enforces normalized, unique user emails and unique non-empty phones', async () => {
    const user = await UserModel.create({
      fullName: 'First Member',
      email: 'first@example.com',
      phone: '+919876543210',
    });

    const object = user.toObject() as { createdAt?: Date; updatedAt?: Date };
    expect(object.createdAt).toBeInstanceOf(Date);
    expect(object.updatedAt).toBeInstanceOf(Date);

    await expect(
      UserModel.create({
        fullName: 'Duplicate Member',
        email: ' FIRST@Example.COM ',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    await expect(
      UserModel.create({
        fullName: 'Duplicate Phone',
        email: 'second@example.com',
        phone: '+919876543210',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    await UserModel.create({ fullName: 'No Phone One', email: 'one@example.com' });
    await UserModel.create({ fullName: 'No Phone Two', email: 'two@example.com' });
  });

  it('enforces unique branch slugs', async () => {
    await BranchModel.create(validBranch);

    await expect(
      BranchModel.create({
        ...validBranch,
        name: 'Another Bhopal Branch',
        slug: 'BHOPAL-CENTRAL',
      }),
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('enforces one trainer profile per user and populates user and branch references', async () => {
    const user = await UserModel.create({
      fullName: 'Coach One',
      email: 'coach@example.com',
      role: 'trainer',
    });
    const branch = await BranchModel.create(validBranch);

    const profile = await TrainerProfileModel.create({
      user: user._id,
      branches: [branch._id],
      specializations: ['Strength'],
      experienceYears: 5,
    });

    await expect(
      TrainerProfileModel.create({ user: user._id, branches: [] }),
    ).rejects.toMatchObject({ code: 11000 });

    const populated = await TrainerProfileModel.findById(profile._id)
      .populate<{
        user: { fullName: string };
        branches: Array<{ name: string }>;
      }>('user branches')
      .orFail();

    expect(populated.user.fullName).toBe('Coach One');
    expect(populated.branches[0]?.name).toBe('Bhopal Central');
  });

  it('enforces one member profile per user and a unique member code', async () => {
    const branch = await BranchModel.create(validBranch);
    const firstUser = await UserModel.create({
      fullName: 'Member One',
      email: 'member-one@example.com',
    });
    const secondUser = await UserModel.create({
      fullName: 'Member Two',
      email: 'member-two@example.com',
    });

    const member = await MemberModel.create({
      user: firstUser._id,
      branch: branch._id,
      memberCode: 'JHF0001',
      goal: 'gain_muscle',
    });

    await expect(
      MemberModel.create({
        user: firstUser._id,
        branch: branch._id,
        memberCode: 'JHF0002',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    await expect(
      MemberModel.create({
        user: secondUser._id,
        branch: branch._id,
        memberCode: 'JHF0001',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    const populated = await MemberModel.findById(member._id)
      .populate<{
        user: { fullName: string };
        branch: { slug: string };
      }>('user branch')
      .orFail();

    expect(populated.user.fullName).toBe('Member One');
    expect(populated.branch.slug).toBe('bhopal-central');
  });

  it('allows exactly one GymSettings singleton document', async () => {
    const settings = await GymSettingsModel.create({});
    expect(settings.singletonKey).toBe('default');

    await expect(GymSettingsModel.create({})).rejects.toMatchObject({ code: 11000 });
  });
});
