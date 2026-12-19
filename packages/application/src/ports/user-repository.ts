import type { Email, User, UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { MutableRepository } from './repository';

export interface UserRepository extends MutableRepository<User, UserId> {
  findByEmail(email: Email): Promise<Result<User | null, ApplicationError>>;
}
