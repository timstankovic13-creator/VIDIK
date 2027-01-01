# CDC Stacks OAI-PMH pilot — gated research protocol

Status: isolated experiment proposal; **not a production source adapter**.
Parent baseline: `db65cb452b22bc81d6fe44ce59b0356243995e30`.
Created: 2026-12-31.

## Objective

Determine whether CDC Stacks can add relevant, reusable intervention-evaluation records to VIDIK without confusing catalogue metadata, citation leads, or programme descriptions with verified decision evidence.

## Why this source

The Community Preventive Services Task Force (CPSTF) reports that its findings and recommendations have moved to CDC Stacks. CDC Stacks documents OAI-PMH harvesting, including metadata formats, date-range requests, and resumption-token pagination. These capabilities make it a promising *metadata-first* pilot. They do not establish endpoint availability, acceptable request rates, or reuse rights for every item.

Reference pages to re-check during the pilot:
- https://thecommunityguide.cdc.gov/pages/task-force-findings.html
- https://stacks.cdc.gov/help
- https://stacks.cdc.gov/Content%20and%20Copyright
- https://thecommunityguide.cdc.gov/pages/task-force-findings-violence.html

## Stage gates

### Gate 0 — live protocol and availability

Run read-only probes only:
1. OAI-PMH `Identify`.
2. `ListMetadataFormats` for the repository and a returned identifier.
3. A small `ListRecords` request using `oai_dc`.
4. A bounded date-range request and, if supplied, one resumption-token continuation.

Record endpoint, UTC timestamp, HTTP status, response content type, response size, elapsed time, retry guidance, OAI error codes, and whether the response is parseable. Redact secrets and avoid storing full response bodies.

**Stop** on unresolved endpoint identity, repeated 5xx/429, malformed XML, unsafe redirects, or unclear request policy. Do not retry aggressively or bypass throttling.

### Gate 1 — metadata-only harvest

If Gate 0 passes, harvest a small, fixed, reproducible sample. Preserve:
- OAI identifier and datestamp;
- title, creator, subject, description, type, date, identifier, language, publisher and rights fields when present;
- source URL and retrieval timestamp;
- original metadata payload hash;
- pagination and request accounting.

Use stable identifiers for deduplication. Keep missing fields as unknown, never zero or inferred.

### Gate 2 — relevance and record classification

Classify each record into distinct types:
- systematic review / evidence synthesis;
- intervention finding or recommendation;
- impact evaluation / measured outcome;
- programme or service description;
- administrative or unrelated record.

Require a human-auditable reason for classification. A title or keyword match alone must not establish intervention effectiveness. Report precision on a manually reviewed sample and retain rejected records with rejection reasons for audit.

### Gate 3 — rights and content boundary

Metadata discovery is not permission to ingest or reproduce full text. Check the rights statement and item-level terms for each record. Treat CDC-created/by-or-for-government material and third-party journal content separately. If rights are absent, ambiguous, or inconsistent, retain only the minimum metadata needed for discovery and mark content reuse as unverified. No bulk full-text download in this pilot.

### Gate 4 — evidence extraction and verification

Keep these layers separate:
1. source record / discovery lead;
2. extracted evidence atom;
3. supported claim;
4. independently verified claim;
5. measured outcome.

Every extracted atom must retain a source locator, quotation or faithful excerpt, study design, population, intervention, comparator, outcome, follow-up, uncertainty, and limitations when available. Missing data remain unknown. Do not promote a record to a verified claim merely because it is a CPSTF finding.

### Gate 5 — independent evaluation

Compare the CDC Stacks arm against the existing baseline on a fresh, pre-registered holdout. Include:
- an appropriate positive control known to be represented in the source;
- negative/unrelated controls;
- fixed query and request budgets;
- deduplicated incremental candidates by problem;
- manually audited relevance precision;
- usable evaluation records;
- evidence atoms with traceable locators;
- independently verified claims and measured outcomes;
- HTTP responses, transport exceptions, cooldown suppressions and terminal failures reported separately.

Citation/reference counts are discovery diagnostics, not candidate yield. Do not add yields across overlapping holdouts. Do not claim improvement unless the positive control passes and the new arm improves useful, audited evidence over baseline without reducing provenance or rights safeguards.

## Exit criteria

The pilot may be considered technically feasible only if protocol discovery, pagination, bounded harvesting, parsing, stable deduplication and provenance tests pass against live responses.

It may be considered a discovery improvement only after a positive-control-passing independent holdout demonstrates incremental, manually audited relevant evaluation records.

It may be considered an evidence improvement only after extracted atoms survive source-locator checks and independent claim verification. A successful HTTP request or a green CI run alone is not evidence-quality certification.

## Explicit non-goals

- No production registry activation.
- No automatic full-text ingestion.
- No assumption that all CDC Stacks records share one licence.
- No treating citations, catalogue rows or programme descriptions as measured outcomes.
- No changes to main, deployment, or existing holdout definitions.


## Executable Gate 0 probe

A conservative, read-only probe is provided in `probe-oai-pmh.mjs`. It sends only three sequential requests: `Identify`, `ListMetadataFormats`, and a date-bounded `ListRecords` request using `oai_dc`. Both `from` and `until` must be explicitly supplied in `YYYY-MM-DD` form, preventing an accidental unbounded catalogue harvest. It does not follow redirects, retry failures, or ingest full text. Each response is capped at 1 MiB and each request has an 8-second timeout.

Run the mocked safety/regression tests without network access:

```sh
node --test experiments/cdc-stacks-oai-pilot/probe-oai-pmh.test.mjs
```

Run the live probe only after the endpoint has been independently confirmed from current CDC Stacks documentation and the request policy has been checked:

```sh
CDC_STACKS_OAI_ENDPOINT='https://<confirmed-oai-endpoint>' \\
CDC_STACKS_OAI_FROM='2026-12-31' \\
CDC_STACKS_OAI_UNTIL='2027-01-01' \\
node experiments/cdc-stacks-oai-pilot/probe-oai-pmh.mjs
```

The endpoint is intentionally not hard-coded. The probe reports protocol-envelope and transport diagnostics; its lightweight XML checks are not a substitute for a standards-compliant XML parser or full OAI-PMH schema validation. A successful response is only a Gate 0 signal, not evidence-quality certification.
