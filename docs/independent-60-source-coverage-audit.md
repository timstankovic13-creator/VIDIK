# Independent 60-case source coverage audit

**Baseline:** independent generalization run #14, main commit `66dd79c00a72245d253f3f2e75edc928bcfcc789`  
**Run:** https://github.com/timstankovic13-creator/VIDIK/actions/runs/50568382377  
**Scope:** diagnosis and governed source onboarding only. No source is activated by this audit.

## 1. What the run says

The run is technically green (61/61 harness checks, all 60 cases completed, no crash or timeout), but its quality result is not an improvement:

- 14 STRONG, 9 USEFUL-INCOMPLETE, 37 BLOCKED.
- 1.32 candidates per problem.
- 21/60 expected intervention-class hits and 24/60 expected-family hits.
- 2/12 sampled cases had at least two independent evidence sources.
- 98 provider/source failures were recorded.
- Enterprise plus business produced only 3 candidates across 12 cases.

This is a quality/coverage bottleneck, not a test-harness failure. Do not interpret a green workflow as a successful generalization result.

## 2. Failure attribution

Three failure modes must remain separate:

1. **Provider availability:** OpenAlex reported exhausted quota / HTTP 429 cooldowns (75 rate-limit failures in the preceding diagnostic). This removes a literature path; it does not explain the absence of concrete program candidates in government catalogues. Do not retry ahead of Retry-After or route around provider limits.
2. **Catalogue coverage and applicability:** the Australian apprenticeship case (case 60) had no candidate results. Its source applicability audit fell back to broad search and considered South Australian and Victorian state catalogues, while the national Australian catalogue remained disabled after its previous sustained 503 failures. Those state catalogues are not a substitute for a verified national or target-state source.
3. **Extraction/relevance:** the case-60 query lanes repeatedly considered records but extracted zero candidates. This is not a provider outage; the returned records did not pass the current intervention-candidate contract. Keep actionability and relevance gates strict. Similar non-health cases need better program-level sources, not more generic synonyms.

The current logs support a mixed diagnosis: provider failures matter, but source coverage and the distinction between records and actionable interventions are the larger structural issue for business/enterprise.

## 3. Candidate-source review

| Candidate | What it can credibly contribute | Current disposition |
|---|---|---|
| EPA Envirofacts | Environmental measurements, facility/compliance context and baseline/outcome data | Baseline/context only; no intervention or causal-effect promotion |
| NIH RePORTER | Funded research-project leads, project abstracts, awards and linked publications | Potential project-lead discovery; not proof that a funded project worked; record-level reuse review remains required |
| Census QWI | Workforce and employment outcome/equity baselines | Outcome/baseline only; Census API key and dimensions must be handled |
| Statistics Canada LODE | Open microdata, local/geospatial and population context | Open Government Licence applies to the LODE collection, but each dataset endpoint/schema and notice must be verified; baseline/context only |
| Canada Business Benefits Finder | Human discovery of business support programmes | No supported public API verified; manual research only, no scraping |
| UK Find a Grant | Grant-opportunity/programme discovery | Authorized interface and reuse terms not verified; do not automate yet |

The Statistics Canada LODE page describes the collection as released under the Open Government Licence - Canada. Statistics Canada's licence permits commercial use and redistribution with attribution, but this does not establish that every LODE dataset has a stable API or that a specific dataset has no additional notice. Sources: https://www.statcan.gc.ca/en/lode and https://www.statcan.gc.ca/en/terms-conditions/open-licence

NIH RePORTER documents a public API and recommends no more than one request per second. Its records describe NIH-funded projects and associated publications/patents; a funded project is a discovery lead, not a causal effect estimate. Sources: https://api.reporter.nih.gov/ and https://www.report.nih.gov/faqs

Census QWI and EPA Envirofacts are valuable for baselines, outcomes and feasibility constraints, but neither should be counted as an intervention catalogue merely because an API exists. The Business Benefits Finder and Find a Grant remain manual/authorized-only until a supported machine interface and reuse terms are verified.

## 4. Safe matching and evidence-role changes

The federated inventory now records an explicit `evidenceRole`, `candidateDiscovery`, and `causalEffectEvidence` classification. This is a metadata/contract hardening change, not activation:

- Environmental, workforce, and LODE data cannot be promoted as intervention candidates or causal effects.
- NIH RePORTER may supply project leads only; publication links and award amounts remain provenance/context, not proof of impact.
- Business Benefits Finder remains manual-only.
- Find a Grant remains authorized-interface-only.
- LODE is now described against its actual collection page and licence, while its adapter remains gated pending dataset-level endpoint/schema verification.

No retrieval, candidate caps, retries, rate limits, thresholds, or quality gates were relaxed. The inventory continues to enforce `ingestionAllowed: false` for every candidate.

## 5. Focused regression coverage

The source-catalogue consistency test now asserts these evidence-role boundaries and verifies that every federated source remains gated. This prevents a future connector from accidentally treating administrative project records, outcome datasets, or contextual microdata as causal evidence or actionable intervention options.

## 6. Next justified engineering work

1. Obtain a verified national/target-state Australian program source; do not re-enable the failing national catalogue based on assumptions.
2. Implement NIH RePORTER only as a rate-limited project-lead adapter after record-level reuse review, with a hard separation between project records and linked outcome/effect evidence.
3. Add a genuinely machine-readable business-program source before expanding generic business query vocabulary.
4. Re-run the targeted source-catalogue and discovery tests first. Only schedule another independent 60 when a real source or matching change is integrated; compare against this frozen baseline.

**Decision:** no blind full-battery rerun, no provider-limit bypass, no commercial/licensing assumption, and no deployment.
