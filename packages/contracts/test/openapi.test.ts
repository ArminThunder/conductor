import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { generateOpenApi, registeredJsonSchemas } from '../src/openapi';

describe('OpenAPI source', () => {
  it('registers every shared contract component', () => {
    const schemas = registeredJsonSchemas();
    expect(Object.keys(schemas)).toEqual([
      'User',
      'Project',
      'Phase',
      'Subphase',
      'Claim',
      'Gift',
      'XpLedgerEntry',
      'SparkLedgerEntry',
      'DomainEventEnvelope',
      'ApiError',
      'PageQuery',
      'PageMeta',
    ]);
    expect(schemas.User).toMatchObject({ type: 'object', additionalProperties: false });
    expect(schemas.DomainEventEnvelope).toBeDefined();
  });

  it('generates a reproducible OpenAPI 3.1 document', () => {
    expect(generateOpenApi()).toEqual(generateOpenApi());
    expect(generateOpenApi()).toMatchSnapshot();
    expect(registeredJsonSchemas()).toMatchSnapshot();
  });

  it('derives paths from route metadata', () => {
    const document = generateOpenApi([
      {
        method: 'get',
        path: '/api/v1/projects/{id}',
        operationId: 'getProject',
        summary: 'Get a project',
        tags: ['projects'],
        responseSchema: 'Project',
      },
      {
        method: 'post',
        path: '/api/v1/projects/{id}/publish',
        operationId: 'publishProject',
        summary: 'Publish project phases',
      },
    ]);

    expect(document.paths['/api/v1/projects/{id}']?.get).toEqual({
      operationId: 'getProject',
      summary: 'Get a project',
      tags: ['projects'],
      responses: {
        '200': {
          description: 'Success',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Project' },
            },
          },
        },
      },
    });
    expect(document.paths['/api/v1/projects/{id}/publish']?.post).toEqual({
      operationId: 'publishProject',
      summary: 'Publish project phases',
      responses: { '200': { description: 'Success' } },
    });
  });

  it('keeps the committed openapi.json artifact in sync', () => {
    const committed = readFileSync(resolve(import.meta.dirname, '../openapi.json'), 'utf8').replace(
      /\r\n/g,
      '\n',
    );
    expect(committed).toBe(`${JSON.stringify(generateOpenApi(), null, 2)}\n`);
  });
});
