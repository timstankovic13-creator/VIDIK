# Source catalogue and evidence snapshot design

## Why this work exists

The 100-problem capture showed that discovery precision is currently stronger than recall. Of 100 cases, 74 produced candidates with perfect relevance and zero candidate-quality defects; 26 were blocked. The capture also showed an exhausted OpenAlex daily budget and a completely unavailable Australian catalogue endpoint. VIDIK must add source redundancy and domain coverage without weakening relevance gates or bypassing provider limits.

## Migration baseline

Migration `003_source_catalogue_snapshots.sql` applies to the canonical `001_vidik_core.sql` schema. The canonical baseline already contains the tenant-integrity constraints historically represented by migration `002`; do not replay `002` on top of that baseline.

## Catalogue contract

The global `vidik_source_catalogue` records source identity, provider, jurisdiction, domain, capability classes, access method, endpoint origin, query templates, formats, licence, freshness expectation, adapter version, authentication requirement/reference, rate-limit policy, concurrency group, fallback relationships, enabled state, and catalogue version. Authentication secrets never belong in this table; `auth_reference` is only a pointer to server-managed secret configuration.

Provider state must distinguish rate limiting from exhausted quota, upstream 5xx, transport, timeout, parse, policy, and empty-result outcomes. Retry-After is authoritative and must not be bypassed. Empty and unknown are not interchangeable.

## Snapshot and storage contract

- Every snapshot belongs to a verified tenant and has a tenant-composite primary key.
- Metadata is stored independently of raw response bodies: source, request/query fingerprints, retrieval status, HTTP status, content hash, retrieval time, record count, parser/adapter versions, evidence review state, rejection reason, and expiry.
- Raw payloads are separate, compressed, content-hash-verified, and capped at 2 MiB per snapshot.
- Default tenant payload budget is 64 MiB. Both limits are stored per tenant and can be changed by controlled administration.
- Payload persistence is explicit and idempotent. Only the quota-controlled database function can insert payloads or change quota accounting; application roles cannot write usage counters or insert payload rows directly. The function returns `false` and leaves metadata in `metadata-only` state when a payload exceeds either limit. The caller must surface this state; it must not silently drop metadata or convert missing payload to zero evidence.
- Deleting payloads through retention decrements usage through a privileged, search-path-pinned trigger function. Snapshot metadata remains available for provenance unless a separate governed retention process removes it.
- All tenant-owned tables use FORCE ROW LEVEL SECURITY. Tenant context comes only from the verified server-side transaction setting, never a browser-supplied tenant ID.

## Runtime integration delivered in the follow-on branch

- The runtime source registry and PostgreSQL catalogue are seeded and checked as a 24-entry catalogue contract (23 enabled); CI verifies source identity, provider, jurisdiction, domain, access method, endpoint origin, and licence for every enabled descriptor. The main source-driven intervention discovery path consumes the two Australian state catalogues directly, with a strict two-query cap and package-level licence filtering before candidate extraction.
- The runtime source registry now includes AusTender OCDS as a procurement/cost source, separate from intervention discovery and causal-outcome evidence. The Australian federal data.gov.au CKAN endpoint is retained in the catalogue but disabled after 51/51 HTTP 503 responses in the prior capture; it is excluded from runtime source selection until a live health check succeeds.
- AusTender date queries are built with explicit UTC bounds, a maximum one-day window, and a conservative 2-second per-host request interval. The API's OCDS releases are normalized into procurement-context records only; they are never promoted to intervention-effect or outcome evidence.
- The snapshot persistence API uses verified tenant transactions, stores metadata separately, compresses payloads, verifies payload hashes in PostgreSQL, and delegates quota accounting to the privileged database function. Tenant-scoped expiry cleanup deletes payload bytes while preserving metadata and releasing quota.
- The decision evidence acquisition runtime can accept explicit AusTender date-window sources and emits normalized supplier/contract-value records in a separate `procurementRecords` stream. These records are not added to the intervention universe or causal outcome evidence.
- ARC grants remain excluded from production ingestion until commercial reuse terms are resolved.

## Next implementation sequence

1. Wire the source catalogue into the runtime registry and validate every descriptor.
2. Add at least two independent Australian intervention sources, after checking current endpoint contracts and terms; do not simply add another alias to the failed data.gov.au endpoint.
3. Expand business and enterprise sources by capability (program inventories, cost/procurement, outcomes, implementation, and causal research).
4. Add focused adapter fixtures and failure-class tests before any live battery.
5. Add persistence API methods that call the quota function inside `withTenantTransaction`, and PostgreSQL integration tests for cross-tenant reads, quota exhaustion, idempotency, hash mismatch, and retention accounting.
6. Re-run the 26 blocked cases as targeted cohorts. Keep relevance/actionability gates unchanged.
7. Only after targeted gains, rerun the 100-case benchmark.

The schema migration is a foundation, not a claim that runtime persistence or new live sources are already integrated.
