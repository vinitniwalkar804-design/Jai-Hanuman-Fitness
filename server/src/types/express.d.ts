import type { UserRole } from '../models/user.model.js';
import type { UserDocument } from '../models/user.model.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: UserDocument;
      auth?: {
        userId: string;
        role: UserRole;
      };
      requestId?: string;
      validatedQuery?: unknown;
      validatedParams?: unknown;
    }
  }
}

export {};
