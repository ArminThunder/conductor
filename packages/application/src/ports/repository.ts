import type { Result } from '../result';
import type { ApplicationError } from '../errors';
import type { Page, PageRequest } from '../dto/pagination';

/**
 * Common CRUD + optimistic-concurrency contract implemented by mutable aggregate repositories.
 * Implementations return `not_found` on missing rows, `conflict` on duplicate unique keys or
 * version mismatches, and paginate deterministically by ascending id.
 */
export interface MutableRepository<TEntity, TId> {
  findById(id: TId): Promise<Result<TEntity | null, ApplicationError>>;
  create(entity: TEntity): Promise<Result<TEntity, ApplicationError>>;
  update(entity: TEntity): Promise<Result<TEntity, ApplicationError>>;
  delete(id: TId): Promise<Result<void, ApplicationError>>;
  list(page?: PageRequest): Promise<Result<Page<TEntity>, ApplicationError>>;
}
