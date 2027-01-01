#!/usr/bin/env node
import { performance } from 'node:perf_hooks';

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 1024 * 1024;

function xmlText(xml, localName) {
  const match = xml.match(new RegExp('<' + localName + '\\b[^>]*>([\\s\\S]*?)</' + localName + '\\s*>', 'i'));
  return match ? match[1].replace(/<[^>]*>/g, '').trim() : null;
}

function validateEnvelope(xml) {
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<OAI-PMH\b/i.test(xml) || !/<\/OAI-PMH\s*>\s*$/i.test(xml)) {
    throw new Error('Response is not a recognizable, closed OAI-PMH XML envelope');
  }
  const errors = [...xml.matchAll(/<error\b([^>]*)>([\s\S]*?)<\/error\s*>/gi)]
    .map(m => ({ code: (m[1].match(/code=["']([^"']+)/i) || [])[1] || 'unknown', message: m[2].replace(/<[^>]*>/g, '').trim() }));
  if (errors.length) throw new Error('OAI-PMH error: ' + errors.map(e => e.code + (e.message ? ': ' + e.message : '')).join('; '));
  return { responseDate: xmlText(xml, 'responseDate') };
}

async function readBounded(response, maxBytes) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Response exceeded byte limit (' + maxBytes + ')');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map(c => Buffer.from(c))));
}

export async function probeOaiPmh({ endpoint, from, until, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (!endpoint) throw new Error('Pass an explicit OAI-PMH endpoint; no endpoint is assumed');
  const validDate = value => { const parsed = new Date(value + 'T00:00:00Z'); return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value; };
  if (typeof from !== 'string' || typeof until !== 'string' || from.length !== 10 || until.length !== 10 || !validDate(from) || !validDate(until) || from > until) {
    throw new Error('Pass an explicit, ordered OAI-PMH date window using YYYY-MM-DD for from and until');
  }
  const base = new URL(endpoint);
  if (!['https:', 'http:'].includes(base.protocol)) throw new Error('Endpoint must use HTTP(S)');
  const probes = [
    ['Identify', { verb: 'Identify' }],
    ['ListMetadataFormats', { verb: 'ListMetadataFormats' }],
    ['ListRecords', { verb: 'ListRecords', metadataPrefix: 'oai_dc', from, until }],
  ];
  const results = [];
  for (const [name, params] of probes) {
    const url = new URL(base);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = performance.now();
    try {
      const response = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { accept: 'application/xml,text/xml;q=0.9' } });
      if (response.status >= 300 && response.status < 400) throw new Error('Redirect refused (HTTP ' + response.status + ')');
      if (!response.ok) throw new Error('HTTP ' + response.status + (response.headers.get('retry-after') ? '; Retry-After=' + response.headers.get('retry-after') : ''));
      const contentType = response.headers.get('content-type') || '';
      if (!/xml/i.test(contentType)) throw new Error('Unexpected content type: ' + (contentType || '(missing)'));
      const body = await readBounded(response, maxBytes);
      const envelope = validateEnvelope(body);
      results.push({ verb: name, ok: true, status: response.status, contentType, bytes: Buffer.byteLength(body), elapsedMs: Math.round(performance.now() - started), responseDate: envelope.responseDate });
    } catch (error) {
      results.push({ verb: name, ok: false, elapsedMs: Math.round(performance.now() - started), error: error.name === 'AbortError' ? 'Request timed out' : error.message });
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  return { endpoint: base.origin + base.pathname, completed: results.length, passed: results.filter(x => x.ok).length, results };
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  probeOaiPmh({ endpoint: process.env.CDC_STACKS_OAI_ENDPOINT, from: process.env.CDC_STACKS_OAI_FROM, until: process.env.CDC_STACKS_OAI_UNTIL }).then(result => {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    if (result.passed !== 3) process.exitCode = 1;
  }).catch(error => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
