# VIDIK source coverage and discovery failure audit — 2026-12-21

## Scope and frozen evidence

This audit uses the **frozen independent generalization first-look** at commit `309465295ba4ad95ca5cc263c4bd606e279cb01a`, workflow run [#50728172513](https://github.com/timstankovic13-creator/VIDIK/actions/runs/50728172513). It is not a tuned benchmark. Its 60 questions remain unchanged.

- Grades: 13 STRONG, 10 USEFUL-INCOMPLETE, 37 BLOCKED; 0 NO-RESULT.
- Candidate-quality defects: 0.
- Source-search statuses: 142 searched-empty, 32 candidates-found, 10 candidate-universe-expanded-incomplete, 2 search-failed.
- Records were frequently returned but then rejected: this must not be described as empty retrieval.
- Evidence depth: 12 cases sampled; 2 had two independent sources.

## Jurisdiction coverage matrix

The runtime registry and PostgreSQL seed catalogue are designed to have identical source IDs, including explicitly disabled entries. A direct audit of the committed registry and migrations 003, 005 and 006 found **29 unique runtime IDs and 29 unique seed IDs, with exact set equality**. `tests/source-catalogue-consistency.test.js` encodes that parity check and separately asserts that federated candidates remain gated. The live PostgreSQL acceptance workflow also exercises the source catalogue table and representative CORE, PubMed, OpenAIRE and AusTender records/snapshots. No production database was read or changed for this audit.

| Jurisdiction | Active runtime registry / DB seed | Actual participation in frozen 60 | Record → extraction → relevance outcome |
|---|---|---:|---|
| CA | `ca-program-discovery`, `ca-ontario-program-discovery` | Both in 19/19 CA cases; 287 and 285 queries | Federal: 263 records, 25 extracted, 23 relevance-rejected, 2 returned. Ontario: 61 records, 3 extracted, all 3 relevance-rejected, 0 returned. Ontario had 4 HTTP 429s and 1 HTTP 502. |
| UK | `uk-gov-program-discovery`, `uk-open-data-program-discovery` | Both in 13/13 UK cases; 188 queries each | GOV.UK: 940 records, 72 extracted, all 72 relevance-rejected. UK CKAN: 268 records, 15 extracted, all 15 relevance-rejected. These are extraction/relevance losses, not empty provider responses. |
| US | `us-open-data-program-discovery`; three FEMA HMA sources are also registered and seeded | Data.gov in 16/16 US cases; 233 queries. FEMA HMA sources did not participate in these 16 cases. | Data.gov returned 1 record and extracted 0 candidates. One class-expansion attempt failed because that path incorrectly used the CKAN adapter for Data.gov. |
| AU | Active: `sa-open-data-program-discovery`, `vic-open-data-program-discovery`, `au-dewr-apprenticeship-support`, `au-austender-ocds`. Disabled: `au-open-data-program-discovery`. All five are represented in the DB seed. | SA and VIC in 12/12 AU cases (24 queries each); DEWR in 1 relevant case. Austender and the disabled Commonwealth source had no participation in this 60. | SA: 27 records, 0 extracted. VIC: 28 records, 2 extracted, both relevance-rejected. DEWR: 1 record, 1 extracted and 1 returned lead (apprenticeship-specific). |

### Australian gaps: proven state

- **Commonwealth catalogue:** `au-open-data-program-discovery` is present in both runtime and DB seed but disabled. Its registry reason records HTTP 503 across 51 requests in the prior certified 100-problem capture. It was not used in the frozen 60.
- **Queensland and NSW:** `au-qld-open-data` and `au-nsw-data-nsw` exist only as federated candidate records. They are absent from the active runtime registry and DB seed, and had no participation in the frozen 60. Their generic CKAN adapter is described, but ingestion remains gated pending live health and per-dataset licence/resource/freshness validation.
- **Conclusion:** this is a real active-source coverage gap for QLD/NSW, not evidence that the portals are unusable. No new source is activated on the basis of catalogue documentation alone.

## Cross-cutting causes

1. **Problem-specific retry vocabulary was lost.** Initial family expansion could be problem-aware, but `missingFamilySearchQueries` used the generic family dictionary. A flood retry could therefore return to heat/smoke terms. Fixed in the integration candidate by reusing `interventionFamilySearchTermsForProblem`.
2. **Initial class expansion was not problem-aware.** Static climate classes could consume the bounded legacy-class lane with irrelevant terms. The fix prioritizes problem-specific climate mechanisms while leaving the expected-class denominator untouched. A follow-up regression caught spillover into business and non-climate profiles; the correction scopes this priority to the climate-resilience family only.
3. **Data.gov class-expansion adapter mismatch.** The initial and missing-family paths use Data.gov v4, but the later missing-class path previously fell through to CKAN. That produced `unsupported-ckan-intervention-source`. The integration candidate now routes that path through the paginated Data.gov v4 adapter and Data.gov extractor.
4. **Provider failures are distinct from extraction failures.** Frozen first-look failures include 4 Ontario HTTP 429s, 1 Ontario HTTP 502, 1 OpenAlex HTTP 429 with an explicit “insufficient budget / $0 remaining” reason, and 11 Europe PMC upstream request timeouts. The OpenAlex response is a quota exhaustion, not a transient retry opportunity. The 11 Europe PMC failures are request timeouts. No rate-limit gate or timeout was relaxed.
5. **Canonical run timeouts are separate.** The d9bc2a25 canonical run had 55 STRONG and 5 NO-RESULT; all five NO-RESULT cases hit the existing 240-second per-case timeout. Provider queue telemetry showed roughly 2.5 million ms of accumulated wait across hosts. This is a runtime/queue deadline problem, not evidence that the 60-case quality assertions should be weakened.

## Guardrails retained

No source is promoted to causal-effect evidence. Discovery candidates remain lead-only and non-recommendation-eligible. Title actionability and description-supported named-mechanism rules are unchanged. The frozen holdout questions, grading thresholds and original certified 60 are unchanged. No source was added or enabled in this audit. No merge to main, deployment or production-data change was performed.

## Code and validation references

- Original canonical 60/60 STRONG: [run #50725016976](https://github.com/timstankovic13-creator/VIDIK/actions/runs/50725016976).
- Frozen independent first-look: [run #50728172513](https://github.com/timstankovic13-creator/VIDIK/actions/runs/50728172513).
- PostgreSQL tenant/audit acceptance on the integration candidate: [run #50752287398](https://github.com/timstankovic13-creator/VIDIK/actions/runs/50752287398) (real PostgreSQL job green; full workflow had a separate discovery-regression failure before the follow-up correction).
