# VIDIK discovery architecture and intervention-acquisition audit
Date: 2026-12-23
Status: investigation branch; no production change, merge, or deployment.

## Why this audit exists

The canonical discovery battery has remained materially below its 60 STRONG target. The latest completed canonical result before the current run was 36 STRONG, 15 USEFUL-INCOMPLETE, 9 BLOCKED, and 0 NO-RESULT. The subsequent workflow run 51423829958 did not reach the canonical battery: its focused suite failed 1 of 145 tests (144 passed). The failure was in `tests/source-driven-intervention-discovery.test.js`: the Crossref per-case cap of two prevented the third planned query expected by the existing retry/circuit-breaker regression. This is a real contract conflict introduced by the new cap, not a quality result.

The current feature branch is 63 commits ahead of `integration/vidik-complete-candidate-2026-12-22`. This audit branch is based on that feature branch to preserve its work while keeping main untouched.

## Observed architectural constraints

1. Intervention acquisition is concentrated in broad government catalogues plus scholarly indexes and a small number of curated repositories.
2. Generic CKAN extraction is title-first. It accepts a title when classification and actionability rules agree; otherwise it relies on a bounded description extractor using workspace taxonomy, expected-family terms, recall packs, and action cues.
3. The description extractor returns at most four names and requires a controlled term in a bounded text window with an action cue. This protects precision but creates predictable recall loss when source descriptions use unfamiliar language, local program names, acronyms, or implementation terminology.
4. The CKAN adapter maps metadata fields into a common record shape, but the upstream catalogues are not intervention registries. They frequently contain datasets, reports, funding announcements, directories, and outcome measures rather than executable interventions.
5. Evidence discovery already separates source families in several places: OpenAlex and OpenAIRE are one literature-index family; PubMed and Europe PMC are one biomedical-index family; Crossref is metadata-only and cannot count as independent causal evidence. This separation must be preserved.
6. The current Crossref query budget is a hard per-case cap of two. The focused regression expects three separate source queries in a provider-failure scenario. A fair batch budget needs a reservation/overflow scheduler, not a hard cap that silently changes source retry behaviour.

## Strategic change: acquire interventions from more than papers

VIDIK should use distinct acquisition channels with explicit roles. Each source must be classified as one or more of:
- intervention/program registry (direct intervention leads);
- implementation/project inventory (what was actually delivered, where, by whom, at what scale);
- evaluation/report repository (implementation and outcome evidence);
- experiment/trial registry (planned, ongoing, or completed evaluations);
- procurement/grant/contract data (resource and delivery evidence);
- scholarly index or systematic-review repository (research evidence);
- population/context data (need, baseline, equity, and outcome context).

A source's role is not an evidence-strength rating. A project record proves that a project was recorded or funded; it does not prove effectiveness. A registry rating is source-specific and must not be promoted to a universal VIDIK rating.

## Candidate acquisition avenues and priority

### Priority 1 — curated intervention clearinghouses

**CrimeSolutions (US justice, crime prevention, juvenile justice, victim services).**
- Why: program and practice profiles, standardized review process, evaluation methods, outcome-specific ratings, links to related studies.
- Best first use: flagship violent-crime intervention recall and comparison.
- Acquisition verification: DOJ's Developer Resources page lists a CrimeSolutions Programs API with JSON/CSV output and links dataset `6h3w-ci9p`. The Socrata resource endpoint candidate is `https://data.ojp.usdoj.gov/resource/6h3w-ci9p.json`; endpoint accessibility, live schema, pagination and update timestamps still need CI verification before source registration.
- Adapter work: an isolated, tested adapter and URL builder now exist on the audit branch. It normalizes programme/practice leads and preserves the source's raw rating as provenance only; it does not treat that rating as a VIDIK score or import effects. Runtime registration remains deliberately gated pending live endpoint/schema validation.
- Reuse: CrimeSolutions says its information is public domain subject to attribution and a disclaimer; preserve the exact profile URL and attribution.
- Limitations: US/justice-specific, not exhaustive; its homepage and rated-programs page carry notices that those pages are no longer being updated. Do not assume the API is current merely because it remains listed in DOJ developer documentation.
- Ratings: CrimeSolutions changed to outcome-specific program ratings from March 2025; retain each outcome and rating as source-specific evidence metadata. Its FAQ says its information is public domain with attribution and disclaimer requirements, but that FAQ page itself warns it is no longer updated; verify current terms on ingestion.
- Sources: https://www.justice.gov/developer ; https://crimesolutions.ojp.gov/ ; https://crimesolutions.ojp.gov/frequently-asked-questions

**Results First Clearinghouse (cross-sector social policy).**
- Why: 4,201 programs across behavioral health, criminal justice, education, and public health; a downloadable database; normalized descriptions, outcomes, settings, target populations, and links to source clearinghouses. Penn State's current page reports a last update of May 7, 2026. Verify the downloaded file's actual update date at ingestion, because the page also identifies stale constituent collections (including NREPP and Blueprints) and technical issues in TPP.
- Best first use: cross-sector intervention-name and program-lead acquisition; especially valuable for education, health, justice and social policy cases.
- Limitations: not an internet-wide search; its own page says cost and citation details are not collected in the searchable database. It aggregates source clearinghouses, so its records must retain original source provenance and must not be counted as independent evidence families. Some included collections are stale: NREPP stopped updating in 2018 and Blueprints became dormant in June 2025; the TPP Evidence Review collection is not updating due to technical issues.
- Source: https://evidence2impact.psu.edu/results-first-resources/clearing-house-database/

### Priority 2 — evaluation and implementation repositories

