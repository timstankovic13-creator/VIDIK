'use strict';

const { validateSourceDescriptor, rankSources, DATA_DOMAINS } = require('./data-acquisition');

/** Governed discovery catalogue: entry points, not evidence claims. */
const SOURCE_REGISTRY = Object.freeze([
  {
    sourceId: 'ca-open-government', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'local-baseline', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['municipal','provincial','federal','health','safety','transport','housing','environment','crime','public-safety']
  },
  {
    sourceId: 'ca-program-discovery', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['municipal','provincial','federal','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ca-ontario-program-discovery', provider: 'Ontario Data Catalogue', jurisdiction: 'CA',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.ontario.ca/api/3/action/package_search?q=',
    requestIntervalMs: 1000, discoveryTags: ['ontario','municipal','provincial','programs','services','health','safety','transport','housing','environment','employment','education','business']
  },
  {
    sourceId: 'us-open-data-program-discovery', provider: 'Data.gov public Catalog JSON API', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'public-json-search-api',
    url: 'https://api.gsa.gov/technology/datagov/v4/search',
    discoveryTags: ['municipal','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'fema-hma-projects', provider: 'FEMA OpenFEMA Hazard Mitigation Assistance Projects', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v4/HazardMitigationAssistanceProjects',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'fema-hma-subapplications', provider: 'FEMA OpenFEMA HMA Subapplications (FEMA GO)', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v2/HmaSubapplications',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'fema-hma-project-site-inventories', provider: 'FEMA OpenFEMA HMA Project Site Inventories (FEMA GO)', jurisdiction: 'US',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'odata-api',
    url: 'https://www.fema.gov/api/open/v1/HmaSubapplicationsProjectSiteInventories',
    discoveryTags: ['flood','flooding','coastal','stormwater','mitigation','climate','resilience','drainage']
  },
  {
    sourceId: 'uk-gov-program-discovery', provider: 'GOV.UK Search API', jurisdiction: 'UK',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'govuk-search-api',
    url: 'https://www.gov.uk/api/search.json',
    discoveryTags: ['programs','services','health','safety','transport','housing','environment','crime','employment','education','business','digital','digital-access','internet','broadband','device','digital-inclusion','small-business','business']
  },
  {
    sourceId: 'uk-open-data-program-discovery', provider: 'UK Government Data Service', jurisdiction: 'UK',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://ckan.publishing.service.gov.uk/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'au-open-data-program-discovery', provider: 'Australian Government Data Catalogue', jurisdiction: 'AU',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.gov.au/data/api/3/action/package_search?q=',
    enabled: false, disabledReason: 'HTTP 503 for all 51 requests in the last certified 100-problem capture; re-enable only after live health validation.',
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'au-dewr-apprenticeship-support',
    provider: 'Australian Government Department of Employment and Workplace Relations',
    jurisdiction: 'AU', domain: 'intervention-universe', tier: 'official_publication',
    accessMethod: 'official-html-programme-page',
    url: 'https://www.dewr.gov.au/australian-apprenticeships/apprenticeship-support',
    license: 'CC BY 4.0 (DEWR website content; third-party material and marks excluded)',
    attribution: 'Commonwealth of Australia',
    requestIntervalMs: 2000, queryLimit: 1, updateFrequency: 'as-published',
    discoveryTags: ['apprenticeship','employment','workforce','training','construction','business','completion'],
    description: 'Official Australian Apprenticeships Incentive System and Apprentice Connect Australia Provider support information.'
  },
  {
    sourceId: 'au-austender-ocds', provider: 'Australian Government Department of Finance / AusTender',
    jurisdiction: 'AU', domain: 'cost-resource', tier: 'official_machine_readable',
    accessMethod: 'ocds-rest-api', url: 'https://api.tenders.gov.au/ocds/',
    license: 'CC BY 3.0 AU (Approach to Market materials excluded)',
    attribution: 'AusTender materials are released by the Department of Finance.',
    requestIntervalMs: 2000, updateFrequency: 'on-demand',
    queryTemplates: { dateSearchFields: ['contractPublished','contractStart','contractEnd','contractLastModified'], maxWindowDays: 1, excludedFields: ['tender.title','tender.documents'] },
    discoveryTags: ['procurement','contracts','supplier','cost','budget','agency','capital','services','business']
  },
  {
    sourceId: 'sa-open-data-program-discovery', provider: 'South Australian Government Data Directory',
    jurisdiction: 'SA', domain: 'intervention-universe', tier: 'official_machine_readable',
    accessMethod: 'ckan-action-api', url: 'https://data.sa.gov.au/data/api/3/action/package_search?q=',
    licensePolicy: 'package-allowlist', allowedLicenseIds: ['cc-by','cc-by-4.0','cc0','cc-zero','odc-pddl'],
    queryLimit: 2, requestIntervalMs: 1000,
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'vic-open-data-program-discovery', provider: 'DataVic Victorian Government Data Catalogue',
    jurisdiction: 'VIC', domain: 'intervention-universe', tier: 'official_machine_readable',
    accessMethod: 'ckan-action-api', url: 'https://discover.data.vic.gov.au/api/3/action/package_search?q=',
    licensePolicy: 'package-allowlist', allowedLicenseIds: ['cc-by','cc-by-4.0','cc0','cc-zero','odc-pddl'],
    queryLimit: 2, requestIntervalMs: 1000,
    discoveryTags: ['municipal','state','programs','services','health','safety','transport','housing','environment','crime','employment','education','business']
  },
  {
    sourceId: 'nz-open-data-program-discovery', provider: 'New Zealand Government Data Service', jurisdiction: 'NZ',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://catalogue.data.govt.nz/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ie-open-data-program-discovery', provider: 'Ireland Open Data Portal', jurisdiction: 'IE',
    domain: 'intervention-universe', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://data.gov.ie/api/3/action/package_search?q=',
    discoveryTags: ['municipal','local-government','programs','services','health','safety','transport','housing','environment','crime','public-safety','employment','education','business']
  },
  {
    sourceId: 'ca-procurement-program-discovery', provider: 'Government of Canada Open Government Portal', jurisdiction: 'CA',
    domain: 'cost-resource', tier: 'official_machine_readable', accessMethod: 'ckan-action-api',
    url: 'https://open.canada.ca/data/en/api/3/action/package_search?q=',
    license: 'Open Government Licence - Canada', updateFrequency: 'varies', discoveryTags: ['procurement','programs','services','cost','budget','municipal','health','safety','transport','housing','environment','employment','education','business']
  },
  {
    sourceId: 'oecd-local-data', provider: 'OECD Local Data Portal', jurisdiction: 'international',
    domain: 'population-equity', tier: 'official_structured', accessMethod: 'sdmx-api',
    url: 'https://sdmx.oecd.org/public/rest/data/OECD.CFE.EDS/',
    discoveryTags: ['municipal','demography','housing','services','transport','environment','economy','labour','finance','crime','public-safety']
  },
  {
    sourceId: 'world-bank-indicators', provider: 'World Bank', jurisdiction: 'international',
    domain: 'comparator-innovation', tier: 'official_structured', accessMethod: 'indicators-api',
    url: 'https://api.worldbank.org/v2/indicator',
    discoveryTags: ['development','poverty','health','economy','education','environment','subnational','crime','public-safety']
  },
  {
    sourceId: 'semantic-scholar-papers', provider: 'Semantic Scholar Academic Graph', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'paper-search-api',
    url: 'https://api.semanticscholar.org/graph/v1/paper/search', requestIntervalMs: 1000,
    license: 'Default API terms are non-commercial; disabled pending expanded commercial license', enabled: false,
    discoveryTags: ['research','literature','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','health','housing','environment','employment','education','business','mobility','climate','accessibility']
  },
  {
    sourceId: 'openalex-works', provider: 'OpenAlex', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'works-api',
    url: 'https://api.openalex.org/works?search=',
    discoveryTags: ['research','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','hot-spots','focused-deterrence','health','housing','environment','employment','education','business']
  },
  {
    sourceId: 'core-works', provider: 'CORE Open Access Research Aggregator', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'core-v3-works-search-api',
    url: 'https://api.core.ac.uk/v3/search/works/',
    requestIntervalMs: 2000,
    licensePolicy: 'commercial-approval-required; per-record content terms apply',
    discoveryTags: ['research','literature','interventions','causal','systematic-review','implementation','crime','violent-crime','justice','policing','violence','public-safety','health','housing','environment','employment','education','business','mobility','climate','accessibility','procurement']
  },
  {
    sourceId: 'pubmed-eutils', provider: 'U.S. National Library of Medicine / NCBI', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'eutils-api',
    url: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=',
    requestIntervalMs: 1000,
    licensePolicy: 'public bibliographic metadata; abstracts subject to NLM/record-level reuse terms',
    discoveryTags: ['research','causal','clinical','health','mental-health','opioid','public-health','implementation','disease','patient','medical','healthcare','addiction','substance-use','overdose']
  },
  {
    sourceId: 'crossref-works', provider: 'Crossref', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'works-api',
    url: 'https://api.crossref.org/v1/works',
    license: 'CC0 bibliographic metadata; abstracts remain publisher/author copyrighted',
    discoveryTags: ['research','literature','bibliographic','causal','implementation','systematic-review','crime','violence','housing','health','environment','employment','education','business']
  },
  {
    sourceId: 'openaire-graph', provider: 'OpenAIRE Graph', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'graph-v4-search-api',
    url: 'https://api.openaire.eu/graph/v4/research-products',
    requestIntervalMs: 60000,
    license: 'CC-BY OpenAIRE metadata; attribution required; raw graph data must not be redistributed',
    discoveryTags: ['research','literature','causal','implementation','systematic-review','crime','violence','housing','health','environment','employment','education','business','mobility','climate','accessibility','procurement']
  },
  {
    sourceId: 'europe-pmc', provider: 'Europe PMC', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'rest-literature-search-api', requestIntervalMs: 1000,
    url: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
    discoveryTags: ['research','clinical','health','mental-health','opioid','public-health','hospital','patient','disability','accessibility','implementation']
  },
  {
    sourceId: 'who-gho-odata', provider: 'World Health Organization Global Health Observatory', jurisdiction: 'international',
    domain: 'population-equity', tier: 'official_structured', accessMethod: 'odata-api',
    url: 'https://ghoapi.azureedge.net/api/',
    discoveryTags: ['health','public-health','mortality','disease','environment','mental-health','opioid','population','equity']
  },
  {
    sourceId: 'civic-experiment-registry', provider: 'The Experiment Society Public Registry of Civic Experiments',
    jurisdiction: 'international', domain: 'causal-evidence', tier: 'independent_causal_research',
    accessMethod: 'public-json-experiment-registry', url: 'https://www.experimentsociety.org/api/registry',
    license: 'CC BY 4.0; attribute The Experiment Society and link to the Public Registry',
    attribution: 'The Experiment Society (2026), Public Registry of Civic Experiments',
    requestIntervalMs: 1500, queryLimit: 1, updateFrequency: 'CDN-cached; registry updated regularly',
    discoveryTags: ['municipal','civic','public-safety','crime','violence','housing','transport','mobility','education','health','public-health','employment','tax','revenue','environment','energy','social-welfare','economic-support','public-service','government','policy-evaluation']
  },
  {
    sourceId: 'campbell-evidence', provider: 'Campbell Collaboration', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'review-index',
    url: 'https://www.campbellcollaboration.org/', license: 'CC-BY 4.0 for Campbell Systematic Reviews; retain attribution and source link',
    attribution: 'Campbell Collaboration; individual review authors retain copyright', requestIntervalMs: 1500,
    discoveryTags: ['crime','justice','social-welfare','education','climate','disability','business','violence','health','housing','employment','public-safety','mobility','environment']
  },
  {
    sourceId: 'campbell-crime-justice', provider: 'Campbell Collaboration Crime and Justice', jurisdiction: 'international',
    domain: 'causal-evidence', tier: 'independent_causal_research', accessMethod: 'review-index',
    url: 'https://www.campbellcollaboration.org/crime/reviews/',
    discoveryTags: ['violent-crime','crime','policing','hot-spots','focused-deterrence','violence','public-safety','justice']
  }
]);

let runtimeCataloguePolicy = null;

function getRuntimeSourceRegistry() {
  if (!runtimeCataloguePolicy) return SOURCE_REGISTRY;
  return SOURCE_REGISTRY.map(source => Object.freeze({
    ...source,
    ...(runtimeCataloguePolicy.get(source.sourceId) || {})
  }));
}

function setRuntimeSourceCatalogue(rows) {
  if (!Array.isArray(rows)) throw new Error('runtime-source-catalogue-rows-required');
  const byId = new Map();
  for (const row of rows) {
    if (!row || typeof row.source_id !== 'string' || !row.source_id) {
      throw new Error('runtime-source-catalogue-source-id-required');
    }
    if (byId.has(row.source_id)) throw new Error('runtime-source-catalogue-duplicate-source:' + row.source_id);
    byId.set(row.source_id, row);
  }
  const expectedIds = new Set(SOURCE_REGISTRY.map(source => source.sourceId));
  for (const source of SOURCE_REGISTRY) {
    if (!byId.has(source.sourceId)) throw new Error('runtime-source-catalogue-missing-source:' + source.sourceId);
  }
  for (const sourceId of byId.keys()) {
    if (!expectedIds.has(sourceId)) throw new Error('runtime-source-catalogue-unregistered-source:' + sourceId);
  }

  const nextPolicy = new Map();
  for (const source of SOURCE_REGISTRY) {
    const row = byId.get(source.sourceId);
    const expectedOrigin = new URL(source.url).origin;
    const parity = [
      ['provider', source.provider],
      ['jurisdiction', source.jurisdiction],
      ['domain', source.domain],
      ['access_method', source.accessMethod],
      ['endpoint_origin', expectedOrigin]
    ];
    for (const [field, expected] of parity) {
      if (row[field] !== expected) {
        throw new Error('runtime-source-catalogue-parity-mismatch:' + source.sourceId + ':' + field);
      }
    }
    if (typeof row.enabled !== 'boolean') throw new Error('runtime-source-catalogue-enabled-invalid:' + source.sourceId);
    if (source.enabled === false && row.enabled === true) {
      throw new Error('runtime-source-catalogue-cannot-enable-code-disabled-source:' + source.sourceId);
    }
    const interval = Number(row.rate_limit_min_interval_ms);
    if (!Number.isInteger(interval) || interval < 0) throw new Error('runtime-source-catalogue-rate-limit-invalid:' + source.sourceId);
    const authRequirement = String(row.auth_requirement || 'public');
    if (!['public','api-key','oauth','institutional'].includes(authRequirement)) {
      throw new Error('runtime-source-catalogue-auth-requirement-invalid:' + source.sourceId);
    }
    const retryAfterPolicy = String(row.retry_after_policy || 'respect');
    if (!['respect','provider-default','not-applicable'].includes(retryAfterPolicy)) {
      throw new Error('runtime-source-catalogue-retry-policy-invalid:' + source.sourceId);
    }
    const fallbackSourceIds = Array.isArray(row.fallback_source_ids) ? row.fallback_source_ids : [];
    for (const fallbackId of fallbackSourceIds) {
      if (!expectedIds.has(fallbackId)) throw new Error('runtime-source-catalogue-unknown-fallback:' + source.sourceId + ':' + fallbackId);
    }
    nextPolicy.set(source.sourceId, {
      enabled: row.enabled,
      requestIntervalMs: interval,
      license: row.license ?? source.license ?? null,
      adapterVersion: String(row.adapter_version || source.adapterVersion || '1'),
      authRequirement,
      authReference: row.auth_reference || null,
      concurrencyGroup: String(row.concurrency_group || source.sourceId),
      retryAfterPolicy,
      fallbackSourceIds: [...fallbackSourceIds],
      capabilityClasses: Array.isArray(row.capability_classes) ? [...row.capability_classes] : [],
      queryTemplates: row.query_templates && typeof row.query_templates === 'object' ? row.query_templates : {},
      supportedFormats: Array.isArray(row.supported_formats) ? [...row.supported_formats] : ['json'],
      freshnessExpectation: row.freshness_expectation == null ? null : String(row.freshness_expectation),
      catalogueVersion: Number(row.catalogue_version || 1),
      catalogueUpdatedAt: row.updated_at || null
    });
  }

  runtimeCataloguePolicy = nextPolicy;
  const disabledSourceIds = [...nextPolicy.entries()].filter(([, policy]) => !policy.enabled).map(([sourceId]) => sourceId);
  return {
    sourceCount: nextPolicy.size,
    enabledSourceCount: nextPolicy.size - disabledSourceIds.length,
    disabledSourceIds
  };
}

function clearRuntimeSourceCatalogue() {
  runtimeCataloguePolicy = null;
}

function sourceRegistry({domains = DATA_DOMAINS, tags = [], jurisdiction = null} = {}) {
  const wanted = new Set(domains);
  const tagSet = new Set(tags.map(tag => String(tag).toLowerCase()));
  return rankSources(getRuntimeSourceRegistry().filter(source =>
    source.enabled !== false && wanted.has(source.domain) &&
    (!jurisdiction || source.jurisdiction === jurisdiction || source.jurisdiction === 'international' ||
      (jurisdiction === 'AU' && ['ACT','NSW','NT','QLD','SA','TAS','VIC','WA'].includes(source.jurisdiction))) &&
    (!tagSet.size || source.discoveryTags.some(tag => tagSet.has(tag.toLowerCase())))
  ));
}

function validateRegistry() {
  return SOURCE_REGISTRY.map(source => {
    try { validateSourceDescriptor(source); return { sourceId: source.sourceId, valid: true }; }
    catch (error) { return { sourceId: source.sourceId, valid: false, error: error.message }; }
  });
}

module.exports = { SOURCE_REGISTRY, getRuntimeSourceRegistry, setRuntimeSourceCatalogue, clearRuntimeSourceCatalogue, sourceRegistry, validateRegistry };
