#!/usr/bin/env node
// Generates a Postman collection from the running API's OpenAPI document.
//   node infrastructure/scripts/postman.mjs [http://localhost:4000]  -> docs/postman/EduSphere.postman_collection.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.argv[2] ?? process.env.API_PUBLIC_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const res = await fetch(`${base}/api/docs-json`);
if (!res.ok) { console.error(`Could not read ${base}/api/docs-json (${res.status}). Is the API running?`); process.exit(1); }
const spec = await res.json();

const example = (schema, depth = 0) => {
  if (!schema || depth > 4) return undefined;
  if (schema.$ref) return example(spec.components?.schemas?.[schema.$ref.split('/').pop()], depth + 1);
  if (schema.example !== undefined) return schema.example;
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, example(v, depth + 1)]));
    case 'array': return [example(schema.items, depth + 1)].filter((x) => x !== undefined);
    case 'integer': case 'number': return 0;
    case 'boolean': return false;
    case 'string': return schema.format === 'uuid' ? '00000000-0000-0000-0000-000000000000' : schema.format === 'date' ? '2026-01-01' : schema.format === 'date-time' ? '2026-01-01T09:00:00+05:00' : '';
    default: return undefined;
  }
};

const folders = new Map();
for (const [path, ops] of Object.entries(spec.paths ?? {})) {
  for (const [method, op] of Object.entries(ops)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    const tag = op.tags?.[0] ?? 'Other';
    const pmPath = path.replace(/^\//, '').replace(/\{(\w+)\}/g, ':$1');
    const query = (op.parameters ?? []).filter((p) => p.in === 'query').map((p) => ({ key: p.name, value: '', disabled: !p.required, description: p.description }));
    const vars = (op.parameters ?? []).filter((p) => p.in === 'path').map((p) => ({ key: p.name, value: '' }));
    const bodySchema = op.requestBody?.content?.['application/json']?.schema;
    const item = {
      name: op.summary || `${method.toUpperCase()} /${pmPath}`,
      request: {
        method: method.toUpperCase(),
        header: [{ key: 'Content-Type', value: 'application/json' }],
        url: { raw: `{{baseUrl}}/${pmPath}`, host: ['{{baseUrl}}'], path: pmPath.split('/'), query, variable: vars },
        ...(bodySchema ? { body: { mode: 'raw', raw: JSON.stringify(example(bodySchema) ?? {}, null, 2), options: { raw: { language: 'json' } } } } : {}),
        description: op.description,
      },
    };
    if (!folders.has(tag)) folders.set(tag, []);
    folders.get(tag).push(item);
  }
}

const collection = {
  info: {
    name: 'EduSphere API',
    description: 'Generated from the OpenAPI document. 1) Run "Auth / Sign in" (sends X-Token-Delivery: body) – its test script stores the access token. 2) Other requests use it as a Bearer token, so no CSRF header is needed. Never store real passwords in a shared collection.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [{ key: 'baseUrl', value: base }, { key: 'accessToken', value: '' }],
  auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{accessToken}}', type: 'string' }] },
  item: [
    {
      name: 'Auth / Sign in',
      event: [{ listen: 'test', script: { type: 'text/javascript', exec: ['const d = pm.response.json().data;', 'if (d && d.accessToken) pm.collectionVariables.set("accessToken", d.accessToken);'] } }],
      request: {
        auth: { type: 'noauth' }, method: 'POST',
        header: [{ key: 'Content-Type', value: 'application/json' }, { key: 'X-Token-Delivery', value: 'body' }],
        url: { raw: '{{baseUrl}}/api/v1/auth/login', host: ['{{baseUrl}}'], path: ['api', 'v1', 'auth', 'login'] },
        body: { mode: 'raw', raw: JSON.stringify({ email: '{{username}}', password: '{{password}}' }, null, 2), options: { raw: { language: 'json' } } },
      },
    },
    ...[...folders.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, item]) => ({ name, item })),
  ],
};
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'postman', 'EduSphere.postman_collection.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(collection, null, 2));
console.log(`Wrote ${out}: ${[...folders.values()].reduce((n, f) => n + f.length, 0)} requests in ${folders.size} folders`);
