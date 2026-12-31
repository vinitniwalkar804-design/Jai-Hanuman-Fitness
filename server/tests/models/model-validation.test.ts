import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  BranchModel,
  GymSettingsModel,
  MemberModel,
  TrainerProfileModel,
  UserModel,
} from '../../src/models/index.js';

type ValidationDoc = { validate: () => Promise<void> };

async function validationErrors(
  document: ValidationDoc,
): Promise<Record<string, unknown> | undefined> {
  try {
    await document.validate();
    return undefined;
  } catch (error) {
    return (error as { errors?: Record<string, unknown> }).errors;
  }
}

describe('User model', () => {
  it('normalizes email and name, and applies safe defaults', async () => {
    const user = new UserModel({
      fullName: '  Test Member  ',
      email: ' TEST.MEMBER@Example.COM ',
    });

    expect(user.fullName).toBe('Test Member');
    expect(user.email).toBe('test.member@example.com');
    expect(user.role).toBe('member');
    expect(user.isActive).toBe(true);
    expect(await validationErrors(user)).toBeUndefined();
  });

  it('never selects the password hash by default', () => {
    expect(UserModel.schema.path('passwordHash')?.options.select).toBe(false);
    expect(UserModel.schema.options.timestamps).toBe(true);
  });

  it('rejects missing identity fields, malformed emails, roles and phone numbers', async () => {
    const errors = await validationErrors(
      new UserModel({ email: 'not-an-email', role: 'owner', phone: '123' }),
    );

    expect(errors?.fullName).toBeDefined();
    expect(errors?.email).toBeDefined();
    expect(errors?.role).toBeDefined();
    expect(errors?.phone).toBeDefined();
  });
});

describe('Branch model', () => {
  const validBranch = {
    name: 'Bhopal Central',
    slug: 'bhopal-central',
    addressLine1: '12 Fitness Road',
    city: 'Bhopal',
    state: 'Madhya Pradesh',
    pincode: '462001',
  };

  it('applies country, active and opening-hours defaults', async () => {
    const branch = new BranchModel(validBranch);

    expect(branch.country).toBe('India');
    expect(branch.isActive).toBe(true);
    expect(branch.openingHours).toEqual([]);
    expect(await validationErrors(branch)).toBeUndefined();
    expect(BranchModel.schema.options.timestamps).toBe(true);
  });

  it('validates the slug, required address fields and opening hours', async () => {
    const invalidBranch = new BranchModel({
      name: 'B',
      slug: 'Not A Slug',
      city: 'Bhopal',
      state: 'MP',
      pincode: '462001',
      openingHours: [
        { day: 'monday', openTime: '6am', closeTime: '22:00' },
        { day: 'monday', openTime: '06:00', closeTime: '22:00' },
      ],
    });

    const errors = await validationErrors(invalidBranch);
    expect(errors?.name).toBeDefined();
    expect(errors?.slug).toBeDefined();
    expect(errors?.addressLine1).toBeDefined();
    expect(errors?.['openingHours.0.openTime']).toBeDefined();
    expect(errors?.openingHours).toBeDefined();
  });
});

describe('TrainerProfile model', () => {
  it('links a user, defaults to no branches and an active profile', async () => {
    const profile = new TrainerProfileModel({ user: new Types.ObjectId() });

    expect(profile.branches).toEqual([]);
    expect(profile.specializations).toEqual([]);
    expect(profile.isActive).toBe(true);
    expect(await validationErrors(profile)).toBeUndefined();
  });

  it('requires a user and validates experience and duplicate branch assignments', async () => {
    const branchId = new Types.ObjectId();
    const profile = new TrainerProfileModel({
      branches: [branchId, branchId],
      experienceYears: 2.5,
    });

    const errors = await validationErrors(profile);
    expect(errors?.user).toBeDefined();
    expect(errors?.branches).toBeDefined();
    expect(errors?.experienceYears).toBeDefined();
  });
});

describe('Member model', () => {
  it('links to identity and a home branch with safe profile defaults', async () => {
    const member = new MemberModel({
      user: new Types.ObjectId(),
      branch: new Types.ObjectId(),
      memberCode: 'jhf0001',
    });

    expect(member.memberCode).toBe('JHF0001');
    expect(member.status).toBe('pending_verification');
    expect(member.joiningDate).toBeInstanceOf(Date);
    expect(await validationErrors(member)).toBeUndefined();
    expect(MemberModel.schema.options.timestamps).toBe(true);
  });

  it('does not store subscription or payment state', () => {
    for (const path of [
      'currentSubscription',
      'plan',
      'planExpiryDate',
      'paymentIds',
      'amountPaid',
    ]) {
      expect(MemberModel.schema.path(path)).toBeUndefined();
    }
  });

  it('validates required references, member code and fitness ranges', async () => {
    const member = new MemberModel({
      memberCode: 'x',
      status: 'expired',
      gender: 'unknown',
      heightCm: 10,
      weightKg: 1_000,
      goal: 'become_famous',
      dateOfBirth: new Date(Date.now() + 86_400_000),
    });

    const errors = await validationErrors(member);
    expect(errors?.user).toBeDefined();
    expect(errors?.branch).toBeDefined();
    expect(errors?.memberCode).toBeDefined();
    expect(errors?.status).toBeDefined();
    expect(errors?.gender).toBeDefined();
    expect(errors?.heightCm).toBeDefined();
    expect(errors?.weightKg).toBeDefined();
    expect(errors?.goal).toBeDefined();
    expect(errors?.dateOfBirth).toBeDefined();
  });
});

describe('GymSettings model', () => {
  it('defines a safe singleton with sensible defaults', async () => {
    const settings = new GymSettingsModel({});

    expect(settings.singletonKey).toBe('default');
    expect(settings.gymName).toBe('Jai Hanuman Fitness');
    expect(settings.attendanceRules?.checkInGraceHours).toBe(2);
    expect(settings.attendanceRules?.maxCheckInsPerDay).toBe(1);
    expect(settings.paymentRules?.currency).toBe('INR');
    expect(await validationErrors(settings)).toBeUndefined();
    expect(GymSettingsModel.schema.options.timestamps).toBe(true);
  });

  it('rejects a non-default singleton key and duplicate business-hour days', async () => {
    const settings = new GymSettingsModel({
      singletonKey: 'second-gym' as 'default',
      businessHours: [
        { day: 'monday', openTime: '06:00', closeTime: '22:00' },
        { day: 'monday', openTime: '08:00', closeTime: '20:00' },
      ],
    });

    const errors = await validationErrors(settings);
    expect(errors?.singletonKey).toBeDefined();
    expect(errors?.businessHours).toBeDefined();
  });
});
