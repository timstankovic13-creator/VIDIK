# Blocked Discovery Stage Analysis — 2026-12-14

## Run identity and integrity

- Repository: `timstankovic13-creator/VIDIK`
- Main commit under test: `160844e2159fb1ce37e9413e5da41952d7245483`
- Intelligence Completion run: [49312608340](https://github.com/timstankovic13-creator/VIDIK/actions/runs/49312608340)
- 100-problem live capture: 4,477 response records, 39,586,096 stored body bytes, zero dropped records, zero omissions.
- Offline replay: 4,477/4,477 records consumed; complete; benchmark SHA-256 matched.

## Benchmark outcome

| Measure | Result |
|---|---:|
| STRONG | 61 |
| USEFUL-INCOMPLETE | 13 |
| BLOCKED | 26 |
| Average candidates/problem | 3.95 |
| Average actionable ratio | 74% |
| Average expected intervention-family coverage | 80% |
| Problems with two independent evidence sources | 72 |
| Problems with zero candidates | 26 |
| Problems with perfect production relevance | 74 |
| Candidate-quality defects | 0 |

These are automated discovery triage measures, not expert validation of interventions or causal-effect claims.

## The 26 blocked cases, classified by the stage where discovery stopped

| Terminal discovery pattern | Cases | Jurisdiction split |
|---|---:|---|
| No catalogue records returned | 12 | US 7; AU 5 |
| Catalogue records returned, but no candidate extracted | 4 | CA 4 |
| Candidates extracted, but all rejected by relevance | 10 | UK 6; CA 4 |
| **Total** | **26** | |

### No catalogue records (12)

- US: reduce ambulance response times; reduce failed software deployments; reduce warehouse picking errors; improve first-year employee retention; improve field-service scheduling; evaluate interventions to reduce repeat offending; evaluate interventions to improve public library access.
- AU: evaluate interventions to reduce road deaths in rural areas; reduce identity-access management failures; reduce service desk resolution time; improve disaster recovery readiness; improve records retention compliance.

### Records returned, no candidate extraction (4)

- CA: reduce tenant displacement; increase residential water conservation; reduce product return rates; study interventions to reduce utility disconnections.

### Candidate extraction followed by complete relevance rejection (10)

- UK: reduce school exclusion; improve customer complaint resolution; reduce employee absenteeism; study interventions to reduce care-home falls; improve knowledge transfer between teams; reduce employee phishing susceptibility.
- CA: reduce invoice processing time; reduce newcomer language barriers; reduce barriers to legal assistance; study interventions to improve medication adherence.

## Provider evidence observed in this run

- OpenAlex: 96 rate-limit failures across the 100-problem battery. The provider's explicit response was exhausted request budget ($0 remaining); this is a provider-budget condition, not evidence that the problem has no interventions.
- Data.gov: 7 failures across blocked US cases, including rate limits and request timeouts.
- Australian open-data catalogue: 15 request timeouts across blocked AU cases.
- Aggregate discovery totals: 3,128 query attempts; 233 retrieval failures; 735 successful queries with no records; 6,544 catalogue records considered; 1,118 extracted candidates; 646 rejected by relevance.

A provider failure and an empty successful search are distinct states. The counts above must not be collapsed into a single “no evidence” category.

## Engineering interpretation and priority

1. **Provider availability / fallback resilience (US and AU):** 12 blocked cases stopped before any catalogue records were returned. Investigate Data.gov rate-limit handling and the Australian catalogue timeout path, then add independent, jurisdiction-valid alternatives or a transparent provider-unavailable state. Do not treat provider failure as a successful empty search.
2. **Extraction coverage (CA):** 4 cases had records but no extracted candidates. Inspect actual captured records and rejection reasons before changing extraction rules. The aggregate counters do not justify loosening title/description actionability.
3. **Semantic relevance (UK and CA):** 10 cases had extracted candidates but every candidate failed the relevance gate. Inspect rejected candidate samples and query-to-record provenance. Fix query targeting or classification only where source text supports the intervention; do not weaken cross-domain isolation.
4. **OpenAlex budget:** 96/100 rate-limit failures materially reduce literature fallback. Crossref and official catalogues remain separate paths; adding budget is not a durable architecture fix. Preserve provider-specific failure reasons and circuit-breaker behavior.

## Guardrails

- Never convert a provider outage, empty search, or rejected record into a synthetic intervention.
- Never promote a literature lead into an evidence-backed recommendation without independent evidence and the existing causal/evidence gates.
- Preserve the construction-permitting relevance regression.
- Keep candidate title-only versus description-supported actionability measured separately.
- Do not run the full 100-problem battery again until a targeted fix passes focused tests.
- No production deployment is authorized by this analysis.

## Next targeted work

Start with the 12 provider/catalogue-empty cases: isolate the Data.gov 429/timeout behavior and Australian catalogue timeouts, then validate any fallback against jurisdiction, provenance, bounded query budgets, and fail-closed semantics. After that, inspect the 4 CA extraction cases and 10 relevance-rejection cases separately.
