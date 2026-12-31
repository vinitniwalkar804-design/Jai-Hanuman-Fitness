import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

/**
 * Password policy shared by registration and password reset.
 *
 * The maximum is 72 characters because bcrypt ignores bytes past that boundary; accepting a
 * longer password would silently make trailing characters irrelevant.
 */
export function isStrongPassword(value: string): boolean {
  return (
    value.length >= PASSWORD_MIN_LENGTH &&
    value.length <= PASSWORD_MAX_LENGTH &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value) &&
    !/\s/.test(value)
  );
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_SALT_ROUNDS);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

let dummyHash: Promise<string> | undefined;

/**
 * Performs a bcrypt comparison for unknown accounts so login timing does not reveal whether an
 * email exists. The hash is generated lazily once per process.
 */
export async function runDummyPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('jai-hanuman-dummy-password');
  await verifyPassword(password, await dummyHash);
}
