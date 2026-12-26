# Radical Evidence Engine Experiment

## Why this branch exists

This is a deliberately independent research track, based on the protected main baseline `0c44b8dd5032460d4cbf5a1fcc9244bb0e27b98c`. It does not modify production paths, main, deployments, or existing PRs.

The accumulated failure evidence says that provider availability is only one failure class. We have also seen empty retrieval, weak query coverage, extraction rejection, false-positive intervention records, missing intervention families, and cases where evidence exists but cannot be transported to the target jurisdiction. Therefore this experiment changes the unit of design from **provider query** to **decision-relevant evidence requirement**.

## Hypotheses to test (competing, not assumed truths)

1. **Requirement compiler / evidence-first planning.** Compile a decision into explicit evidence questions before retrieval: outcome baseline, candidate interventions, mechanism, causal effect, implementation, cost, capacity, equity, legal authority, local fit, uncertainty and counter-evidence. Every requirement has a type, geography, time horizon, acceptable evidence classes and a stopping rule.
2. **Intervention-first discovery.** Search for real programs, implemented policies, budget lines, grants and procurement activity first; then find evaluations and outcomes for those interventions. This reverses the current literature-query-first bias.
3. **Mechanism-first discovery.** Decompose the problem into causal mechanisms (e.g. victimization risk, weapon access, retaliation, guardianship, service access) and search for interventions addressing each mechanism. Avoid assuming taxonomy labels are the intervention universe.
4. **Source-native adapters.** Query each source using its native vocabulary, facets, structured fields, pagination and identifiers. Don't force all sources through one generic `q=problem words` interface. Preserve raw records and source schema versions.
5. **Graph expansion.** Start from high-quality seed records and traverse references, citations, linked grants, funders, agencies, program implementers, contracts and outcome datasets. Europe PMC's references, grants and annotations are a concrete example; PMC OAI-PMH also provides reusable full text under appropriate rights.
6. **Hybrid retrieval tournament.** Run small independent retrieval arms: exact phrase/BM25, synonym/controlled vocabulary, mechanism query, intervention-family query, geography/program query, citation/reference expansion and (where available) semantic retrieval. Fuse ranked results using Reciprocal Rank Fusion rather than comparing incomparable provider scores. Allocate further requests only to arms producing novel, relevant evidence.
7. **Evidence-atom extraction.** Extract claims/passages, not just documents or candidate titles. An atom records intervention, comparator, outcome, estimate, uncertainty, population, setting, time, design, source passage and provenance. Separate "this program exists" from "this program works" and from "it works here".

## Architecture alternatives to run as a tournament

| Strategy | Primary unit | Strength | Main risk |
|---|---|---|---|
| Current baseline | provider query | Existing behavior/control | Query and schema bottlenecks |
| A: requirement compiler | evidence requirement | Explicit completeness and stopping | Requirements may be over-specified |
| B: intervention-first | program / policy | Finds implementable options and real-world costs | May miss novel/unregistered interventions |
| C: mechanism-first | causal mechanism | Better coverage beyond current taxonomies | Mechanism mapping can hallucinate |
| D: source-native | source schema | Better recall from structured catalogues | Adapter maintenance |
| E: graph expansion | linked entity / citation | Multi-hop evidence and provenance | Graph hubs and citation bias |
| F: hybrid tournament | ranked retrieval arm | Robust retrieval diversity | More compute; fusion can preserve noise |

No strategy is promoted because it sounds sophisticated. The same frozen problems, timeouts, source budget and provider snapshot must be used for all arms.

## Experimental protocol

- Freeze the main baseline and retain a copy of its outputs.
- Use a stratified unseen holdout set, not only the hand-built canonical 60.
- Include adversarial cases: ambiguous wording, local-only interventions, non-English/local terminology, sparse jurisdictions, cross-sector problems, conflicting evidence and no-evidence cases.
- Replay captured provider responses for deterministic tests; separately run a small live canary for current provider health.
- Record per arm: candidate precision, candidate recall against independently curated reference sets, intervention-family recall, unique useful evidence atoms, claim extraction accuracy, jurisdiction transportability, cost/resource coverage, equity coverage, time, request count, 429 rate, and correct abstention.
- Report failure stage separately: plan, retrieval, parse, extraction, relevance, evidence quality, transportability, synthesis.
- Never change grading thresholds to make an arm pass. No source success is inferred from a green test that only verifies graceful failure.
- First run small, fast 8–12 case experiments. Only the best distinct strategies advance to a larger blinded holdout. Do not burn 60 x multi-minute timeouts to compare query planners.

## Decision rules

A candidate architecture must improve at least one primary quality metric (precision/recall/evidence-atom quality) without materially regressing the others, and must explain why. Provider errors are reported separately from relevance and extraction defects. A "no defensible answer" result is a correct outcome when evidence is genuinely absent; it is not a successful discovery result.

## Initial implementation in this branch

- `strategy-tournament.js`: pure, provider-agnostic planning and ranked-result fusion primitives for comparing strategy arms.
- `strategy-tournament.test.js`: deterministic tests for diversification, evidence requirements and rank fusion.
- This is an isolated prototype, not production integration. No claims of live retrieval improvement are made.

## External technical leads worth testing

- Reciprocal Rank Fusion can combine lexical and semantic rankings without requiring their raw scores to be calibrated; test it against VIDIK's current ordering rather than assuming it wins. [Elastic's hybrid retrieval evaluation](https://www.elastic.co/search-labs/blog/improving-information-retrieval-elastic-stack-hybrid)
- Europe PMC provides a broad REST API, open-access full text, reference links, citation networks, grant data and text-mined annotations. [API documentation](https://dev.europepmc.org/RestfulWebService) and [developer resources](https://dev.europepmc.org/developers).
- PMC OAI-PMH offers metadata broadly and reusable full text where rights permit, with documented request-rate limits. [PMC OAI-PMH](https://pmc.ncbi.nlm.nih.gov/tools/oai).
- OpenAlex supports works, authors, sources, institutions, topics, filters, search and graph-like linked entities. Its free usage and API limits must be respected. [API reference](https://help.openalex.org/api/).
- Crossref is bibliographic metadata and funding/license/update metadata, not a causal evidence database. [REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/).

## Explicit non-goals

- No production source registry changes.
- No weakening relevance or evidence gates.
- No copying the large candidate branch wholesale.
- No merging or deployment.
- No claim that more queries or more providers automatically mean better evidence.
