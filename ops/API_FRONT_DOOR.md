# Single CloudFront API front door

The browser uses one origin, `https://iantruongphotography.com`. Static files
and `/api/*` go through the same frontend CloudFront distribution and its
CloudFront-scope WAF. The regional HTTP API still performs the application and
authentication checks. The WAF is an additional layer in front of it.

## Request path

- The browser's API base is `/api` (`VITE_API_BASE_URL`).
- `/api/public/*` allows `GET`, `HEAD`, and `OPTIONS`, and caches `GET` and
  `HEAD`. Its cache policy forwards no cookies and no headers, and the cache key
  includes only the `cursor`, `limit`, `mode`, `seed`, `type`, and `value` query
  strings plus compression.
- `/api/public/stats` has its own behavior, ordered before that wildcard, with a
  one-day TTL for the daily materialized report. Other public API responses
  follow the origin's `s-maxage`, capped at one hour. The `/album/*` and
  `/video/*` social documents use the same capped policy.
- The rest of `/api/*` has caching disabled. It forwards all query strings and
  only the `Authorization`, `CloudFront-Viewer-Country`, `Content-Type`,
  `Origin`, `X-Turnstile-Token`, and CORS preflight headers. Its origin request
  policy allowlists one cookie, `ian-photography-set-cookie-passthrough`, which
  the site never sets. CloudFront removes `Set-Cookie` from responses when no
  cookie is allowlisted, and the API sets the private-media cookies (see
  [`PRIVATE_MEDIA.md`](PRIVATE_MEDIA.md)).
- CloudFront connects to the regional custom domain
  `origin-api.iantruongphotography.com` (TLS 1.2 security policy) through the
  `api` mapping and adds the secret `X-Origin-Verify` header. Each application
  handler checks that header before authentication, validation, or other work.
- The value is stored in the encrypted SSM parameter
  `/ian-website/<stage>/front-door-config`. The stack does not write it. It
  holds a `current` value and an optional `previous` value, so a rotation can
  overlap the Lambda cache (`FrontDoorSecretCacheTtlSeconds`, default 300
  seconds) and CloudFront propagation. The secret must not appear in source,
  arguments, output, logs, fixtures, or release artifacts.
- The default execute-api endpoint is disabled. A request sent directly to the
  custom domain lacks the CloudFront-only header and gets a 403 `private,
  no-store` denial.
