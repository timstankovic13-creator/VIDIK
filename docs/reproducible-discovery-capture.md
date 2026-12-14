# Reproducible discovery capture

The 100-problem Insight Quality Battery can optionally record the HTTP responses used by
intervention and evidence discovery, then replay those responses without contacting providers.

## Capture a fixture

Run the existing battery with a capture destination:

\`\`\`sh
VIDIK_DISCOVERY_CAPTURE_PATH=artifacts/discovery-100.json npm run test:insight-quality-battery
\`\`\`

Capture is opt-in. Normal tests continue to use live providers and do not write fixtures.
The capture records request method and sanitized URL, response status, selected response
headers, retrieval order, original response byte length, and SHA-256 of the original bytes.
Bodies are gzip-compressed when that produces a smaller payload; otherwise the original
bytes are retained. The stored payload is base64-encoded, while replay decompresses (when
needed) and verifies the original byte length and SHA-256. Older identity-encoded fixtures
remain replayable.

Default limits are 5 MiB of original bytes per response, 25 MiB of stored payload total,
and 10,000 requests. The 100-problem certification capture explicitly uses a 16 MiB
per-response raw-byte limit and a 128 MiB aggregate stored-payload limit. Incompressible
responses still consume the aggregate budget at their original size. The fixture is written
with owner-only file permissions.

Credential-like URL query parameters are redacted. Authorization/request headers are never
stored. Raw response bodies can still contain public-source content or sensitive material;
treat fixtures as controlled test data, do not commit them, and do not publish them blindly.

If any body exceeds a raw-response limit, the aggregate stored-payload budget is exhausted,
or the request limit is exceeded, the fixture is marked incomplete. Incomplete fixtures are
deliberately rejected by strict replay. Replay also applies the declared raw-response bound
before decompression and limits decompression output to the original recorded size.

## Replay a fixture

\`\`\`sh
VIDIK_DISCOVERY_REPLAY_PATH=artifacts/discovery-100.json npm run test:insight-quality-battery
\`\`\`

Replay fails closed on an unmatched request, corrupted body hash, omitted response body,
or a mismatch in the canonical benchmark-result SHA-256 recorded during capture. Captured
responses that belong to optional or retry branches may remain unused when replay takes a
different provider-control path; those are reported as diagnostics. The result digest covers
each problem's candidate counts, actionability, relevance, intervention families, evidence
sufficiency, grade, stopping state, and discovery-stage diagnostics. A successful replay
therefore proves the same governed benchmark output was reproduced using only captured
responses, without silently falling back to live sources.

## Scope and limitations

This is a deterministic HTTP-boundary fixture, not yet a durable multi-tenant source archive.
It does not implement encrypted object storage, retention policy, tenant authorization, or
PostgreSQL source-catalogue persistence. Those require a separate storage design and migration.
