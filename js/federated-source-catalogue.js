'use strict';

/**
 * Federated expansion inventory. These are discovery leads, NOT active
 * connectors or evidence. Activation requires an adapter, licensing review,
 * rate policy, provenance mapping and focused tests.
 */
const FEDERATED_SOURCE_CANDIDATES = Object.freeze([
  {
    candidateId: 'us-epa-envirofacts', provider: 'US Environmental Protection Agency', jurisdiction: 'US',
    roles: ['local-baseline', 'problem-outcome', 'constraints-feasibility'],
    evidenceRole: 'environmental-baseline-and-compliance-context', candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-api-documented', accessMethod: 'epa-envirofacts-rest',
    discoveryUrl: 'https://www.epa.gov/enviro/envirofacts-data-service-api',
    apiRoot: 'https://data.epa.gov/dmapservice/', integrationState: 'adapter-not-implemented',
    ingestionAllowed: false,
    gate: 'Implement schema-aware queries, pagination and dataset provenance; baseline/outcome only by default.'
  },
  {
    candidateId: 'us-nih-reporter', provider: 'US National Institutes of Health RePORTER', jurisdiction: 'US',
    roles: ['intervention-universe', 'implementation'],
    evidenceRole: 'funded-research-project-lead', candidateDiscovery: 'project-lead-only', causalEffectEvidence: false,
    reuseStatus: 'record-level-review-required',
    accessState: 'public-api-documented', accessMethod: 'nih-reporter-search-api',
    discoveryUrl: 'https://api.reporter.nih.gov/',
    apiRoot: 'https://api.reporter.nih.gov/v2/projects/search', requestIntervalMs: 1000,
    integrationState: 'adapter-not-implemented', ingestionAllowed: false,
    gate: 'Implement POST search and pagination; respect one request per second; distinguish funded projects from outcome evidence and verify record-level reuse terms.'
  },
  {
    candidateId: 'us-census-qwi', provider: 'US Census Bureau Quarterly Workforce Indicators', jurisdiction: 'US',
    roles: ['local-baseline', 'population-equity', 'problem-outcome'],
    evidenceRole: 'workforce-outcome-and-equity-baseline', candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-api-documented', accessMethod: 'census-qwi-api',
    discoveryUrl: 'https://www.census.gov/data/developers/data-sets/qwi.html',
    apiRoot: 'https://api.census.gov/data/timeseries/qwi/', integrationState: 'adapter-not-implemented',
    ingestionAllowed: false,
    gate: 'Requires a Census API key; preserve geography, industry, worker-demographic and time-series dimensions; baseline/outcome only.'
  },
  {
    candidateId: 'ca-grants-contributions-awards', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    roles: ['implementation', 'cost-resource', 'programme-delivery-context'],
    evidenceRole: 'historical-transfer-payment-award-and-recipient-context', candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-dataset-documented', accessMethod: 'open-canada-grants-contributions-dataset',
    discoveryUrl: 'https://open.canada.ca/data/en/dataset/432527ab-7aac-45b5-81d6-7597107a7013',
    resourceUrl: 'https://open.canada.ca/data/dataset/432527ab-7aac-45b5-81d6-7597107a7013/resource/1d15a62f-5656-49ad-8c88-f40ce689d831/download/grants.csv',
    schemaUrl: 'https://open.canada.ca/data/recombinant-published-schema/grants.json',
    dictionaryUrl: 'https://open.canada.ca/data/recombinant-published-dictionary/grants',
    apiRoot: 'https://open.canada.ca/data/en/api/3/action/',
    resourceFormat: 'csv', resourceSizeBytes: 2458439112, resourceUpdatedAt: '2026-12-04',
    stableRecordKey: ['ref_number', 'amendment_number'],
    amountField: 'agreement_value', amountCurrency: 'CAD',
    licence: 'Open Government Licence - Canada',
    reuseStatus: 'Open Government Licence - Canada; attribution and licence exclusions apply',
    integrationState: 'streaming-adapter-and-data-minimization-review-required', ingestionAllowed: false,
    gate: 'The official CSV is approximately 2.46 GB. Implement bounded streaming and selective filtering, not whole-file in-memory loading. Preserve ref_number plus amendment_number as the versioned record key; correctly handle amendments and terminations. Normalize agreement_value as CAD. Exclude Business Number and unnecessary recipient identifiers from VIDIK storage; review recipient privacy exclusions. Expected results are intended outcomes, not observed outcomes. Awards establish transfer-payment activity and reported amounts only; never infer programme effectiveness or treat award records as intervention options.'
  },  {
    candidateId: 'ca-statcan-lode', provider: 'Statistics Canada Linkable Open Data Environment', jurisdiction: 'CA',
    roles: ['local-baseline', 'population-equity', 'geospatial-context'],
    accessState: 'catalogue-discovery', accessMethod: 'lode-dataset-discovery',
    discoveryUrl: 'https://www.statcan.gc.ca/en/developers/wds',
    integrationState: 'api-and-reuse-review', ingestionAllowed: false,
    gate: 'Confirm current LODE distribution/API access and dataset-specific licence before implementation.'
  },
  {
    candidateId: 'ca-business-benefits-finder', provider: 'Innovation, Science and Economic Development Canada', jurisdiction: 'CA',
    roles: ['intervention-universe', 'cost-resource', 'implementation'],
    evidenceRole: 'business-programme-catalogue-lead', candidateDiscovery: 'programme-lead-only', causalEffectEvidence: false,
    accessState: 'public-download-documented', accessMethod: 'open-canada-xlsx-download',
    discoveryUrl: 'https://open.canada.ca/data/en/dataset/4e75337e-70d0-4ed7-92d1-3b85192ec6b1',
    resourceUrl: 'https://open.canada.ca/data/dataset/4e75337e-70d0-4ed7-92d1-3b85192ec6b1/resource/d07f854d-1cac-4f18-b4f4-5b3c4c7ffa21/download/ic_programs_and_services__ic_programmes_et_services_2025_07.xlsx',
    resourceFormat: 'xlsx', resourceUpdatedAt: '2025-07-17',
    license: 'Open Government Licence - Canada',
    reuseStatus: 'Commercial reuse permitted subject to attribution and licence exclusions',
    attribution: 'Contains information licensed under the Open Government Licence – Canada.',
    integrationState: 'workbook-schema-and-parser-validation-required',
    ingestionAllowed: false,
    gate: 'Validate workbook sheets, bilingual field mappings, record identity and current programme status; implement bounded XLSX ingestion with attribution and record provenance before activation. Programme listings are leads only, not causal evidence.'
  },
  {
    candidateId: 'uk-find-a-grant', provider: 'UK Government', jurisdiction: 'UK',
    roles: ['intervention-universe', 'cost-resource', 'implementation'],
    evidenceRole: 'authorized-grant-opportunity-discovery', candidateDiscovery: 'authorized-interface-only', causalEffectEvidence: false,
    accessState: 'controlled-integration', accessMethod: 'find-a-grant',
    discoveryUrl: 'https://www.find-government-grants.service.gov.uk/',
    integrationState: 'third-party-api-not-verified', ingestionAllowed: false,
    gate: 'Obtain an authorized interface and reuse terms before automated ingestion.'
  },
  {
    candidateId: 'au-qld-open-data', provider: 'Queensland Government Open Data Portal', jurisdiction: 'AU',
    roles: ['local-baseline', 'problem-outcome', 'population-equity', 'intervention-universe', 'implementation', 'cost-resource', 'geospatial-context'],
    evidenceRole: 'government-dataset-and-programme-discovery-lead', candidateDiscovery: 'dataset-lead-only', causalEffectEvidence: false,
    accessState: 'public-catalogue-api-documented', accessMethod: 'ckan-action-api',
    discoveryUrl: 'https://www.data.qld.gov.au/about',
    apiRoot: 'https://www.data.qld.gov.au/api/action/', integrationState: 'adapter-supported-generic-ckan; live-health-and-record-licence-validation-required',
    ingestionAllowed: false, licensePolicy: 'package-level-review-required',
    gate: 'Use CKAN package_search for catalogue discovery only. Validate live API health, dataset-level licence, resource format, update date, geographic coverage and provenance before ingestion. Catalogue results are leads, not intervention effectiveness or causal evidence.'
  },
  {
    candidateId: 'au-nsw-data-nsw', provider: 'New South Wales Government Data.NSW', jurisdiction: 'AU',
    roles: ['local-baseline', 'problem-outcome', 'population-equity', 'intervention-universe', 'implementation', 'cost-resource', 'geospatial-context'],
    evidenceRole: 'government-dataset-and-programme-discovery-lead', candidateDiscovery: 'dataset-lead-only', causalEffectEvidence: false,
    accessState: 'public-catalogue-api-documented', accessMethod: 'ckan-action-api',
    discoveryUrl: 'https://www.data.nsw.gov.au/open-data/learn-about-datansw-open-data-portal',
    apiRoot: 'https://data.nsw.gov.au/data/api/action/', integrationState: 'adapter-supported-generic-ckan; live-health-and-record-licence-validation-required',
    ingestionAllowed: false, licensePolicy: 'package-level-review-required',
    gate: 'Use the documented CKAN catalogue API for dataset discovery only. Validate live API health, dataset-level Creative Commons or other reuse terms, resource format, update date, geographic coverage and provenance before ingestion. Exclude datasets without an explicit reusable licence; catalogue results are leads, not causal evidence.'
  },
  {
    candidateId: 'au-austender-ocds', provider: 'Australian Government Department of Finance AusTender', jurisdiction: 'AU',
    roles: ['cost-resource', 'implementation', 'programme-delivery-context'],
    evidenceRole: 'public-procurement-contract-notice-amendment-and-supplier-cost-context',
    candidateDiscovery: false, causalEffectEvidence: false,
    accessState: 'public-api-documented-auth-and-rate-limit-validation-required', accessMethod: 'austender-ocds-rest',
    discoveryUrl: 'https://github.com/austender/austender-ocds-api',
    apiRoot: 'https://api.tenders.gov.au/ocds/', resourceFormat: 'ocds-json',
    licence: 'CC BY 3.0 Australia (verify response-level licence and attribution requirements)',
    integrationState: 'adapter-not-implemented', ingestionAllowed: false,
    gate: 'Use the documented OCDS findById and findByDates endpoints for procurement contract notices and amendments only. Confirm current authentication, rate limits, date-window bounds, response pagination/completeness and response-level licence before ingestion. Preserve OCID, contract notice IDs, award/contract/amendment relationships, supplier and procuring-entity provenance, currencies and effective dates. Procurement awards establish contracted spend and supplier context, not intervention effectiveness, programme outcomes or causal effects. Apply CC BY 3.0 AU attribution only after confirming the licence in the returned records.'
  }
]);

function federatedSourceCandidates({ jurisdiction = null, roles = [] } = {}) {
  const requestedRoles = new Set(roles.map(role => String(role).toLowerCase()));
  return FEDERATED_SOURCE_CANDIDATES.filter(candidate =>
    (!jurisdiction || candidate.jurisdiction === jurisdiction) &&
    (!requestedRoles.size || candidate.roles.some(role => requestedRoles.has(role)))
  ).map(candidate => ({ ...candidate, roles: [...candidate.roles] }));
}

module.exports = { FEDERATED_SOURCE_CANDIDATES, federatedSourceCandidates };