- The WAF is in its own stack, `ian-photography-front-door-waf`, in `us-east-1`.
  Request sampling is off. The WAF log redacts the `authorization`, `cookie`,
  and `x-origin-verify` headers and the query string, and keeps only BLOCK
  actions. The managed rule groups block known-bad inputs and sources on the
  Amazon IP reputation list. One site-wide per-IP rate rule counts every
  request (pages, API, public media and signed-cookie gallery media). A second
  per-IP rule counts the signed download URLs for originals and album ZIPs (see
  [Signed downloads](#signed-downloads)).
- Aggregate traffic to the origin is limited by the API Gateway throttles below.
  The WAF has no account-wide (constant-key) rate rules.

## Rate limits

The API Gateway stage default is 25 requests per second with a burst of 50. The
route overrides below apply to all callers combined, not to each visitor:

| Routes | Requests/second | Burst |
|---|---:|---:|
| Login, login challenge, contact, album/shared print, print session | 2 | 10 |
| Album/shared ZIP, download URL, and original comparison | 5 | 20 |
| Analytics event ingestion | 10 | 25 |
| Public Explore | 5 | 15 |

Every other route uses the stage default, including gallery lists, details, and
uploads. Detailed route metrics are off.

The web ACL has four blocking rules. In December 2026 the observe-only AWS Core
Rule Set was removed (it never blocked and recorded no matches), and the
separate API, Explore and media rate rules were folded into one site-wide rule
because none of them blocked a request from September to November 2026. API
Gateway's route throttles still cap aggregate Explore traffic at 5 requests per
second, so one busy IP can slow Explore for others for a window but cannot raise
its cost.
It protects the frontend, API, and public media on the site distribution. The
legacy media distribution shares the ACL during redirect verification. Its
attachment is retired once the legacy host only redirects. The per-IP limits,
per 300-second window, are:

| Scope | Requests per IP per 5 minutes |
|---|---:|
| Whole site (every request) | 5,000 |
| Signed downloads and album ZIPs (path starts with `/private-media/` and the query string contains `Signature=`) | 30 |

The busiest real media viewer in the 2026-09-16 to 2026-10-16 access logs
peaked near 1,800 requests per window. These numbers are the parameter defaults
in `ops/waf_front_door_template.yaml`. They are also `WAF_RATE_LIMIT_CONTRACT`
in `ops/cloudfront_frontend.py`, which refuses to run if the live ACL does not
match, and a test keeps the two in sync. The rate limits use BLOCK actions.
Several viewers behind one shared IP count toward the same limit.

The download and original-comparison handler validates the request body (8 KiB
limit) and the media identifier before any album or identity lookup. Valid
requests still go through album authorization and media membership checks.
Once the rate limiter confirms a denial, each Lambda process caches it until
the limiter's window ends. The cache holds at most 1,024 entries keyed by a
hashed identifier. It never caches an allowance or a database failure, and a
miss, expiry, or eviction falls back to DynamoDB.

### Changing the WAF limits

The normal release deploys API stage and handler changes. CI does not deploy the
WAF stack. To change a WAF limit, create a CloudFormation UPDATE change set for
the existing WAF stack. Set only the changed `SitePerIpRequestLimit` or
`SignedDownloadPerIpRequestLimit` value, and use previous values for every
other parameter. Update the template
defaults and `WAF_RATE_LIMIT_CONTRACT` in the same commit.

Before executing, check that only the existing web ACL's rules change, with no
ACL replacement and no new resource. If the change set also lists
`WafLoggingConfiguration` because of its `ResourceArn` reference, confirm that
its definition is unchanged and the ACL's physical ARN stays the same. Changing
the template defaults alone does not update the live parameter values.

To roll back, restore the previous WAF parameter values with another change set,
and use the previous attested backend release to restore the stage and handlers.
Keep origin verification on.

## Signed downloads

"Download" for one original and "Download all" for an album ZIP are served by
the frontend distribution, not by presigned S3 URLs. The bytes pass through
the web ACL, can be served from the edge cache, and count toward CloudFront's
free data transfer instead of S3 egress from us-west-2.

- `POST /albums/{albumId}/download-url` and `/shared/{shareCode}/download-url`
  (`get_download_url.py`) authorize the viewer as before, then return a
  CloudFront signed URL,
  `https://iantruongphotography.com/private-media/albums/<album>/<key>?Policy=...&Signature=...&Key-Pair-Id=...`.
  The custom policy's resource is that exact object URL, with no wildcard, so
  the signature cannot be reused for any other object. It expires after
  `SIGNED_DOWNLOAD_TTL_SECONDS` (template value `120`, clamped to 30 to 600).
  The print hand-off (`"purpose": "print"`) is server-to-server for Pictorem
  and keeps its five-minute presigned S3 URL.
- The ZIP status endpoints (`create_zip.py`) return the same kind of URL for
  `album-zips/<albumId>/<version>.zip`, valid for 300 seconds
  (`ZIP_SIGNED_LINK_SECONDS`). A link only has to start the download: CloudFront
  checks the expiry when a request begins, not while bytes stream. Archive
  cleanup keeps its 10-minute grace (`ZIP_LINK_SECONDS`), which is longer than
  any link it issues.
- The `private-media/*` behavior trusts only `PrivateMediaKeyGroup`, so these
  objects need a valid signature. `PrivateMediaRewriteFunction` maps
  `/private-media/album-zips/<album uuid>/<hex version>.zip` (one exact file
  name, lowercase UUID, the same traversal and encoded-separator checks as album
  paths) to `album-zips/...`. The bucket statement
  `AllowFrontendDistributionPrivateMediaReads` grants the distribution `albums/*`
  and `album-zips/*` only. `temp-zips/` (ZIP job state) stays unreachable. A
  gallery signed cookie is scoped to `albums/<album>/` and never grants a ZIP.
- The signed URL is same-origin (`PRIVATE_MEDIA_BASE_URL` is
  `${FrontendUrl}/private-media`, the apex origin; `www` redirects there), so
  the browser honors `<a download>` and no `Content-Disposition` is needed.
  `startBrowserDownload` (`src/utils/mediaUrls.js`) names a single original
  after the last path segment, which is the same object name the presigned
  fallback puts in `Content-Disposition`. ZIPs keep the album-title name.
- If signing is unavailable (missing configuration, an SSM error, a key the
  edge function would not serve), the handler logs
  `signed_download_url_failed operation=download|zip error_type=...` at WARNING,
  without the exception text, and returns a presigned S3 URL valid for 60
  seconds instead. Downloads keep working; those bytes bypass the CDN and WAF.
- `SIGNED_DOWNLOAD_DELIVERY: 'true'` on `GetDownloadUrlFunction` and
  `CreateZipFunction` turns this on. Any other value returns the 60-second
  presigned URLs at once, with no warning. Both functions read the existing
  `/ian-website/<stage>/private-media-signing-key` SecureString
  (`ssm:GetParameter` on that one parameter, decrypted by the AWS-managed
  `aws/ssm` key).

The URL-issuing routes keep their per-album application limits per 5 minutes
(100 single-file URLs per IP per album, 40 through a share link, and 120 ZIP
status calls per IP per album)
and the route throttles above. The signed-download WAF rule limits the
byte-serving requests themselves: a request is counted when its path starts
with `/private-media/` and its URL-decoded query string contains `Signature=`.
Gallery browsing uses signed cookies and no query string, so it is never
counted. Single originals and album ZIPs share the one limit of 30 per IP per 5
minutes (one rule, $1 a month). Every request counts,
including `HEAD` and each `Range` request, so a download manager that splits
one file into many ranges, or resumes many times, can reach the limit and get
`403` for the rest of the window.

The private-media cache policy leaves the query string out of the cache key, so
every signed URL for an object shares one edge cache entry. CloudFront checks
the signature on every request before the cache.

### Deploy order

1. Update the WAF stack with a change set that replaces the API, Explore and
   media rate rules with `SitePerIpRateLimit` (5,000) and adds
   `SignedDownloadPerIpRateLimit` (30). It does not depend on the backend: until the backend
   ships, no request carries a `Signature=` query string under
   `/private-media/`. After this, `ops/cloudfront_frontend.py` accepts only an
   ACL with the four rules, so update the WAF before any later
   distribution run.
2. Release the backend and frontend through the normal pipeline. The SAM stack
   updates `PrivateMediaRewriteFunction` and the bucket grant before
   `CreateZipFunction` (`DependsOn`). Originals work as soon as the handler
   changes, because `albums/` was already mapped and granted. The presigned
   fallback only covers signing failures. It cannot detect an edge `403` or
   `404`, so do not ship the handler change without the rewrite function and
   bucket grant. The pipeline deploys the frontend after the backend. Until a
   tab loads the new frontend, a single-photo download from that tab is named
   by its media ID instead of the file name. ZIP names are unaffected.
3. Verify through the canonical host: a download URL returns `200` and the file
   once, an edited `Signature` or another object's path with the same query
   returns `403`, an expired URL returns `403`, a `/private-media/temp-zips/...`
   path returns `403` (nothing will sign it, and the rewrite function would
   return `404`), and a ZIP downloads with the album title as its name.

To roll back, set `SIGNED_DOWNLOAD_DELIVERY` to `'false'` and release. The
rewrite mapping and the `album-zips/*` grant can stay; without a valid
signature they serve nothing. To relax a WAF limit, change its parameter as
described above.

## Checks inside the API

Cognito JWTs are verified in application code with PyJWT 2.15.0
(`backend/functions/auth_helpers.py`). The JWKS client caches the key set for
ten minutes, waits 30 seconds between refreshes for unknown keys, and has its
per-key cache turned off, so a retired key stops being trusted after the next
set refresh. Tokens whose header algorithm is not `RS256`, or whose key ID is
missing or longer than 256 characters, are rejected before any key fetch.

Login, login challenge, contact, and shared-album viewing apply the per-IP rate
limit before Turnstile verification. Login and login challenge then apply a
per-user limit after Turnstile.

ZIP status, download URL, original comparison, and print requests that name an
album ID first check the local cache of confirmed denials
(`is_rate_limit_denied`). That check uses no quota and
makes no DynamoDB call. A cache miss does not grant access; the request still
goes through the authoritative limiter.

JSON bodies have per-endpoint byte limits. They also reject duplicate object
keys, non-finite numbers, and nesting deeper than 32 levels
(`backend/functions/validation_helpers.py`). Base64-encoded bodies are
size-checked before decoding.

For shared-album viewing, the share-code index is used only to find the album
ID. The handler then reads the album with a consistent read and checks the
current share code and shared state, then runs album authorization before it
returns any media. It does not revoke URLs that were already issued; those last
until their normal expiry.

## Validate and update

Normal `main` releases keep the deployed front-door parameters unchanged.
Changes to the front door are a separate manual operation:

1. Run the full repository tests and infrastructure validation.
2. Run `ops/front_door_preflight.py` with the stack, account, certificate, SSM
   parameter name, and web ACL arguments. It reads metadata only and does not
   decrypt the parameter.
3. Run `ops/cloudfront_frontend.py --include-api-front-door` without `--apply`.
   Pass the current resource guards, review the proposed distribution changes,
   and note the current ETag.
4. Apply the same plan with `--apply`, `--expected-etag`,
   `--expected-account-id`, the resource guards, and
   `--confirm-front-door ADD-SINGLE-API-FRONT-DOOR`. Wait for CloudFront to
   reach `Deployed`.
5. Through the canonical host, check public list/detail pagination, protected
   identity behavior, CORS, cache headers, origin verification, that
   execute-api is still disabled, and WAF log redaction.
6. Run the credential-free public smoke test (`ops/ci/public_smoke.sh`) and
   the scheduled drift audit. Keep only aggregate evidence, with secrets
   redacted.

Run each helper with `--help` for its required arguments. Apply refuses a stale
ETag, a changed origin, a certificate, parameter, or WAF resource that does not
match, a re-enabled default endpoint, or an unmanaged viewer-request function
association.

## Rotating the origin secret

1. From a protected operator session, generate a new random value and update
   the SSM parameter: `previous` becomes the old `current`, and `current`
   becomes the new value.
2. Leave CloudFront on the old value for longer than the Lambda cache TTL
   (`FrontDoorSecretCacheTtlSeconds`) plus a margin. Keep running canary
   requests through the canonical host during this time.
3. Apply the CloudFront plan so the origin header uses the new `current`. Wait
   for `Deployed`, then run positive and negative canaries.
4. Keep both values for another propagation and rollback window. Then clear
   `previous`, wait one more cache TTL, and run the canaries again.
5. Record only redacted version, timestamp, and change evidence. Never record
   either secret value.

If rotation fails before CloudFront switches, restore the previous two-value
JSON. If it fails after, keep accepting both values while fixing the
distribution. Do not disable origin verification as a rollback.

## Rolling back

- For a WAF false positive, switch only the affected rule to COUNT. Do not add a
  broad allow rule.
- For an origin or behavior regression, restore a known-good earlier CloudFront
  configuration using the current ETag.
- Re-enabling execute-api or disabling origin enforcement reopens the bypass.
  Treat that as an emergency backend change with a time limit and its own
  review.
- Do not delete the retained certificate, custom domain, mapping, DNS record,
  origin-verification parameter, WAF ACL, or security logs as part of a
  rollback.

Before changing a rule, review its WAF metrics over representative traffic.
Record each exclusion with an owner, reason, evidence, expiry, test, and
rollback. IP addresses, paths, user agents, and request identifiers are
restricted security data.

### Public media consolidation

The site serves public media under `/media/` through the tag-restricted S3
access point in `ops/public_media_origin_template.yaml`. Its cache policy includes
a fixed header added at the edge so public and signed requests for the same
object have distinct cache keys. Album revocations invalidate both distributions
while old links are in use. Original and ZIP downloads use
[signed URLs on the site](#signed-downloads), with presigned S3 URLs only as a
fallback.

Since December 2026 the backend (`CLOUDFRONT_DOMAIN: ${FrontendUrl}/media`) and
frontend (`VITE_CLOUDFRONT_DOMAIN=iantruongphotography.com/media`) emit
`https://iantruongphotography.com/media/...` URLs directly, so pages no longer
pay a redirect per image. The legacy CDN only redirects old links; retire it
once its request metrics stay near zero. Hover-preview manifests embed absolute
URLs, so rebuild them after a media-base change (invoke the builder until its
reconciliation completes).

Use `ops/cloudfront_public_media.py` to stage the site behavior. Enable the
legacy cache TTLs only after the backend release can invalidate the site
distribution. The S3 access point must reject private objects even after a
successful signed request to the other behavior.

The backend stack's `LegacyMediaDeliveryMode` parameter starts at `direct`.
Switch to `protected-redirect` after the public photo, manifest, video, and signed
media checks pass on the site. Verify existing URLs, browser CORS requests, and
ZIP downloads before setting `redirect-only`, which removes the shared WAF
association and S3 read grant. In `redirect-only` the legacy CDN keeps one
default redirect behavior with AWS-managed policies, no access logs, and its own
`IanPhotography-LegacyMedia-<stage>` ACL from the WAF stack, which subscribes
both to the CloudFront Free flat-rate plan (`LegacyMediaFreePlan=subscribed`).
Staging the site behavior with `ops/cloudfront_public_media.py` copies the
legacy media policies, so it needs `protected-redirect`; only its
`--publish-legacy-redirect` mode is safe in `redirect-only`. Returning to
`direct` restores the old path; set `LegacyMediaFreePlan=disabled` on the WAF
stack first, because a plan distribution cannot leave its plan ACL.
