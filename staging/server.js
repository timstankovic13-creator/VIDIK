'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
let Pool;

function getPostgresPoolClass() {
  if (!Pool) {
    ({ Pool } = require('pg'));
  }
  return Pool;
}
const { executeFullCapacityDecision } = require('../js/decision-discovery-execution');
const { buildWorkspaceContext, workspaceOutputTemplate } = require('../js/domain-workspaces');
const { loadRuntimeSourceCatalogue } = require('../js/runtime-source-catalogue');
const { SOURCE_REGISTRY } = require('../js/source-registry');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 8080);
const VERSION = '9.2.0';

let ready = false;
let pool = null;
let runtimeSourceCatalogueState = { mode: 'pending', loaded: false, sourceCount: 0, enabledSourceCount: 0, disabledSourceIds: [], error: null };

function databaseConfigured() {
  return typeof process.env.VIDIK_DATABASE_URL === 'string' && /^postgres(?:ql)?:\/\//i.test(process.env.VIDIK_DATABASE_URL);
}

function databaseSslConfig() {
  if (!databaseConfigured()) return false;
  const url = process.env.VIDIK_DATABASE_URL;
  const match = url.match(/[?&]sslmode=([^&]+)/i);
  if (!match) return false;
  const mode = decodeURIComponent(match[1]).toLowerCase();
  if (mode === 'disable') return false;
  if (mode === 'verify-ca' || mode === 'verify-full') return { rejectUnauthorized: true };
  return { rejectUnauthorized: false };
}

function getPool() {
  if (!databaseConfigured()) return null;
  if (!pool) {
    const PostgresPool = getPostgresPoolClass();
    pool = new PostgresPool({
      connectionString: process.env.VIDIK_DATABASE_URL,
      ssl: databaseSslConfig(),
      connectionTimeoutMillis: 5000,
      statement_timeout: 5000,
      max: 2,
    });
  }
  return pool;
}

async function databaseStatus() {
  const db = getPool();
  if (!db) return { configured: false, reachable: false, reason: 'VIDIK_DATABASE_URL_NOT_CONFIGURED' };
  const client = await db.connect();
  try {
    const result = await client.query(`
      SELECT
        current_setting('server_version_num')::int AS server_version_num,
        COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false) AS tls_active,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'vidik_decisions') AS decisions_table,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'vidik_outcomes') AS outcomes_table,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'vidik_audit_events') AS audit_table,
        EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'vidik_source_catalogue') AS source_catalogue_table
    `);
    const row = result.rows[0];
    const schemaReady = row.decisions_table && row.outcomes_table && row.audit_table && row.source_catalogue_table;
    return {
      configured: true,
      reachable: true,
      tlsActive: row.tls_active,
      connectionMode: row.tls_active ? 'tls' : 'render-private-network',
      postgresqlMajor: Math.floor(row.server_version_num / 10000),
      schemaReady,
      requiredTables: {
        vidik_decisions: row.decisions_table,
        vidik_outcomes: row.outcomes_table,
        vidik_audit_events: row.audit_table,
        vidik_source_catalogue: row.source_catalogue_table,
      },
    };
  } finally {
    client.release();
  }
}

