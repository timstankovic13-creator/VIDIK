# Literature-provider expansion: Campbell feasibility and ERIC candidate

Date: 2026-12-18
Status: research spike only; no provider added or enabled by this change.

## Certification checkpoint

GitHub Actions run 50237764155 completed successfully. The focused discovery/provider regression step, canonical 60-problem benchmark, and provider diagnostics all completed successfully. The benchmark produced 53 STRONG and 7 USEFUL-INCOMPLETE outcomes across the 60-case battery (the diagnostics step also emits a separate subset of case-grade records, so raw grade-string counts across the entire combined log are not a battery total). No BLOCKED or NO-RESULT grade was reported in the canonical battery summary. This run is a completed pass, not evidence that any new provider was integrated.

## Campbell Collaboration: decision

**Do not promote Campbell as a live retrieval provider yet. Retain its existing catalogue entries as discovery pointers, but keep them out of the active evidence-provider family until a stable machine access contract is verified.**

What it offers:
- Strong potential value: peer-reviewed systematic reviews and evidence/gap maps across crime and justice, education, social welfare, disability, climate, business/management and other social-policy areas.
- This is a genuinely different evidence *synthesis layer* from individual bibliographic article feeds. It can add policy-relevant synthesis, implementation context, certainty/limitations and evidence-gap structure.
- It is not an independent primary-study corroborator. A Campbell review often synthesizes studies already indexed by PubMed, Crossref or OpenAlex. VIDIK must represent it as a review/synthesis node linked to included studies and deduplicate shared underlying study identifiers. It must never count the review plus its constituent studies as independent replications or multiply the evidence weight.

Access and extraction:
- The official Campbell “Our work” page exposes a human-facing search interface (query, group, date range) and states 307 reviews published at the time observed. The site routes journal content to Campbell Systematic Reviews, currently published by Sage.
- No public, documented, stable search API contract (endpoint, pagination, schema, rate limits, versioning and machine-use terms) was found in the official documentation reviewed for this spike. The current registry's `review-index` label and review URLs do not establish an API.
- A human HTML page could potentially be parsed, but that would be brittle and not a production contract. Search indexing or RSS/sitemap discovery alone would not establish complete, stable retrieval.
- Campbell Systematic Reviews are published open access under CC BY 4.0 according to Campbell policy material. This supports reuse of the licensed review content with attribution, subject to the actual article's licence and author rights. It does not automatically license website assets, third-party included material, the publisher platform's database/API, or bulk scraping. Metadata/abstract and full-text permissions should be assessed separately.
- Freshness is not equivalent to continuously current primary evidence: Campbell's own 2024 methods assessment found an average lag of about 20 months between the most recent search and publication. Store search-last-run date, publication date, review version/update status, and any update protocol; stale reviews must be labelled accordingly.
- Extraction is feasible at the conceptual level from structured metadata, abstract, methods, included-study list and outcome tables, but outcome extraction needs review-level schema, direction/scale, follow-up, subgroup, heterogeneity and certainty/risk-of-bias provenance. Do not flatten review findings into generic intervention candidates.

Required future Campbell contract before activation:
1. Obtain/verify official machine endpoint or documented export feed and its terms, pagination, rate limits, update behaviour and stable identifiers.
2. Use metadata/abstract first; fetch full text only where the specific article licence and content rights permit.
3. Parse DOI/ERIC/PubMed/other identifiers for included primary studies and build explicit review-to-study edges.
4. Preserve review methods, search end-date, included-study counts, certainty/risk-of-bias, population, intervention/comparator, outcomes, effect measure and uncertainty as distinct fields.
5. Test duplicate-study overlap, review versioning, stale-review detection, and ensure evidence aggregation does not count a synthesis and its component studies as independent corroboration.

Official sources:
- Campbell evidence/search page: https://www.campbellcollaboration.org/evidence/
- Campbell open-access policy: https://www.campbellcollaboration.org/wp-content/uploads/2024/11/Campbell-Policies-and-Guidelines-_May3-2022.docx.pdf
- Campbell data-sharing policy: https://www.campbellcollaboration.org/wp-content/uploads/2024/11/Campbell-data-sharing-policy-Nov2022.docx.pdf
- Campbell review-search methods assessment (2024): https://www.campbellcollaboration.org/review/searching-and-reporting-in-campbell-collaboration-systematic-reviews-a-systematic-assessment-of-current-methods/

## Alternative with a documented API: ERIC (education research)

ERIC is a credible *domain-specific* additional source, not a universal replacement for Campbell or Crossref:
- Official API: https://eric.ed.gov/?api
- API endpoint: https://api.ies.ed.gov/eric/
- Official IES documentation/demo describes HTTPS search with JSON, XML or CSV; pagination via start/rows; selectable fields including title, author, source, publication year, description/abstract, subjects, peer-review flag, and identifiers. The demonstrated maximum page size is 200.
- ERIC covers education journal and non-journal literature, including research reports and grey literature. It uses curated selection criteria and subject descriptors, so it can add education-specific recall and intervention/program reports not well represented by broad scholarly aggregators.
- It is US-sponsored and English-focused; records may describe international studies, but geographic coverage is not uniformly global. Tag jurisdiction from the actual record/location, not from the repository's US host.
- Freshness: ERIC's download page says new records are added monthly; annual master files are updated yearly. Record publication year and ERIC accession/update metadata; do not assume real-time freshness.
- Reuse: ERIC makes metadata available for public use, but indexed full text remains subject to the underlying copyright holder's terms. Its copyright policy explicitly warns that ERIC does not own those works and cannot grant reuse permission. Therefore ingest metadata/abstract for discovery with attribution and source links; never bulk-retain or redistribute full text without record-level rights.
- API search fields are structured enough for title/abstract/descriptor extraction, peer-review signal and source provenance. It is best scoped to education decisions (attendance, literacy, student outcomes, school interventions, workforce training), not all causal evidence.

Official ERIC sources:
- API and API docs: https://eric.ed.gov/?api
- API usage guide: https://eric.ed.gov/pdf/Using_ERIC_API_for_Research_Topics.pdf
- Copyright policy: https://eric.ed.gov/?copyright
- Download/update cadence: https://eric.ed.gov/?download
- IES description of ERIC: https://ies.ed.gov/use-work/education-research-database-eric

## Recommendation and next engineering gate

1. Campbell remains catalogue-only / inactive pending an official API or export agreement. Do not treat its current `review-index` entries as a functional provider.
2. ERIC is the strongest next *documented-API* candidate found in this focused review, but should be a separate, bounded education-only adapter.
3. Before any runtime change, write focused tests for: bounded URL construction and page size; JSON schema/empty/error responses; stable ERIC ID and DOI normalization; title/abstract/descriptor extraction; peer-review and publication-date preservation; no full-text ingestion; source-link/attribution retention; education-domain routing only; international geography not inferred from host; deduplication against Crossref/OpenAlex; and lead-only status (not causal proof).
4. Only after those tests are written should the adapter/registry changes be made. Then run the focused provider/source-registry/discovery suite. Do not run or modify the 60-case battery as part of this provider workstream; do not change its budgets, timeouts, cases, thresholds or assertions.
5. No merge, deployment, production enablement, or protected-baseline change is part of this spike.
