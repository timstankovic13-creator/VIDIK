'use strict';

const crypto = require('crypto');
const net = require('net');
const DATA_DOMAINS = Object.freeze(['problem-outcome','local-baseline','population-equity','intervention-universe','implementation','cost-resource','causal-evidence','constraints-feasibility','geospatial-context','comparator-innovation','outcome-learning']);
const SOURCE_TIERS = Object.freeze({ official_machine_readable:1, official_structured:2, official_publication:3, independent_causal_research:4, comparator_implementation:5, secondary_discovery:6 });
const EVIDENCE_STATUS = Object.freeze(['verified','supported','estimated','potential','blocked']);
const MAX_DEFAULT_BYTES = 25*1024*1024, DEFAULT_MAX_REDIRECTS=5, DEFAULT_REQUEST_TIMEOUT_MS=8000;

let openAireTokenCache = null;
let openAireTokenRequest = null;
async function fetchOpenAireAuthJson(fetchImpl, endpoint, options = {}, timeoutMs = 8000, signal = null) {
  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  let timeoutHandle;
  const request = (async () => {
    const response = await fetchImpl(endpoint, { ...options, signal: requestSignal });
    if (!response.ok) {
      const error = new Error('openaire-auth-token-http:' + response.status);
      error.status = response.status;
      throw error;
    }
    const payload = typeof response.json === 'function'
      ? await response.json()
      : JSON.parse(Buffer.from(await response.arrayBuffer()).toString('utf8'));
    return payload;
  })();
  const timeout = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      controller.abort();
      reject(new Error('openaire-auth-timeout'));
    }, timeoutMs);
  });
  let abortListener;
  const aborted = signal ? new Promise((_, reject) => {
    const rejectAbort = () => reject(signal.reason || new Error('openaire-auth-aborted'));
    if (signal.aborted) rejectAbort();
    else {
      abortListener = rejectAbort;
      signal.addEventListener('abort', abortListener, { once: true });
    }
  }) : new Promise(() => {});
  try { return await Promise.race([request, timeout, aborted]); }
  finally {
    clearTimeout(timeoutHandle);
    if (abortListener) signal.removeEventListener('abort', abortListener);
  }
}
function awaitOpenAireTokenRequest(sharedRequest, signal, timeoutMs = 8000) {
  sharedRequest.waiters += 1;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutHandle;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      if (signal) signal.removeEventListener('abort', onAbort);
      sharedRequest.waiters = Math.max(0, sharedRequest.waiters - 1);
      if (sharedRequest.waiters === 0 && !sharedRequest.settled) {
        sharedRequest.controller.abort(new Error('openaire-auth-no-active-waiters'));
      }
      handler(value);
    };
    const onAbort = () => finish(reject, signal.reason || new Error('openaire-auth-aborted'));
    if (signal?.aborted) return onAbort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timeoutHandle = setTimeout(() => finish(reject, new Error('openaire-auth-timeout')), timeoutMs);
    sharedRequest.promise.then(
      token => finish(resolve, token),
      error => finish(reject, error)
    );
  });
}
async function getOpenAireAccessToken(fetchImpl = globalThis.fetch, now = Date.now, { timeoutMs = 8000, signal = null } = {}) {
  const clientId = process.env.OPENAIRE_CLIENT_ID;
  const clientSecret = process.env.OPENAIRE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return process.env.OPENAIRE_API_TOKEN || null;
  if (openAireTokenCache && openAireTokenCache.expiresAt > now() + 60000) return openAireTokenCache.token;
  if (openAireTokenRequest) return awaitOpenAireTokenRequest(openAireTokenRequest, signal, timeoutMs);

  // The OAuth exchange is shared across cases. It must have its own bounded
  // timeout, not the first caller's AbortSignal: one expired case must not
  // cancel authentication for every other case waiting on the same token.
  const sharedRequest = { controller: new AbortController(), waiters: 0, settled: false, promise: null };
  const tokenRequest = (async () => {
    const credentials = Buffer.from(clientId + ':' + clientSecret).toString('base64');
    const requestToken = async endpoint => {
      const payload = await fetchOpenAireAuthJson(fetchImpl, endpoint, {
        method: 'POST',
        headers: { authorization: 'Basic ' + credentials, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: 'grant_type=client_credentials'
      }, DEFAULT_REQUEST_TIMEOUT_MS, sharedRequest.controller.signal);
      if (!payload?.access_token) throw new Error('openaire-auth-token-missing');
      const expiresIn = Number(payload.expires_in) || 3600;
      openAireTokenCache = { token: payload.access_token, expiresAt: now() + Math.max(60, expiresIn - 60) * 1000 };
      return openAireTokenCache.token;
    };

    const legacyEndpoint = 'https://aai.openaire.eu/oidc/token';
    try {
      return await requestToken(legacyEndpoint);
    } catch (legacyError) {
      if (![404, 410].includes(Number(legacyError?.status))) throw legacyError;
      const discoveryUrl = 'https://aai.openaire.eu/auth/realms/openaire/.well-known/openid-configuration';
      let metadata;
      try {
        metadata = await fetchOpenAireAuthJson(fetchImpl, discoveryUrl, {
          headers: { accept: 'application/json' }
        }, DEFAULT_REQUEST_TIMEOUT_MS, sharedRequest.controller.signal);
      } catch (_) {
        throw legacyError;
      }
      const tokenEndpoint = new URL(String(metadata?.token_endpoint || ''));
      if (tokenEndpoint.origin !== 'https://aai.openaire.eu'
        || tokenEndpoint.pathname !== '/auth/realms/openaire/protocol/openid-connect/token') {
        throw legacyError;
      }
      return requestToken(tokenEndpoint.toString());
    }
  })();
  sharedRequest.promise = tokenRequest;
  openAireTokenRequest = sharedRequest;
  tokenRequest.then(
    () => { sharedRequest.settled = true; },
    () => { sharedRequest.settled = true; }
  ).finally(() => {
    if (openAireTokenRequest === sharedRequest) openAireTokenRequest = null;
  }).catch(() => {});
  return awaitOpenAireTokenRequest(sharedRequest, signal, timeoutMs);
}
function createProviderRequestSlot({ now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), intervalMs = null, overlapInFlightHosts = [] } = {}) {
  const lastRequestAt = new Map();
  const queues = new Map();
  function pump(host) {
    const state = queues.get(host);
    if (!state || state.active) return;
    while (state.pending.length && state.pending[0].cancelled) state.pending.shift();
    const entry = state.pending.shift();
    if (!entry) { queues.delete(host); return; }
    state.active = entry;
    if (entry.onQueuedAbort) entry.signal.removeEventListener('abort', entry.onQueuedAbort);
    const waitMs = Math.max(0, entry.waitInterval - (now() - (lastRequestAt.get(host) ?? -Infinity)));
    let settled = false;
    let abortListener;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      entry.signal?.removeEventListener('abort', abortListener);
      if (error) {
        entry.cancelled = true;
        state.active = null;
        entry.reject(error);
        pump(host);
        return;
      }
      lastRequestAt.set(host, now());
      if (overlapInFlightHosts.includes(host)) {
        // Some providers enforce request-start pacing, not single-flight
        // response execution. Let paced Crossref responses overlap so slow
        // response bodies do not block every later discovery query.
        state.active = null;
        entry.resolve(() => {});
        pump(host);
      } else {
        // Preserve single-flight behavior for providers whose cooldown and
        // concurrency decisions require the request to finish before release.
        let released = false;
        entry.resolve(() => {
          if (released) return;
          released = true;
          if (state.active === entry) state.active = null;
          pump(host);
        });
      }
    };
    abortListener = () => finish(entry.signal.reason || new Error('provider-request-aborted'));
    if (entry.signal?.aborted) { abortListener(); return; }
    entry.signal?.addEventListener('abort', abortListener, { once: true });
    Promise.resolve(waitMs ? sleep(waitMs) : undefined).then(() => {
      if (entry.signal?.aborted) abortListener();
      else finish();
    }, finish);
  }
  return function acquireProviderRequestSlot(source, url, signal) {
    const host = new URL(url).hostname;
    const defaultInterval = source?.sourceId === 'openaire-graph'
      ? ((process.env.OPENAIRE_CLIENT_ID && process.env.OPENAIRE_CLIENT_SECRET) || process.env.OPENAIRE_API_TOKEN ? 1000 : 60000)
      : Number.isFinite(source?.requestIntervalMs)
        ? Math.max(0, source.requestIntervalMs)
        : host === 'api.crossref.org'
        ? (process.env.CROSSREF_MAILTO ? 350 : 1100)
        : host === 'api.openalex.org' ? 1000 : 0;
    const waitInterval = typeof intervalMs === 'function' ? intervalMs(source, url) : intervalMs ?? defaultInterval;
    if (signal?.aborted) return Promise.reject(signal.reason || new Error('provider-request-aborted'));
    return new Promise((resolve, reject) => {
      const state = queues.get(host) || { active: null, pending: [] };
      queues.set(host, state);
      const entry = { waitInterval, signal, resolve, reject, cancelled: false };
      if (signal) {
        entry.onQueuedAbort = () => {
          if (state.active === entry) return;
          entry.cancelled = true;
          signal.removeEventListener('abort', entry.onQueuedAbort);
          reject(signal.reason || new Error('provider-request-aborted'));
        };
        signal.addEventListener('abort', entry.onQueuedAbort, { once: true });
      }
      state.pending.push(entry);
      pump(host);
    });
  };
}
const acquireProviderRequestSlot = createProviderRequestSlot({ overlapInFlightHosts: ['api.crossref.org'] });
function sha256(value){const input=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value));return crypto.createHash('sha256').update(input).digest('hex');}
function requiredDataManifest({objective,problem,domains=DATA_DOMAINS,horizon=null,geography=null}={}){if(!objective||!problem)throw new Error('acquisition-objective-and-problem-required');const selected=[...new Set(domains)].filter(domain=>DATA_DOMAINS.includes(domain));if(!selected.length)throw new Error('acquisition-domain-required');return{schemaVersion:'vidik.data-requirement-manifest.v2',objective,problem,decisionHorizon:horizon,geography,requirements:selected.map((domain,index)=>({id:`REQ-${String(index+1).padStart(2,'0')}-${domain}`,domain,required:true,status:'unknown',minimumEvidence:domain==='causal-evidence'?'causal-or-explicit-gap':'usable-local-or-comparator-data'}))};}
function rankSources(sources=[]){return sources.map((source,index)=>({...source,discoveryOrder:index,tier:source.tier||'secondary_discovery',tierRank:SOURCE_TIERS[source.tier||'secondary_discovery']||99})).sort((a,b)=>a.tierRank-b.tierRank||a.discoveryOrder-b.discoveryOrder);}
function discoverSources({manifest,candidates=[]}={}){if(!manifest?.requirements)throw new Error('acquisition-manifest-required');const seen=new Set(),accepted=[],rejected=[];for(const source of candidates){try{validateSourceDescriptor(source);}catch(error){rejected.push({source,reason:error.message});continue;}if(!manifest.requirements.some(requirement=>requirement.domain===source.domain)){rejected.push({source,reason:'source-domain-not-required'});continue;}const key=`${source.domain}|${source.url}`;if(seen.has(key))continue;seen.add(key);accepted.push(source);}const ranked=rankSources(accepted),coverage=Object.fromEntries(manifest.requirements.map(requirement=>[requirement.domain,ranked.filter(source=>source.domain===requirement.domain).length]));return{ranked,rejected,coverage,missingDomains:manifest.requirements.map(r=>r.domain).filter(domain=>!coverage[domain])};}
function buildAcquisitionPlan({manifest,candidates=[]}={}){const discovery=discoverSources({manifest,candidates});const steps=manifest.requirements.map(requirement=>{const sources=discovery.ranked.filter(source=>source.domain===requirement.domain);return{requirementId:requirement.id,domain:requirement.domain,required:requirement.required,status:sources.length?'SOURCE_FOUND':'SOURCE_GAP',sources:sources.map(source=>({url:source.url,provider:source.provider,jurisdiction:source.jurisdiction,tier:source.tier}))};});return{schemaVersion:'vidik.acquisition-plan.v1',manifestId:sha256(manifest).slice(0,16),steps,sourceDiscovery:discovery,complete:steps.every(step=>step.status==='SOURCE_FOUND')};}
function isPrivateHost(hostname){const host=String(hostname||'').toLowerCase().replace(/^\[|\]$/g,'');if(host==='localhost'||host.endsWith('.localhost')||host==='0.0.0.0'||host==='::1')return true;if(net.isIP(host)===4){const p=host.split('.').map(Number);return p[0]===10||p[0]===127||(p[0]===172&&p[1]>=16&&p[1]<=31)||(p[0]===192&&p[1]===168)||(p[0]===169&&p[1]===254);}if(net.isIP(host)===6){const normalized=host.replace(/^\[|\]$/g,'');if(normalized.startsWith('fc')||normalized.startsWith('fd')||normalized.startsWith('fe8')||normalized.startsWith('fe9')||normalized.startsWith('fea')||normalized.startsWith('feb'))return true;if(normalized.startsWith('::ffff:')){const mapped=normalized.slice(7);if(net.isIP(mapped)===4)return isPrivateHost(mapped);}}return false;}
function validateSourceDescriptor(source,{allowPrivateHosts=false}={}){if(!source||!source.url)throw new Error('source-url-required');const url=new URL(source.url);if(url.protocol!=='https:')throw new Error('source-url-must-use-https');if(url.username||url.password)throw new Error('source-url-credentials-forbidden');if(!allowPrivateHosts&&isPrivateHost(url.hostname))throw new Error('source-host-private-network-forbidden');if(!source.provider||!source.jurisdiction||!source.domain)throw new Error('source-provider-jurisdiction-domain-required');if(!DATA_DOMAINS.includes(source.domain))throw new Error(`unsupported-data-domain:${source.domain}`);if(!SOURCE_TIERS[source.tier])throw new Error(`unsupported-source-tier:${source.tier}`);return true;}
function validateRedirect(source,nextUrl,{allowCrossHostRedirect=false}={}){const next=new URL(nextUrl);if(next.protocol!=='https:')throw new Error('redirect-must-use-https');if(next.username||next.password)throw new Error('redirect-credentials-forbidden');if(isPrivateHost(next.hostname))throw new Error('redirect-private-network-forbidden');if(!allowCrossHostRedirect&&next.hostname!==new URL(source.url).hostname)throw new Error('cross-host-redirect-forbidden');return next.toString();}
async function acquireProviderRequestSlotWithTimeout(providerRequestSlot,source,url,timeoutMs,signal){
  const controller = new AbortController();
  const combinedSignal = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
  let timeoutHandle;
  let abortListener;
  const slotPromise = Promise.resolve().then(() => providerRequestSlot(source,url,combinedSignal));
  const timeoutPromise = new Promise((_,reject) => {
    timeoutHandle = setTimeout(() => {
      const error = new Error('provider-request-queue-timeout');
      controller.abort(error);
      reject(error);
    },timeoutMs);
  });
  const abortPromise = signal ? new Promise((_,reject) => {
    abortListener = () => {
      const error = signal.reason || new Error('provider-request-aborted');
      controller.abort(error);
      reject(error);
    };
    if(signal.aborted) abortListener();
    else signal.addEventListener('abort',abortListener,{once:true});
  }) : new Promise(()=>{});
  try {
    return await Promise.race([slotPromise,timeoutPromise,abortPromise]);
  } catch(error) {
    controller.abort(error);
    slotPromise.then(release=>{if(typeof release==='function')release();}).catch(()=>{});
    throw error;
  } finally {
    if(timeoutHandle)clearTimeout(timeoutHandle);
    if(abortListener)signal.removeEventListener('abort',abortListener);
  }
}
const PROVIDER_COOLDOWNS = new Map();
const PROVIDER_COOLDOWNS_BY_FETCH = new WeakMap();
const REPLAY_PROVIDER_REQUEST_SLOTS = new WeakMap();
function replayProviderRequestSlotFor(fetchImpl) {
  let slot = REPLAY_PROVIDER_REQUEST_SLOTS.get(fetchImpl);
  if (!slot) {
    const queues = new Map();
    slot = async (_source, url) => {
      const host = new URL(url).hostname;
      const previous = queues.get(host) || Promise.resolve();
      let release;
      const current = new Promise(resolve => { release = resolve; });
      queues.set(host, current);
      await previous;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        release();
        if (queues.get(host) === current) queues.delete(host);
      };
    };
    REPLAY_PROVIDER_REQUEST_SLOTS.set(fetchImpl, slot);
  }
  return slot;
}
function providerCooldownsFor(fetchImpl) {
  if (fetchImpl === globalThis.fetch) return PROVIDER_COOLDOWNS;
  if (typeof fetchImpl !== 'function') return null;
  let cooldowns = PROVIDER_COOLDOWNS_BY_FETCH.get(fetchImpl);
  if (!cooldowns) {
    cooldowns = new Map();
    PROVIDER_COOLDOWNS_BY_FETCH.set(fetchImpl, cooldowns);
  }
  return cooldowns;
}
async function retrieve(source,{fetchImpl=globalThis.fetch,now=new Date(),maxBytes=MAX_DEFAULT_BYTES,maxRedirects=DEFAULT_MAX_REDIRECTS,allowPrivateHosts=false,allowCrossHostRedirect=false,requestTimeoutMs=DEFAULT_REQUEST_TIMEOUT_MS,providerQueueTimeoutMs=30000,providerRequestSlot=acquireProviderRequestSlot,signal,providerCooldowns=fetchImpl?.isDiscoveryReplay===true?null:providerCooldownsFor(fetchImpl)}={}){validateSourceDescriptor(source,{allowPrivateHosts});if(typeof fetchImpl!=='function')throw new Error('fetch-unavailable');const sourceHost=new URL(source.url).hostname;const activeCooldown=providerCooldowns?.get(sourceHost);if(activeCooldown&&activeCooldown.until>Date.now()){const error=new Error('provider-cooldown-active');error.status=429;error.retryAfterMs=activeCooldown.until-Date.now();error.providerReason=activeCooldown.providerReason||null;throw error;}if(activeCooldown)providerCooldowns?.delete(sourceHost);if(!Number.isFinite(requestTimeoutMs)||requestTimeoutMs<=0)throw new Error('acquisition-timeout-invalid');let current=source.url;const redirects=[];for(let i=0;i<=maxRedirects;i++){if(signal?.aborted)throw signal.reason||new Error('acquisition-aborted');const effectiveProviderRequestSlot=fetchImpl.isDiscoveryReplay===true?replayProviderRequestSlotFor(fetchImpl):providerRequestSlot;const providerQueueStartedAt=Date.now();const releaseProviderSlot=await acquireProviderRequestSlotWithTimeout(effectiveProviderRequestSlot,source,current,providerQueueTimeoutMs,signal);const providerQueueWaitMs=Math.max(0,Date.now()-providerQueueStartedAt);const queuedCooldown=providerCooldowns?.get(sourceHost);if(queuedCooldown&&queuedCooldown.until>Date.now()){releaseProviderSlot();const error=new Error('provider-cooldown-active');error.status=429;error.retryAfterMs=queuedCooldown.until-Date.now();error.providerReason=queuedCooldown.providerReason||null;throw error;}if(queuedCooldown)providerCooldowns?.delete(sourceHost);const controller=new AbortController();let timeoutHandle;const timeoutPromise=new Promise((_,reject)=>{timeoutHandle=setTimeout(()=>{controller.abort();reject(new Error('upstream-request-timeout'));},requestTimeoutMs);});try{if(source.sourceId==='us-open-data-program-discovery'&&fetchImpl===globalThis.fetch&&!process.env.DATAGOV_API_KEY) throw new Error('datagov-api-key-required'); const requestHeaders={accept:'application/json,text/csv,application/xml,text/html,text/plain,application/pdf;q=0.9,*/*;q=0.7','user-agent':'VIDIK-data-acquisition/2.0'}; if(source.sourceId==='core-works'){if(!process.env.CORE_API_KEY)throw new Error('core-api-key-required');if(process.env.CORE_COMMERCIAL_USE_APPROVED!=='true')throw new Error('core-commercial-use-not-approved');requestHeaders.authorization=`Bearer ${process.env.CORE_API_KEY}`;} if(source.sourceId==='openalex-works'&&process.env.OPENALEX_API_KEY) requestHeaders.authorization=`Bearer ${process.env.OPENALEX_API_KEY}`; if(source.sourceId==='semantic-scholar-papers'&&process.env.SEMANTIC_SCHOLAR_API_KEY) requestHeaders['x-api-key']=process.env.SEMANTIC_SCHOLAR_API_KEY; if(source.sourceId==='openaire-graph'){const openAireToken=await Promise.race([getOpenAireAccessToken(fetchImpl,Date.now,{timeoutMs:requestTimeoutMs,signal:controller.signal}),timeoutPromise]);if(openAireToken)requestHeaders.authorization=`Bearer ${openAireToken}`;} if(source.sourceId==='us-open-data-program-discovery'&&process.env.DATAGOV_API_KEY) requestHeaders['X-Api-Key']=process.env.DATAGOV_API_KEY; const providerRequestStartedAt=Date.now();const response=await Promise.race([fetchImpl(current,{headers:requestHeaders,redirect:'manual',signal:signal?AbortSignal.any([controller.signal,signal]):controller.signal}),timeoutPromise]);if([301,302,303,307,308].includes(response.status)){if(i===maxRedirects)throw new Error('upstream-too-many-redirects');const location=response.headers?.get?.('location')||response.headers?.get?.('Location');if(!location)throw new Error('upstream-redirect-missing-location');current=validateRedirect(source,new URL(location,current).toString(),{allowCrossHostRedirect});redirects.push(current);continue;}if(!response.ok){let responseText='';try{if(typeof response.text==='function')responseText=String(await response.text()).slice(0,2048);}catch(_){}let providerReason=null;try{const body=JSON.parse(responseText);providerReason=body?.error?.message||body?.message||body?.error||null;}catch(_){}const retryHeader=response.headers?.get?.('retry-after')||response.headers?.get?.('Retry-After');let retryAfterMs=null;if(retryHeader){const seconds=Number(retryHeader);if(Number.isFinite(seconds)&&seconds>=0)retryAfterMs=seconds*1000;else{const date=Date.parse(retryHeader);if(Number.isFinite(date))retryAfterMs=Math.max(0,date-Date.now());}}if(response.status===429){const cooldownMs=retryAfterMs!==null?Math.min(retryAfterMs,15*60*1000):60000;providerCooldowns?.set(new URL(current).hostname,{until:Date.now()+cooldownMs,providerReason:providerReason?String(providerReason).slice(0,500):null});}const error=new Error(`upstream-http:${response.status}`);error.status=response.status;error.providerReason=providerReason?String(providerReason).slice(0,500):null;error.retryAfterMs=retryAfterMs;throw error;}const contentLength=Number(response.headers?.get?.('content-length')||0);if(contentLength&&contentLength>maxBytes)throw new Error('upstream-content-too-large');const bytes=Buffer.from(await Promise.race([response.arrayBuffer(),timeoutPromise]));if(bytes.length>maxBytes)throw new Error('upstream-content-too-large');const contentType=String(response.headers?.get?.('content-type')||'').toLowerCase();return{retrieval:{schemaVersion:'vidik.source-retrieval.v2',retrievedAt:new Date(now).toISOString(),requestedUrl:source.url,finalUrl:current,redirects,status:response.status,contentType,byteLength:bytes.length,contentHash:sha256(bytes),sourceVersion:source.version||null,providerQueueWaitMs,providerRequestDurationMs:Math.max(0,Date.now()-providerRequestStartedAt)},bytes};}finally{if(timeoutHandle)clearTimeout(timeoutHandle);releaseProviderSlot();}}throw new Error('upstream-too-many-redirects');}
function parsePayload(bytes,contentType=''){const text=Buffer.from(bytes).toString('utf8'),type=String(contentType).toLowerCase();if(type.includes('json')||/^\s*[\[{]/.test(text)){try{return{format:'json',value:JSON.parse(text)};}catch(_){}}if(type.includes('html')||/^\s*(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(text))return{format:'text/html',value:text};if(type.includes('csv')||/(?:^|\n)[^\n,]+,[^\n,]+/.test(text))return{format:'text/csv',value:text};return{format:'text/plain',value:text};}
function normalizeRecord({source,retrieval,value,unit,period,geography,population=null,aggregation,extractionMethod,definition,asOf=null,quality=null}={}){validateSourceDescriptor(source);if(!retrieval?.contentHash)throw new Error('retrieval-snapshot-required');if(value===undefined||value===null)throw new Error('normalized-value-required');if(!unit||!period||!geography||!aggregation||!extractionMethod)throw new Error('normalized-semantic-metadata-required');return{schemaVersion:'vidik.acquired-data-record.v2',id:`DATA-${sha256({source:source.url,retrieval:retrieval.contentHash,value,unit,period,geography}).slice(0,16)}`,domain:source.domain,provider:source.provider,source:{url:source.url,finalUrl:retrieval.finalUrl,jurisdiction:source.jurisdiction,tier:source.tier,contentHash:retrieval.contentHash,retrievedAt:retrieval.retrievedAt,datasetId:source.datasetId||null,version:source.version||null,license:source.license||null},value,unit,period,asOf,geography,population,aggregation,definition:definition||null,extractionMethod,quality:quality||null,status:'unknown'};}
function validateRecord(record,{now=new Date(),maxAgeDays=null,requireAsOf=false}={}){const failures=[];if(!record?.source?.contentHash)failures.push('source-snapshot-missing');if(!record?.source?.url)failures.push('source-url-missing');if(!record?.provider||!record?.domain)failures.push('semantic-provenance-missing');if(!record?.unit||!record?.period||!record?.geography||!record?.aggregation)failures.push('semantic-definition-incomplete');if(record.value===null||record.value===undefined)failures.push('value-missing');if(typeof record.value==='number'&&!Number.isFinite(record.value))failures.push('value-not-finite');if(requireAsOf&&!record.asOf)failures.push('as-of-missing');if(record.asOf){const asOfTime=new Date(record.asOf).getTime();const nowTime=new Date(now).getTime();if(!Number.isFinite(asOfTime))failures.push('invalid-as-of-date');else if(!Number.isFinite(nowTime))failures.push('invalid-now-date');else {const age=(nowTime-asOfTime)/86400000;if(age<0)failures.push('future-as-of-date');else if(maxAgeDays!==null&&age>maxAgeDays)failures.push('stale-source');}}return{valid:failures.length===0,failures};}
function classifyEvidence({record,independentVerification=false,claimType='context',method=null,validation=null}={}){if(!record)return{status:'blocked',failures:['record-missing']};if(validation&&!validation.valid)return{status:'blocked',failures:validation.failures};if(claimType==='causal'&&!record.causalDesign&&!method)return{status:'potential',failures:['causal-design-metadata-missing']};if(independentVerification)return{status:'verified',failures:[]};if(record.derived)return{status:'estimated',failures:[]};return{status:'supported',failures:[]};}
function compareSnapshot(previous,current){if(!previous)return{changed:true,reason:'no-prior-snapshot'};if(previous.contentHash===current.contentHash)return{changed:false,reason:'content-unchanged'};return{changed:true,reason:'content-hash-changed'};}
function buildAcquisitionResult({manifest,candidates=[],records=[],gaps=[],failures=[],snapshots=[],plan=null,interventionUniverse=[]}={}){const ranked=rankSources(candidates),byDomain=Object.fromEntries(DATA_DOMAINS.map(domain=>[domain,ranked.filter(source=>source.domain===domain)])),coveredDomains=[...new Set(records.map(record=>record.domain))],requiredDomains=manifest.requirements.filter(r=>r.required).map(r=>r.domain),missingDomains=requiredDomains.filter(domain=>!coveredDomains.includes(domain));return{schemaVersion:'vidik.data-acquisition-result.v2',manifest,plan:plan||buildAcquisitionPlan({manifest,candidates}),sourceCandidates:ranked,candidatesByDomain:byDomain,interventionUniverse,records,gaps:[...new Set(gaps)],failures,snapshots,coverage:{requiredDomains,coveredDomains,missingDomains,complete:missingDomains.length===0&&failures.length===0},acquisitionHash:sha256({manifest,ranked,interventionUniverse,records,gaps,failures,snapshots})};}
module.exports={DATA_DOMAINS,SOURCE_TIERS,EVIDENCE_STATUS,MAX_DEFAULT_BYTES,DEFAULT_REQUEST_TIMEOUT_MS,sha256,requiredDataManifest,rankSources,discoverSources,buildAcquisitionPlan,isPrivateHost,validateSourceDescriptor,validateRedirect,createProviderRequestSlot,acquireProviderRequestSlotWithTimeout,getOpenAireAccessToken,retrieve,parsePayload,normalizeRecord,validateRecord,classifyEvidence,compareSnapshot,buildAcquisitionResult};
