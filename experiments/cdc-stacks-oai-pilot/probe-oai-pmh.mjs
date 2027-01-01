#!/usr/bin/env node
import { performance } from 'node:perf_hooks';

const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_MAX_BYTES = 1024 * 1024;

function xmlText(xml, localName) {
  const escaped = localName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = xml.match(new RegExp('<(?:[A-Za-z0-9_]+:)?' + escaped + '\\b[^>]*>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?' + escaped + '\\s*>', 'i'));
  return match ? match[1].replace(/<[^>]*>/g, '').trim() : null;
}

function validateEnvelope(xml) {
  if (!/^\\s*(?:<\\?xml[^>]*>\\s*)?<(?:(?:[A-Za-z0-9_]+):)?OAI-PMH\\b/i.test(xml) ||
      !/<\\/(?:(?:[A-Za-z0-9_]+):)?OAI-PMH\\s*>\\s*$/i.test(xml)) {
    throw new Error('Response is not a recognizable, closed OAI-PMH XML envelope');
  }
  const errors = [...xml.matchAll(/<(?:[A-Za-z0-9_]+:)?error\\b([^>]*)>([\\s\\S]*?)<\\/(?:[A-Za-z0-9_]+:)?error\\s*>/gi)]
    .map((m) => ({ code: (m[1].match(/code=["']([^"']+)/i) || [])[1] || 'unknown', message: m[2].replace(/<[^>]*>/g, '').trim() }));
  if (errors.length) throw new Error('OAI-PMH error: ' + errors.map(e => e.code + (e.message ? ': ' + e.message : '')).join('; '));
  return { responseDate: xmlText(xml, 'responseDate'), request: xmlText(xml, 'request') };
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

export async function probeOaiPmh({
  endpoint,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxBytes = DEFAULT_MAX_BYTES,
} = {}) {
  if (!endpoint) throw new Error('Pass an explicit OAI-PMH endpoint; no endpoint is assumed');
  const base = new URL(endpoint);
  if (!['https:', 'http:'].includes(base.protocol)) throw new Error('Endpoint must use HTTP(S)');
  const probes = [
    ['Identify', { verb: 'Identify' }],
    ['ListMetadataFormats', { verb: 'ListMetadataFormats' }],
    ['ListRecords', { verb: 'ListRecords', metadataPrefix: 'oai_dc' }],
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
      const elapsedMs = Math.round(performance.now() - started);
      if (response.status >= 300 && response.status < 400) throw new Error('Redirect refused (HTTP ' + response.status + ')');
      const contentType = response.headers.get('content-type') || '';
      if (!response.ok) throw new Error('HTTP ' + response.status + (response.headers.get('retry-after') ? '; Retry-After=' + response.headers.get('retry-after') : ''));
      if (!/xml/i.test(contentType)) throw new Error('Unexpected content type: ' + (contentType || '(missing)'));
      const body = await readBounded(response, maxBytes);
      const envelope = validateEnvelope(body);
      results.push({ verb: name, ok: true, status: response.status, contentType, bytes: Buffer.byteLength(body), elapsedMs, responseDate: envelope.responseDate });
    } catch (error) {
      results.push({ verb: name, ok: false, elapsedMs: Math.round(performance.now() - started), error: error.name === 'AbortError' ? 'Request timed out' : error.message });
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  return { endpoint: base.origin + base.pathname, completed: results.length, passed: results.filter(x => x.ok).length, results };
}

if (import.meta.url === new URL(process.argv[1] || '', 'file:').href) {
  const endpoint = process.env.CDC_STACKS_OAI_ENDPOINT;
  probeOaiPmh({ endpoint }).then(result => {
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
    if (result.passed !== 3) process.exitCode = 1;
  }).catch(error => {
    process.stderr.write(error.message + '\\n');
    process.exitCode = 1;
  });
}
