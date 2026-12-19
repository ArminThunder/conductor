import type { UserId } from '@conductor/domain';

import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';

export interface PasswordHasherPort {
  hash(password: string): Promise<Result<string, ApplicationError>>;
  verify(password: string, encodedHash: string): Promise<Result<boolean, ApplicationError>>;
  needsRehash(encodedHash: string): boolean;
}

export interface SessionRecord {
  readonly id: string;
  readonly userId: UserId;
  readonly tokenHash: string;
  readonly csrfTokenHash: string;
  readonly createdAt: string;
  readonly lastAccessedAt: string;
  readonly expiresAt: string;
  readonly revokedAt?: string;
  readonly version: number;
}

export interface SessionRepository {
  create(session: SessionRecord): Promise<Result<SessionRecord, ApplicationError>>;
  findById(id: string): Promise<Result<SessionRecord | null, ApplicationError>>;
  findByTokenHash(tokenHash: string): Promise<Result<SessionRecord | null, ApplicationError>>;
  update(session: SessionRecord): Promise<Result<SessionRecord, ApplicationError>>;
  listByUser(userId: UserId, page?: PageRequest): Promise<Result<Page<SessionRecord>, ApplicationError>>;
}

export const ACCESS_TOKEN_SCOPES = [
  'phases:read',
  'phases:claim',
  'phases:progress',
  'profile:read',
] as const;

export type AccessTokenScope = (typeof ACCESS_TOKEN_SCOPES)[number];

export type AccessTokenKind = 'access' | 'refresh' | 'personal';

export interface AccessTokenRecord {
  readonly id: string;
  readonly userId: UserId;
  readonly tokenHash: string;
  readonly prefix: string;
  readonly scopes: readonly AccessTokenScope[];
  readonly kind: AccessTokenKind;
  readonly createdAt: string;
  readonly expiresAt?: string;
  readonly lastUsedAt?: string;
  readonly revokedAt?: string;
  readonly replacedById?: string;
  readonly version: number;
}

export interface AccessTokenRepository {
  create(token: AccessTokenRecord): Promise<Result<AccessTokenRecord, ApplicationError>>;
  findById(id: string): Promise<Result<AccessTokenRecord | null, ApplicationError>>;
  findByTokenHash(tokenHash: string): Promise<Result<AccessTokenRecord | null, ApplicationError>>;
  update(token: AccessTokenRecord): Promise<Result<AccessTokenRecord, ApplicationError>>;
  listByUser(userId: UserId, page?: PageRequest): Promise<Result<Page<AccessTokenRecord>, ApplicationError>>;
}

export interface OAuthAuthorizationRequest {
  readonly redirectUri: string;
  readonly state: string;
  readonly codeChallenge?: string;
}

export interface OAuthAuthorizationStart {
  readonly url: string;
  readonly state: string;
}

export interface OAuthTokenSet {
  readonly accessToken: string;
  readonly refreshToken?: string;
  readonly expiresAt?: string;
  readonly scopes: readonly string[];
}

export interface OAuthProfile {
  readonly provider: 'github';
  readonly providerAccountId: string;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly login: string;
  readonly displayName?: string;
}

export interface OAuthProviderPort {
  buildAuthorizationUrl(
    request: OAuthAuthorizationRequest,
  ): Promise<Result<OAuthAuthorizationStart, ApplicationError>>;
  exchangeCode(input: {
    readonly code: string;
    readonly redirectUri: string;
    readonly codeVerifier?: string;
  }): Promise<Result<OAuthTokenSet, ApplicationError>>;
  fetchProfile(accessToken: string): Promise<Result<OAuthProfile, ApplicationError>>;
}
