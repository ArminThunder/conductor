import { z } from 'zod';

import { ApiErrorSchema } from './error';
import { DomainEventEnvelopeSchema } from './event';
import { GiftSchema } from './gift';
import { SparkLedgerEntrySchema, XpLedgerEntrySchema } from './ledger';
import { PageMetaSchema, PageQuerySchema } from './pagination';
import { ClaimSchema } from './claim';
import { PhaseSchema } from './phase';
import { ProjectSchema } from './project';
import { SubphaseSchema } from './subphase';
import { UserSchema } from './user';

export interface OpenApiRoute {
  readonly method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  readonly path: string;
  readonly operationId: string;
  readonly summary: string;
  readonly tags?: readonly string[];
  readonly responseSchema?: string;
}

export interface OpenApiDocument {
  readonly openapi: '3.1.0';
  readonly info: { readonly title: string; readonly version: string };
  readonly paths: Record<string, Record<string, unknown>>;
  readonly components: { readonly schemas: Record<string, unknown> };
}

const REGISTERED_SCHEMAS = {
  User: UserSchema,
  Project: ProjectSchema,
  Phase: PhaseSchema,
  Subphase: SubphaseSchema,
  Claim: ClaimSchema,
  Gift: GiftSchema,
  XpLedgerEntry: XpLedgerEntrySchema,
  SparkLedgerEntry: SparkLedgerEntrySchema,
  DomainEventEnvelope: DomainEventEnvelopeSchema,
  ApiError: ApiErrorSchema,
  PageQuery: PageQuerySchema,
  PageMeta: PageMetaSchema,
} as const;

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const generated = z.toJSONSchema(schema, { target: 'draft-2020-12' }) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(generated).filter(([key]) => key !== '$schema'));
}

export function registeredJsonSchemas(): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(REGISTERED_SCHEMAS).map(([name, schema]) => [name, toJsonSchema(schema)]),
  );
}

function buildResponse(responseSchema?: string): Record<string, unknown> {
  if (!responseSchema) return { '200': { description: 'Success' } };
  return {
    '200': {
      description: 'Success',
      content: {
        'application/json': {
          schema: { $ref: `#/components/schemas/${responseSchema}` },
        },
      },
    },
  };
}

function buildOperation(route: OpenApiRoute): Record<string, unknown> {
  return {
    operationId: route.operationId,
    summary: route.summary,
    ...(route.tags ? { tags: route.tags } : {}),
    responses: buildResponse(route.responseSchema),
  };
}

function buildPaths(routes: readonly OpenApiRoute[]): Record<string, Record<string, unknown>> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const route of routes) {
    const pathItem = paths[route.path] ?? {};
    pathItem[route.method] = buildOperation(route);
    paths[route.path] = pathItem;
  }
  return paths;
}

export function generateOpenApi(routes: readonly OpenApiRoute[] = []): OpenApiDocument {
  return {
    openapi: '3.1.0',
    info: { title: 'Conductor API', version: '0.1.0' },
    paths: buildPaths(routes),
    components: { schemas: registeredJsonSchemas() },
  };
}
