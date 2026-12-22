'use strict';

const { setRuntimeSourceCatalogue } = require('./source-registry');

const SOURCE_CATALOGUE_QUERY = `
  SELECT
    source_id, provider, jurisdiction, domain, capability_classes,
    access_method, endpoint_origin, query_templates, supported_formats,
    license, freshness_expectation, adapter_version, auth_requirement,
    auth_reference, rate_limit_min_interval_ms, concurrency_group,
    retry_after_policy, fallback_source_ids, enabled, catalogue_version,
    updated_at
  FROM public.vidik_source_catalogue
  ORDER BY source_id
`;

async function loadRuntimeSourceCatalogue(pool) {
  if (!pool || typeof pool.query !== 'function') {
    throw new Error('runtime-source-catalogue-database-pool-required');
  }
  const result = await pool.query(SOURCE_CATALOGUE_QUERY);
  const summary = setRuntimeSourceCatalogue(result.rows);
  return {
    mode: 'database',
    loaded: true,
    ...summary
  };
}

module.exports = { SOURCE_CATALOGUE_QUERY, loadRuntimeSourceCatalogue };
