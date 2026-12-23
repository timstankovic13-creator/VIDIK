# Source Catalogue and Snapshot Persistence Design

Status: design only. This document does not authorize production storage or change runtime behavior.

## 1. Separate the catalogue from retrieval snapshots

VIDIK needs two distinct records:

- **Source catalogue entry:** a governed description of a source and its capabilities. It is not evidence and does not imply that the source is currently reachable.
- **Source snapshot:** an immutable, bounded observation of a source response for a particular query and retrieval time. It is not a live source and must not silently become current evidence.

The existing `SOURCE_REGISTRY` remains the code-level bootstrap catalogue until a persisted catalogue is implemented. Do not replace it with an unreviewed database table or allow tenant input to register arbitrary fetch URLs.

## 2. Source catalogue entry

Proposed logical fields:

| Field | Purpose |
|---|---|
| `source_id` | Stable VIDIK identifier; unique and immutable |
| `provider_id` | Provider identity, separate from source/dataset identity |
| `display_name` | Human-readable provider/source name |
| `jurisdiction_scope` | Explicit country, subnational scope, or international |
| `workspace_scopes` | Municipal, community, health, research, business, enterprise, etc. |
| `domain_capabilities` | Baseline, intervention-universe, cost, implementation, causal research, etc. |
| `access_method` | Adapter contract; never an arbitrary executable URL |
| `adapter_version` | Version of the parser/query adapter |
| `query_policy` | Bounded query count, page size, pagination ceiling |
| `timeout_policy` | Per-provider request and queue timeouts |
| `retry_policy` | Retryable classes, maximum attempts, backoff ceiling |
| `rate_limit_key` | Provider-level shared budget/cooldown identity |
| `license` / `terms_url` | Usage constraints |
| `enabled` | Explicit operational state |
| `catalogue_version` | Immutable revision for reproducibility |

Only reviewed adapters may make network requests. Catalogue data must not be able to bypass URL validation, redirect policy, private-network protections, tenant policy, or provider request scheduling.

## 3. Retrieval and source-health states

Persist distinct outcomes; do not collapse them into an empty result:

1. `provider-unavailable` — timeout, rate limit, transport failure, upstream error, or configuration issue.
2. `query-succeeded-empty` — provider returned a valid response with no records.
3. `records-returned-no-extraction` — records existed but the governed extractor found no intervention.
4. `candidates-rejected-by-relevance` — extraction produced leads but the relevance gate rejected them.
5. `candidates-returned` — one or more relevant, source-backed leads were returned.
6. `source-not-applicable` — source is not valid for this jurisdiction, workspace, or problem domain.

A provider cooldown is provider-scoped, not problem-scoped. Once a provider is known to be rate-limited, subsequent problem searches should record the cooldown state without repeatedly attempting the same unavailable provider. A healthy independent provider must still be queried within its own budget.

## 4. Snapshot metadata and bounded payload storage

Proposed relational metadata:

### `source_snapshots`

- `snapshot_id` (UUID)
- `tenant_id` (required)
- `source_id`, `catalogue_version`, `adapter_version`
- `query_hash` (store normalized query hash; raw query retention is policy-controlled)
- `requested_at`, `retrieved_at`
- `http_status`, `provider_reason`, `failure_class`, `retry_after_ms`
- `record_count`, `stored_bytes`, `dropped_records`, `omission_count`
- `content_sha256`, `completeness_status`
- `object_key` (nullable; encrypted object-store reference)
- `retention_expires_at`

### `source_snapshot_records` (only if record-level SQL access is justified)

- `tenant_id`, `snapshot_id`, `record_ordinal`
- `external_record_id` (nullable)
- `record_sha256`
- `normalized_record` (strictly bounded JSON; omit raw payload fields not needed for provenance)

Prefer encrypted object storage for larger raw response bodies and PostgreSQL for metadata, hashes, lifecycle, and authorization. Avoid duplicating full provider payloads into PostgreSQL by default.

## 5. Tenant isolation and authorization

- Every snapshot row and any record row must carry a non-null `tenant_id`.
- Enable PostgreSQL row-level security and enforce tenant predicates in every query path; application filters alone are insufficient.
- Tenant identity comes from authenticated server context, never from request body fields.
- Object keys must be tenant-scoped and unguessable; object access must be authorized through the same tenant boundary.
- Cross-tenant deduplication may share only non-sensitive public content hashes/metadata after explicit policy review. It must not expose another tenant's query, retrieval history, access pattern, or private annotations.
- Audit every read, export, deletion, retention expiry, and administrative access.

## 6. Storage and retention bounds

Apply independent ceilings at each layer:

- maximum response body bytes per provider response;
- maximum total bytes per snapshot;
- maximum records per snapshot;
- maximum normalized record size;
- maximum snapshots per tenant/source/time window;
- tenant storage quota and global storage budget;
- maximum retention age, with shorter defaults for raw payloads than metadata;
- bounded retries, query count, pages, and concurrent requests.

When a limit is reached, preserve live discovery behavior where safe, but mark the snapshot incomplete and prohibit deterministic replay from treating it as complete. Never silently truncate and then certify a complete replay.

## 7. Reproducibility and evidence boundary

A snapshot must bind the source ID, catalogue/adapter versions, normalized query hash, retrieval metadata, response digest, and completeness state. Replay must be offline and fail closed for missing, corrupted, incomplete, or mismatched snapshots.

A captured source response is provenance, not proof of intervention effectiveness. A discovered intervention remains a lead until the independent evidence, causal identification, cost, implementation, and equity requirements are met. No snapshot may import an effect estimate or make a recommendation eligible by itself.

## 8. Implementation sequence

1. Add typed catalogue metadata and adapter contract without changing source selection.
2. Add deterministic unit tests for applicability, provider cooldown, rate-limit classification, and the six distinct terminal states.
3. Add a repository-backed persistence interface with an in-memory test implementation.
4. Add PostgreSQL schema, tenant RLS policies, and cross-tenant negative tests.
5. Add encrypted object-store adapter with per-tenant quotas, bounded upload, retention, and deletion.
6. Add snapshot manifests and offline replay integration.
7. Validate bounded storage, tenant isolation, audit export, and retention with real PostgreSQL before production enablement.

## 9. Current blocked-case priorities

The 2026-12-14 100-problem run identified three separate recovery lanes: 12 provider/catalogue-empty cases (US 7, AU 5), 4 Canadian extraction cases, and 10 UK/Canadian relevance cases. Provider health and workspace/jurisdiction applicability should be addressed first. Extraction and relevance changes must be evidence-backed and tested separately; no global threshold relaxation is permitted.
