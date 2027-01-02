# Assistant security controls

## Asset inventory

AtlasIQ's Node API calls Google AI Studio / Gemini API for text generation and knowledge embeddings. The configured defaults are `gemini-2.5-flash` and `gemini-embedding-001`. Record the deployed `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` and re-evaluate when changing either. The server reads `GEMINI_API_KEY`. Reporting also requires `ASSISTANT_DATABASE_URL`, `ASSISTANT_DATABASE_SCHEMA`, and `ASSISTANT_WORKSPACE_ID`. Restrict secret access to the API runtime.

Classify workspace questions, notes, schema, filters, aggregate evidence, outputs and audit identifiers as confidential. Credentials and personal records are restricted. Send only approved reporting data. Free-text masking uses patterns and cannot recognize every person or encoded secret. The provider receives masked question and context blocks. Chart rows stay on the API-to-browser path. Python snippets are unexecuted suggestions.

## Implementation and evidence

| Alignment | Application control | Operational dependency |
| --- | --- | --- |
| 27001 A.5.15 | Sessions, CSRF checks, workspace-scoped evidence and knowledge, reporting restricted to Admin and Analyst in the configured workspace. Database access checks the workspace again. | One isolated reporting database per configured workspace. Review grants and membership. |
| A.8.11, A.8.12 | Suppress sensitive reporting fields, project inspected columns, mask provider inputs and API responses, omit raw query text from security logs. | Classify columns before exposure, de-identify source data and verify DLP effectiveness. |
| A.8.28 | Separate escaped data blocks, schema validation, constrained SQL, read-only transactions, 2.5 s statement timeout, 100-row preview, declarative Recharts. | Maintain a non-owner read-only login and verify effective grants including PUBLIC, inherited privileges, user-defined types, routines and temporary schemas. |
| A.8.16 | JSON events on stdout include request, tenant and user IDs, role, table references, SHA-256 query hashes, status, event codes, latency and provider token totals when available. Missing usage is null. | Centralize logs, restrict readers, set retention and alert on repeated SQL blocks, model validation failures and rate limits. |
| A.5.23, A.8.9 | Server-only configuration, provider deadlines, bounded context and generation, user and tenant quotas, no-store and nosniff. | KMS rotation, verified TLS, WAF, shared limits across replicas, supplier contracts and retention review. |
| ISO/IEC 42001 AI risk, data, lifecycle and supplier management | Model inventory, role and evidence instructions, structured answers, refusal diagnostics, traceable requests and regression fixtures. | Assign risk owners, evaluate grounding, bias and prompt injection, document human oversight and incidents, approve model changes. |

Reporting is limited to 8 generations per user per minute. Combined assistant and knowledge requests are limited to 40 per user and 120 per workspace per minute in this process. Reporting generation allows 5,000 output tokens and workspace Q&A allows 1,200 per attempt. Filters guide generated predicates. Enforce tenant and record access in the source database independently of prompts. Table references in events describe validation scope and may include failed execution attempts.

Run `npx vitest run backend/tests/assistant.test.mjs` and `npm test` for local evidence. Before release, test with isolated PostgreSQL grants and approved Gemini data, review failure events and validate supplier settings. Complete the formal risk assessment, Statement of Applicability, AI impact assessment and internal audit separately. This mapping supports audit preparation and does not establish certification.
