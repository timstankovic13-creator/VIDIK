'use strict';

// Small, diagnostic-only provider probe. It deliberately does not call VIDIK's
// discovery pipeline and makes at most six serial requests.
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const probes = [
  { provider: 'Crossref', url: query => {
      const u = new URL('https://api.crossref.org/v1/works');
      u.searchParams.set('query.bibliographic', query);
      u.searchParams.set('rows', '1');
      return u;
    } },
  { provider: 'OpenAlex', url: query => {
      const u = new URL('https://api.openalex.org/works');
      u.searchParams.set('search', query);
      u.searchParams.set('per-page', '1');
      return u;
    } }
];
const queries = ['violent crime prevention', 'community violence intervention', 'focused deterrence'];
const headerNames = [
  'retry-after', 'x-rate-limit-limit', 'x-rate-limit-remaining',
  'x-rate-limit-reset', 'ratelimit-limit', 'ratelimit-remaining',
  'ratelimit-reset', 'x-request-id', 'server-timing', 'date'
];
(async () => {
  const results = [];
  for (const query of queries) {
    for (const probe of probes) {
      const started = Date.now();
      let result;
      try {
        const response = await fetch(probe.url(query), {
          headers: { accept: 'application/json', 'user-agent': 'VIDIK-rate-limit-diagnostic/1.0 (controlled probe)' }
        });
        const headers = {};
        for (const name of headerNames) {
          const value = response.headers.get(name);
          if (value !== null) headers[name] = value;
        }
        await response.arrayBuffer();
        result = { provider: probe.provider, query, status: response.status, elapsedMs: Date.now() - started, headers };
      } catch (error) {
        result = { provider: probe.provider, query, error: String(error?.message || error), elapsedMs: Date.now() - started };
      }
      results.push(result);
      console.log(JSON.stringify(result));
      await sleep(1500);
    }
  }
  const failures = results.filter(item => item.status === 429 || item.error);
  console.log(JSON.stringify({ summary: { requests: results.length, rateLimited: results.filter(item => item.status === 429).length, transportErrors: results.filter(item => item.error).length } }));
  if (failures.length) process.exitCode = 0; // diagnostic outcome, not a CI failure
})().catch(error => { console.error(error); process.exitCode = 1; });
