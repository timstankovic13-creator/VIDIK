# Federal Grants & Contributions → Outcome Evidence Bridge (experimental)

This isolated experiment tests whether Canada's federal transfer-payment disclosures can improve VIDIK's intervention and implementation universe and create better leads for independent outcome research.

## Source and data contract

- Dataset: [Proactive Disclosure - Grants and Contributions](https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013)
- Search interface: https://search.open.canada.ca/grants/
- Publisher: Treasury Board of Canada Secretariat
- Licence: Open Government Licence - Canada
- Update frequency: quarterly
- The published CSV resource is approximately 2.5 GB, so this experiment does not bulk-download it.
- The experimental adapter queries the CKAN DataStore resource by UUID with a hard maximum of 1,000 rows per request. All-column full-text queries are rejected on this large table, so acquisition uses allowlisted, field-specific queries.

## What it can contribute

Award-level fields include recipient legal/operating name and type, administering department, program purpose, project/agreement title, agreement value in CAD, foreign-currency amount where applicable, agreement dates, coverage, recipient location, project description, and expected results. Expected results are explicitly retained as intended—not measured—outcomes. Those fields can support intervention discovery, delivery-partner mapping, implementation period, and funding context.

## Non-negotiable evidence boundaries

A transfer-payment record establishes that an award was reported. It does **not** by itself establish that:
- the project was delivered as planned or completed;
- the amount was fully spent or is a recurring operating cost;
- a measured outcome changed;
- the intervention caused an outcome change; or
- the intervention is cost-effective.

Every normalized award remains `discovery-lead` / `potential`, with recommendation eligibility false. Evaluation follow-up queries are separate leads and must be independently retrieved and verified.

## Amendment and accounting safety

- The source publishes original awards and amendment versions as separate rows. The reported `agreement_value` is the total agreement value in CAD, not an incremental amendment delta.
- Each row retains `owner_org`, `agreement_number`, `ref_number`, `amendment_number`, and `amendment_date`; provenance links use the source's direct record URL where the department ID and reference number are present.
- Versions are grouped by department plus agreement number. The highest unique amendment number can be selected as the current version; if the identity or version order is incomplete, the group remains ambiguous.
- Agreement values are never summed across versions. This adapter reports version counts and deliberately does not compute a total funding amount.

## Validation stages

1. Offline schema/normalization, amendment grouping, and bounded DataStore contract tests.
2. Verify the live DataStore resource and a small bounded field-specific query.
3. Compare grant-derived leads with existing discovery on a blinded holdout.
4. Deduplicate by department, agreement number, reference number, recipient, project title, and time period.
5. Link award records to separately retrieved evaluations and measured outcomes; do not join on recipient name alone.
6. Measure incremental intervention-family coverage, useful implementation fields, evaluation follow-up yield, false positives, request cost, and provider failure rate.
7. Integrate only if the holdout shows net value without weakening relevance or evidence gates.

This branch does not modify the production source registry, recommendation eligibility, main, or deployment configuration.
