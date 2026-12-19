import type { UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';

export interface Notification {
  readonly recipientId: UserId;
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  readonly data: Readonly<Record<string, string>>;
  readonly createdAt: string;
}

export interface NotifierPort {
  send(notification: Notification): Promise<Result<void, ApplicationError>>;
}
