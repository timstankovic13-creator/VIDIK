'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  SOURCE_REGISTRY,
  getRuntimeSourceRegistry,
  setRuntimeSourceCatalogue,
  clearRuntimeSourceCatalogue,
  sourceRegistry
} = require('../js/source-registry');
const { loadRuntimeSourceCatalogue } = require('../js/runtime-source-catalogue');
const { sourceIsAuthoritative, selectDefaultEvidenceSources } = require('../js/source-driven-evidence-discovery');

function databaseRows() {
  return SOURCE_REGISTRY.map(source => ({
    source_id: source.sourceId,
    provider: source.provider,
    jurisdiction: source.jurisdiction,
    domain: source.domain,
    capability_classes: source.discoveryTags || [],
    access_method: source.accessMethod,
    endpoint_origin: new URL(source.url).origin,
    query_templates: {},
    supported_formats: ['json'],
    license: source.license || null,
    freshness_expectation: null,
    adapter_version: '1',
    auth_requirement: 'public',
    auth_reference: null,
    rate_limit_min_interval_ms: source.requestIntervalMs || 0,
    concurrency_group: source.sourceId,
    retry_after_policy: 'respect',
    fallback_source_ids: [],
    enabled: source.enabled !== false,
    catalogue_version: 1,
    updated_at: '2026-12-22T00:00:00.000Z'
  }));
}

test('database source catalogue overlays runtime enablement and request budgets', () => {
  try {
    const rows = databaseRows();
    const openAlex = rows.find(row => row.source_id === 'openalex-works');
    openAlex.enabled = false;
    const core = rows.find(row => row.source_id === 'core-works');
    core.rate_limit_min_interval_ms = 4500;
    const result = setRuntimeSourceCatalogue(rows);
    assert.equal(result.sourceCount, SOURCE_REGISTRY.length);
    assert.equal(result.enabledSourceCount, SOURCE_REGISTRY.filter(source => source.enabled !== false).length - 1);
    assert.equal(getRuntimeSourceRegistry().find(source => source.sourceId === 'core-works').requestIntervalMs, 4500);
    assert.equal(getRuntimeSourceRegistry().find(source => source.sourceId === 'openalex-works').enabled, false);
    assert.equal(sourceRegistry({ domains: ['causal-evidence'] }).some(source => source.sourceId === 'openalex-works'), false);
    assert.equal(sourceIsAuthoritative({ sourceId: 'openalex-works' }), false);
  } finally {
    clearRuntimeSourceCatalogue();
  }
});

test('default evidence selection respects database-disabled sources', () => {
  const original = {
    OPENAIRE_API_TOKEN: process.env.OPENAIRE_API_TOKEN,
    OPENAIRE_CLIENT_ID: process.env.OPENAIRE_CLIENT_ID,
    OPENAIRE_CLIENT_SECRET: process.env.OPENAIRE_CLIENT_SECRET,
    CORE_API_KEY: process.env.CORE_API_KEY,
    CORE_COMMERCIAL_USE_APPROVED: process.env.CORE_COMMERCIAL_USE_APPROVED
  };
  try {
    process.env.OPENAIRE_API_TOKEN = 'test-token';
    process.env.CORE_API_KEY = 'test-key';
    process.env.CORE_COMMERCIAL_USE_APPROVED = 'true';
    const rows = databaseRows();
    rows.find(row => row.source_id === 'openaire-graph').enabled = false;
    rows.find(row => row.source_id === 'core-works').enabled = false;
    setRuntimeSourceCatalogue(rows);
    const selected = selectDefaultEvidenceSources({ interventionFamily: ['employment'] }, 'improve apprentice completion')
      .map(source => source.sourceId);
    assert.equal(selected.includes('openaire-graph'), false);
    assert.equal(selected.includes('core-works'), false);
  } finally {
    clearRuntimeSourceCatalogue();
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('runtime catalogue rejects missing, unknown and endpoint-mismatched rows atomically', () => {
  try {
    const rows = databaseRows();
    setRuntimeSourceCatalogue(rows);
    const before = getRuntimeSourceRegistry().find(source => source.sourceId === 'core-works').enabled;
    assert.throws(() => setRuntimeSourceCatalogue(rows.slice(1)), /missing-source/);
    const unknown = [...rows, { ...rows[0], source_id: 'unregistered-source' }];
    assert.throws(() => setRuntimeSourceCatalogue(unknown), /unregistered-source/);
    const mismatched = rows.map(row => ({ ...row }));
    mismatched.find(row => row.source_id === 'core-works').endpoint_origin = 'https://wrong.example';
    assert.throws(() => setRuntimeSourceCatalogue(mismatched), /parity-mismatch/);
    assert.equal(getRuntimeSourceRegistry().find(source => source.sourceId === 'core-works').enabled, before,
      'failed loads must not partially replace the current runtime catalogue');
  } finally {
    clearRuntimeSourceCatalogue();
  }
});

test('runtime catalogue loader reads the database table and applies the complete registry', async () => {
  try {
    const rows = databaseRows();
    let queryText = '';
    const state = await loadRuntimeSourceCatalogue({
      query: async sql => { queryText = sql; return { rows }; }
    });
    assert.match(queryText, /FROM public\.vidik_source_catalogue/);
    assert.equal(state.mode, 'database');
    assert.equal(state.loaded, true);
    assert.equal(state.sourceCount, SOURCE_REGISTRY.length);
  } finally {
    clearRuntimeSourceCatalogue();
  }
});


test('authenticated OpenAIRE overrides the anonymous catalogue interval with the authenticated budget', () => {
  const originalToken = process.env.OPENAIRE_API_TOKEN;
  const originalId = process.env.OPENAIRE_CLIENT_ID;
  const originalSecret = process.env.OPENAIRE_CLIENT_SECRET;
  try {
    process.env.OPENAIRE_API_TOKEN = 'test-token';
    delete process.env.OPENAIRE_CLIENT_ID;
    delete process.env.OPENAIRE_CLIENT_SECRET;
    const rows = databaseRows();
    rows.find(row => row.source_id === 'openaire-graph').rate_limit_min_interval_ms = 60000;
    setRuntimeSourceCatalogue(rows);
    const selected = selectDefaultEvidenceSources({ interventionFamily: ['employment'] }, 'improve apprentice completion');
    const openAire = selected.find(source => source.sourceId === 'openaire-graph');
    assert.ok(openAire);
    assert.equal(openAire.requestIntervalMs, 1000);
  } finally {
    clearRuntimeSourceCatalogue();
    if (originalToken === undefined) delete process.env.OPENAIRE_API_TOKEN;
    else process.env.OPENAIRE_API_TOKEN = originalToken;
    if (originalId === undefined) delete process.env.OPENAIRE_CLIENT_ID;
    else process.env.OPENAIRE_CLIENT_ID = originalId;
    if (originalSecret === undefined) delete process.env.OPENAIRE_CLIENT_SECRET;
    else process.env.OPENAIRE_CLIENT_SECRET = originalSecret;
  }
});


test('database catalogue cannot re-enable a source that code has hard-disabled for licensing', () => {
  try {
    const rows = databaseRows();
    rows.find(row => row.source_id === 'semantic-scholar-papers').enabled = true;
    assert.throws(() => setRuntimeSourceCatalogue(rows), /cannot-enable-code-disabled-source:semantic-scholar-papers/);
    assert.equal(getRuntimeSourceRegistry().find(source => source.sourceId === 'semantic-scholar-papers').enabled, false);
  } finally {
    clearRuntimeSourceCatalogue();
  }
});
