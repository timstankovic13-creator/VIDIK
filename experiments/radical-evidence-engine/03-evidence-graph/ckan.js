'use strict';
const { retrieve, parsePayload } = require('../../../js/data-acquisition');

function packageShowUrl(source, id) {
  if (!source?.url || !String(id || '').trim()) throw new Error('ckan-graph-source-and-id-required');
  const url = new URL(source.url);
  if (!url.pathname.endsWith('/package_search')) throw new Error('ckan-graph-source-endpoint-invalid');
  url.pathname = url.pathname.replace(/package_search$/, 'package_show');
  url.search = '';
  url.searchParams.set('id', String(id));
  return url.toString();
}
function endpoint(value) {
  if (value && typeof value === 'object') return String(value.id || value.name || '');
  return String(value || '');
}
function relationTarget(relation, currentId) {
  const subject = endpoint(relation.subject);
  const object = endpoint(relation.object);
  if (subject === currentId) return object;
  if (object === currentId) return subject;
  return object || subject;
}
async function expandCkanPackageGraph({
  source, seeds = [], fetchImpl, maxSeedRecords = 1, maxRelatedPerSeed = 2
} = {}) {
  if (!source || typeof fetchImpl !== 'function') throw new Error('ckan-graph-source-and-fetch-required');
  const nodes = [], edges = [], failures = [], visited = new Set();
  const selected = seeds.filter(seed => seed?.datasetId && (!seed.source || seed.source === source.sourceId))
    .slice(0, Math.max(0, maxSeedRecords));
  for (const seed of selected) {
    const seedId = String(seed.datasetId);
    if (visited.has(seedId)) continue;
    visited.add(seedId);
    try {
      const snapshot = await retrieve({ ...source, url: packageShowUrl(source, seedId) }, { fetchImpl, requestTimeoutMs: 8000 });
      const payload = parsePayload(snapshot.bytes, snapshot.retrieval.contentType);
      const record = payload.value?.result;
      if (payload.format !== 'json' || payload.value?.success !== true || !record) throw new Error('ckan-package-show-record-missing');
      nodes.push({
        id: seedId, title: record.title || seed.name || seedId,
        type: 'seed-dataset', sourceId: source.sourceId,
        description: record.notes || record.description || null,
        url: record.url || null, provenance: snapshot.retrieval.requestedUrl
      });
      const relationships = [
        ...(Array.isArray(record.relationships_as_subject) ? record.relationships_as_subject : []),
        ...(Array.isArray(record.relationships_as_object) ? record.relationships_as_object : [])
      ];
      let added = 0;
      for (const relation of relationships) {
        const target = relationTarget(relation, seedId);
        if (!target || target === seedId || visited.has(target) || added >= maxRelatedPerSeed) continue;
        visited.add(target);
        edges.push({ from: seedId, to: target, type: relation.type || 'ckan-related-dataset', provenance: snapshot.retrieval.requestedUrl });
        try {
          const linked = await retrieve({ ...source, url: packageShowUrl(source, target) }, { fetchImpl, requestTimeoutMs: 8000 });
          const linkedPayload = parsePayload(linked.bytes, linked.retrieval.contentType);
          const linkedRecord = linkedPayload.value?.result;
          if (linkedPayload.format !== 'json' || linkedPayload.value?.success !== true || !linkedRecord) {
            throw new Error('ckan-related-package-show-record-missing');
          }
          nodes.push({
            id: target, title: linkedRecord.title || target,
            type: 'related-dataset', sourceId: source.sourceId,
            description: linkedRecord.notes || linkedRecord.description || null,
            url: linkedRecord.url || null, provenance: linked.retrieval.requestedUrl
          });
        } catch (error) {
          failures.push({ id: target, stage: 'related-record-fetch', reason: String(error.message || error) });
        }
        added += 1;
      }
    } catch (error) {
      failures.push({ id: seedId, stage: 'seed-record-fetch', reason: String(error.message || error) });
    }
  }
  return { nodes, edges, failures, requestCount: nodes.length + failures.length };
}
module.exports = { packageShowUrl, expandCkanPackageGraph };