**OECD DAC Evaluation Resource Centre (DEReC).**
- Why: over 4,000 evaluation reports from development agencies, organized by topic, sector, country and agency; regularly updated.
- Best first use: retrieve implementation evaluations and programme outcome reports that scholarly indexes may not expose well.
- Limitations: report repository, not a normalized intervention registry; needs report-level extraction and deduplication.
- Source: https://www.oecd.org/en/about/programmes/dac-evaluation-resource-centre---derec.html

**IATI Datastore and development project data.**
- Why: structured activity, transaction and budget records across publishers; can reveal funded programmes, implementers, geography, dates and project documents.
- Best first use: implementation/project leads, funding flows, and cost-context—not causal effectiveness.
- Limitations: reporting completeness and field quality vary by publisher; project activity is not proof of impact. Preserve publisher, reporting date, activity identifier and source document.
- Source: https://datastore.codeforiati.org/

**UNDP open project data.**
- Why: project-level budget, expenditure, status, implementing organization, outputs, documents and location; API, CSV and IATI formats have been documented.
- Best first use: project implementation and resource records.
- Limitations: the public documentation page reports a last-updated date of 30-April-2018. Treat as a candidate only after endpoint freshness and current availability are independently verified.
- Source: https://open.undp.org/

### Priority 3 — experiments and trials

Evaluate public registries such as ClinicalTrials.gov (health), AEA RCT Registry, RIDIE, and EGAP. These can surface interventions and evaluations before journal publication. They must be tagged as planned, recruiting, ongoing, completed, or results-posted. Registration is not evidence of success. Test API terms, completeness, identifiers, and update cadence before adoption.

### Priority 4 — procurement, grants and service delivery

Expand the existing AusTender/OCDS direction and investigate:
- Canadian federal/provincial/municipal contract awards and grants;
- US federal award and contract datasets;
- UK Contracts Finder and grant award records;
- EU TED procurement notices and award data;
- local service inventories and program directories.

These sources can identify named delivery models, suppliers, contract scope, contract value, implementation locations and delivery dates. They are especially valuable for cost and feasibility. They must not be treated as effectiveness evidence.

### Priority 5 — practitioner and implementation material

Add targeted retrieval of official program manuals, implementation guides, operating standards, service specifications, funding guidelines, and evaluation appendices. These often describe the actual delivery mechanism more clearly than an abstract. Store document provenance and extract only bounded relevant passages; do not treat guidance as causal proof.

## Required common intervention-lead schema

Every adapter should emit a normalized lead with:
- stable source record ID and canonical URL;
- source publisher, source family, source role, retrieval timestamp and licence/terms;
- intervention/program name and aliases;
- mechanism/action, target problem/outcome, target population and setting;
- jurisdiction and transferability context;
- implementing organization and delivery partners;
- start/end dates, implementation status and scale;
- resources/cost fields with currency, period, scope and whether actual/budgeted/estimated;
- linked evaluations, trial registrations, reports and primary studies;
- extraction confidence and exact supporting text spans.

Missing fields remain unknown, never zero. Do not synthesize causal effects or costs from a title.

## Architecture work required before broad source expansion

1. Replace the hard per-case Crossref cap with a fair scheduler: reserve two primary query opportunities for every eligible case, allow overflow only after all registered cases have received their reservation, and keep the existing run-wide ceiling. Retries of the same query must be separately metered from distinct query variants. Tests must cover 50-case fairness, single-case retry behaviour, duplicate coalescing, and provider cooldown.
2. Add rejected-record samples to diagnostics: source record ID, title, bounded description excerpt, rejection stage, rejection reason, and adapter version. Current aggregate rejection counts are insufficient to fix extraction safely.
3. Build a source-role-aware adapter interface. Do not route program registries, project inventories, HTML manuals, evaluation repositories and CKAN catalogues through one generic extractor.
4. Preserve lead-only semantics. Intervention discovery must not import effect sizes, causal claims, or recommendation eligibility.
5. Add source-family independence and provenance deduplication. Aggregators and the underlying source they rehost must not count as independent evidence.
6. Run ablation tests: baseline sources; then one new source/channel at a time. Measure unique relevant intervention leads, precision, family coverage, time, provider requests, and licensing status.
7. Only promote a source after a live sample shows incremental relevant leads on multiple cases and its licensing/access conditions are approved.

## Immediate execution order

1. Resolve the current focused-test regression caused by the hard Crossref per-case cap. Do not change the expected retry behaviour merely to turn the test green.
2. Extract all 60 canonical per-case diagnostics from the last run that actually reached the battery and build a failure matrix. The current run 51423829958 stopped before the 60-case test.
3. Add bounded rejected-record samples and a source-adapter diagnostic contract.
4. Pilot Results First as a downloadable curated intervention registry and CrimeSolutions as a justice-specific curated registry. Start with the violent-crime flagship plus a stratified sample from education, health, housing and business.
5. Pilot DEReC and IATI as evaluation/implementation channels, not as intervention effectiveness sources.
6. Compare the new channels against the existing baseline using source ablation. Keep only sources with measured incremental value.
7. Repair extraction based on real rejected records, then run focused tests, live 12-case sample, canonical 60, and an independent random 60.

## Guardrails

- No merge or deployment from this branch without explicit approval.
- Do not lower relevance thresholds or the 60 STRONG target.
- Do not add a source solely because it is available.
- Do not infer that a programme works because it exists, was funded, or was registered.
- Do not use non-commercial sources in the commercial product without a documented compatible licence or approval.
- Keep the original source record, retrieval metadata, extraction rationale and audit trail.