async function healthPayload() {
  let db;
  try { db = await databaseStatus(); }
  catch (error) {
    db = { configured: true, reachable: false, reason: error.code || 'DATABASE_CONNECTION_FAILED' };
  }
  return {
    status: ready && (!db.configured || (db.reachable && db.schemaReady)) ? 'ok' : 'degraded',
    service: 'vidik',
    version: VERSION,
    deploymentRole: 'staging',
    database: db,
    sourceCatalogue: runtimeSourceCatalogueState,
  };
}

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/decision/discover') {
    if (!ready) {
      res.writeHead(503, {'content-type':'application/json'});
      return res.end(JSON.stringify({status:'unavailable', error:'service-not-ready'}));
    }
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1000000) req.destroy();
    });
    req.on('end', async () => {
      try {
        const input = JSON.parse(body || '{}');
        if (typeof input.problem !== 'string' || !input.problem.trim()) throw new Error('decision-problem-required');
        const audience = input.audience || 'business';
        const workspace = buildWorkspaceContext(audience, input.workspace || {});
        const result = await executeFullCapacityDecision({
          problem: input.problem.trim(),
          discoveryJurisdiction: input.jurisdiction || 'international',
          statusQuo: { explicit: true, id: 'status-quo', description: input.statusQuo || 'Continue current practice' },
          decisionContext: { jurisdiction: input.jurisdiction || 'international', audience, workspace }
        });
        res.writeHead(200, {'content-type':'application/json'});
        return res.end(JSON.stringify({
          status: result.governance?.recommendationAllowed ? 'recommendation-ready' : 'recommendation-blocked',
          problem: result.problem,
          workspace,
          workspaceOutputs: workspaceOutputTemplate(audience),
          decision: result.decision,
          candidates: result.candidates,
          evidenceSearches: result.evidenceSearches,
          evidenceDiscovery: result.evidenceDiscovery,
          governance: {
            recommendationAllowed: result.governance?.recommendationAllowed === true,
            decisionStatus: result.governance?.decisionStatus || null,
            candidateUniverseIntelligence: result.governance?.candidateUniverseIntelligence || null,
            whyNotAvailable: result.governance?.whyNotAvailable === true,
            learningDiscoveryLeadOnly: result.governance?.learningDiscoveryLeadOnly === true
          },
          runHash: result.runHash
        }));
      } catch (error) {
        res.writeHead(400, {'content-type':'application/json'});
        return res.end(JSON.stringify({status:'error', error:error.message || 'decision-discovery-failed'}));
      }
    });
    return;
  }

  if (req.url === '/health') {
    const payload = await healthPayload();
    res.writeHead(payload.status === 'ok' ? 200 : 503, {'content-type': 'application/json'});
    return res.end(JSON.stringify(payload));
  }

  if (req.url === '/ready') {
    const payload = await healthPayload();
    const isReady = payload.status === 'ok' && (!payload.database.configured || payload.database.schemaReady);
    res.writeHead(isReady ? 200 : 503, {'content-type': 'application/json'});
    return res.end(JSON.stringify({ready: isReady, ...payload}));
  }

  const clean = decodeURIComponent((req.url || '/').split('?')[0]);
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  const target = path.resolve(root, rel);
  if (!target.startsWith(root + path.sep)) {
    res.writeHead(400);
    return res.end('bad path');
  }

  fs.readFile(target, (err, data) => {
    if (err) {
      res.writeHead(err.code === 'ENOENT' ? 404 : 500);
      return res.end('not found');
    }
    res.writeHead(200, {'content-type': mime[path.extname(target)] || 'application/octet-stream'});
    res.end(data);
  });
});

function shutdown() {
  ready = false;
  server.close(async () => {
    if (pool) {
      try { await pool.end(); } catch {}
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(port, '0.0.0.0', async () => {
  console.log(`VIDIK staging listening on ${port}`);
  try {
    if (databaseConfigured()) {
      runtimeSourceCatalogueState = await loadRuntimeSourceCatalogue(getPool());
      ready = true;
    } else {
      const enabled = SOURCE_REGISTRY.filter(source => source.enabled !== false);
      runtimeSourceCatalogueState = {
        mode: 'static-fallback',
        loaded: true,
        sourceCount: SOURCE_REGISTRY.length,
        enabledSourceCount: enabled.length,
        disabledSourceIds: SOURCE_REGISTRY.filter(source => source.enabled === false).map(source => source.sourceId),
        error: null
      };
      ready = true;
    }
    console.log('VIDIK startup health:', JSON.stringify(await healthPayload()));
  } catch (error) {
    ready = false;
    runtimeSourceCatalogueState = {
      mode: 'database',
      loaded: false,
      sourceCount: 0,
      enabledSourceCount: 0,
      disabledSourceIds: [],
      error: error.code || error.message || 'SOURCE_CATALOGUE_LOAD_FAILED'
    };
    console.error('VIDIK runtime source catalogue load failed:', error && error.message ? error.message : error);
    console.error('VIDIK startup health:', JSON.stringify(await healthPayload()));
  }
});
