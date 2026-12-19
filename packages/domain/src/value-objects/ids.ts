import { validationError, type ValidationError } from '../errors/domain-error';
import { err, ok, type Result } from '../result';

export type BrandedId<TBrand extends string> = string & { readonly __brand: TBrand };

export type UserId = BrandedId<'UserId'>;
export type ProjectId = BrandedId<'ProjectId'>;
export type PhaseId = BrandedId<'PhaseId'>;
export type SubphaseId = BrandedId<'SubphaseId'>;
export type ClaimId = BrandedId<'ClaimId'>;
export type GiftId = BrandedId<'GiftId'>;
export type LedgerEntryId = BrandedId<'LedgerEntryId'>;

type EntityIdBrand =
  'UserId' | 'ProjectId' | 'PhaseId' | 'SubphaseId' | 'ClaimId' | 'GiftId' | 'LedgerEntryId';

const ENTITY_ID_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9A-HJKMNP-TV-Z]{26})$/i;

function parseBrandedId<TBrand extends EntityIdBrand>(
  value: string,
  field: string,
): Result<BrandedId<TBrand>, ValidationError> {
  if (!ENTITY_ID_PATTERN.test(value)) {
    return err(validationError(field, 'Expected a UUID or ULID identifier'));
  }
  return ok(value as BrandedId<TBrand>);
}

export function isValidEntityId(value: string): boolean {
  return ENTITY_ID_PATTERN.test(value);
}

export function parseUserId(value: string): Result<UserId, ValidationError> {
  return parseBrandedId<'UserId'>(value, 'userId');
}

export function parseProjectId(value: string): Result<ProjectId, ValidationError> {
  return parseBrandedId<'ProjectId'>(value, 'projectId');
}

export function parsePhaseId(value: string): Result<PhaseId, ValidationError> {
  return parseBrandedId<'PhaseId'>(value, 'phaseId');
}

export function parseSubphaseId(value: string): Result<SubphaseId, ValidationError> {
  return parseBrandedId<'SubphaseId'>(value, 'subphaseId');
}

export function parseClaimId(value: string): Result<ClaimId, ValidationError> {
  return parseBrandedId<'ClaimId'>(value, 'claimId');
}

export function parseGiftId(value: string): Result<GiftId, ValidationError> {
  return parseBrandedId<'GiftId'>(value, 'giftId');
}

export function parseLedgerEntryId(value: string): Result<LedgerEntryId, ValidationError> {
  return parseBrandedId<'LedgerEntryId'>(value, 'ledgerEntryId');
}
