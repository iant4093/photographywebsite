# Public Photo API operations

The public endpoint is `https://photos-api.iantruongphotography.com/v1/photos/random`. Its reference page is at `/apps/photo-api`.

The `ian-photography-public-photos` stack in `us-east-1` owns the dedicated CloudFront distribution, Free flat-rate subscription, WAF, catalog bucket, publisher, DNS, and bandwidth alarm. The main application stack owns the read grant on the existing media bucket. The grant checks the production distribution ARN and the object's current `visibility=public` tag. CloudFront sends image reads to that bucket with origin access control and an uncached image behavior. The publisher signs each image path and the selector verifies the signature before forwarding the request.

The API never serves original files. It serves two kinds of derivatives that the main stack's preview worker writes next to each public photo:

- JPEG quality 92 wallpapers at `albums/{albumId}/wallpaper/v1/{mediaId}-w{2560|3840|5120}.jpg`. The worker writes only widths up to the source width, and only for public photo albums.
- WebP previews at `albums/{albumId}/preview/v3/{mediaId}-w{640|960|1440|1920}.webp`.

The selector forwards a signed image path only when the decoded key matches one of those two shapes exactly. Signed URLs for original files from earlier catalogs return `404` at the edge, even though the signing key does not rotate. The publisher refuses to sign any other key.

The publisher runs every hour. It polls the public album index and confirms visibility against the primary album table. It writes new catalog objects before publishing a selector that references them. The selector draws uniformly across the requested pool. Catalog objects expire after 30 days and the publisher rotates them every 25 days. Every hourly run republishes the selector (50-minute heartbeat). A stale selector closes both routes four hours after its last successful publication, so two missed runs do not interrupt traffic. New albums appear within about an hour. Album visibility changes block image delivery as soon as the corresponding S3 tags change. JSON fields from the last public snapshot can persist until the next hourly refresh.

## Query contract

Both `/v1/photos/random` and `/v1/photos` accept `album`, `featured`, `preview`, and `width`. `/v1/photos` also accepts `cursor`.

| Query | Catalog tier |
| --- | --- |
| no `preview` or `width` | JPEG 3840 |
| `width=2560`, `width=3840`, or `width=5120` | JPEG at that width |
| `preview=webp` | WebP 960 |
| `preview=webp&width=640` (or `960`, `1440`, `1920`) | WebP at that width |

Any other value or combination, including `width=640` without `preview=webp`, `preview=webp&width=3840`, an unknown parameter, or a repeated parameter, returns `400 invalid_parameters`. An empty pool returns `404 no_photos`.

The response fields are unchanged: `id`, `albumSlug`, `albumUrl`, `imageUrl`, `width`, `height`, `bytes`, `featured`, and `fallbackUsed`. `width`, `height`, and `bytes` describe the served file. `id` is still derived from the original object key, so it is the same in every tier and matches earlier catalogs. A photo without a validated file at the requested tier is absent from that tier; the API never substitutes another size or the original. Album, featured, fallback, and pagination rules apply within each tier.

The publisher validates each derivative with `HeadObject` before listing it. A wallpaper needs `Content-Type: image/jpeg`, a positive length, `source-sha256` metadata equal to the preview row's `sourceSha256`, and `wallpaper-version: 1`. A preview needs `image/webp` and the same `source-sha256`. Both need the exact key and dimensions recorded in `PreviewMetadataTable`. A failed check leaves the photo out of that tier and retries the album on the next run.

### Selector size

CloudFront Functions code, including the embedded snapshot, is limited to 10 KB. Each album is a single space-separated entry: the first eight hex characters of `sha256(slug)`, a 10-character catalog version, the default tier's all and featured counts, and up to six comma-separated tokens for the other tiers. An empty token reuses the default counts, `n` means `n` photos with none featured, and `n:f` gives both counts. The selector hashes the requested `album` slug to find the entry, and the publisher refuses to publish if two public slugs share a key. With 88 public albums the minified selector is about 5.9 KB (the earlier format was 8.9 KB). Twice as many albums is about 8.2 KB, and the 250-album limit is just under 10 KB. `ops/tests/photo_api_selector.test.mjs` checks the minified size for 176 albums.

### Wallpaper requests

On each run the publisher finds public photos whose preview row is ready at version 3 but has no `wallpaperVersion` of 1 or has a `wallpaperSourceSha256` that differs from `sourceSha256`. It sends an ordinary preview job, `{"albumId":…,"previewVersion":3,"rawKey":…}`, to the main stack's `ian-photography-preview-prod` queue in `us-west-2` with `SendMessageBatch`. It sends at most 600 messages per run and requests the same photo at most once every six hours; the request times are kept in `state/catalog.json`. The queue uses SQS-managed encryption, so the publisher role needs only `sqs:SendMessage`. Set `PreviewQueueName=''` to turn the requests off. The publisher's result reports `wallpapersMissing` and `wallpaperRequests`.

## Rollout of the JPEG tiers

Run these steps in order. The edge stack must not go out before the wallpapers exist, because the default tier only lists photos with a validated 3840 JPEG.

1. **Deploy the main stack** through the attested `main` release so the preview worker writes wallpapers.
2. **Run the backfill.** It is dry-run by default and prints counts and a plan digest without identifiers. Apply sends that exact plan.

   ```sh
   python3 ops/backfill_photo_api_wallpapers.py --stack-name ian-website
   python3 ops/backfill_photo_api_wallpapers.py --stack-name ian-website --max-jobs 5 \
     --expected-account-id <account> --expected-job-count 5 --expected-plan-digest <digest of the --max-jobs 5 dry run> --apply
   # After checking the canary rows and objects:
   python3 ops/backfill_photo_api_wallpapers.py --stack-name ian-website \
     --expected-account-id <account> --expected-job-count <plannedJobCount> --expected-plan-digest <planDigest> --apply
   ```

3. **Wait for the queue to drain**, then rerun the dry run. `plannedJobCount` should be `0` apart from photos the worker could not process. Check the dead-letter queue as well.

   ```sh
   aws sqs get-queue-attributes --region us-west-2 \
     --queue-url https://sqs.us-west-2.amazonaws.com/<account>/ian-photography-preview-prod \
     --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible
   ```

4. **Deploy the edge stack** with the publisher artifact (see Release). Before deploying, save an image URL from the live API so you can confirm that old original-file URLs stop working.

   ```sh
   old_url=$(curl -fsS https://photos-api.iantruongphotography.com/v1/photos/random | jq -r .imageUrl)
   ```

   Invoke the publisher, then verify:

   ```sh
   api=https://photos-api.iantruongphotography.com
   curl -fsS "$api/v1/photos/random" | jq '{width, bytes}'                      # 3840 wide, a few MB
   curl -fsS "$api/v1/photos?width=5120" | jq '.items[0] | {width, bytes}'
   curl -fsS "$api/v1/photos/random?featured=true&preview=webp" | jq .width      # 960
   curl -fsSI "$(curl -fsS "$api/v1/photos/random?width=2560" | jq -r .imageUrl)" | grep -i content-type  # image/jpeg
   curl -sS -o /dev/null -w '%{http_code}\n' "$api/v1/photos?width=640"         # 400
   curl -sS -o /dev/null -w '%{http_code}\n' "$api/v1/photos?preview=webp&width=3840"  # 400
   curl -sS -o /dev/null -w '%{http_code}\n' "$old_url"                         # 404
   ```

5. **Deploy the main stack's bucket-policy narrowing** so the media bucket grants the distribution only the derivative prefixes.

## Release

The edge stack is deployed separately from the site's attested `main` release. Use a dedicated AWS profile or verify the caller account first. On a new stack, create and publish a CloudFront Function from `photo_api_selector.js` with runtime `cloudfront-js-2.0`, then pass its ARN as `SelectorArn`. Keep `Traffic=paused` on the initial stack and verify the `FreeSubscription` output and its `FREE` tier before opening traffic. The main application's bucket policy must match the new distribution ID if the distribution is ever recreated.

Install the locked Node dependencies with `npm ci`, then build and upload the publisher artifact from the repository root. The build minifies the selector to leave room for the production catalog snapshot.

```sh
api_stack=ian-photography-public-photos
api_bucket=$(aws cloudformation describe-stacks --region us-east-1 \
  --stack-name "$api_stack" --query 'Stacks[0].Outputs[?OutputKey==`CatalogBucket`].OutputValue | [0]' --output text)
api_build=$(mktemp -d)
bash ops/build_photo_api_publisher.sh "$api_build/publisher.zip"
api_digest=$(shasum -a 256 "$api_build/publisher.zip" | cut -d ' ' -f 1)
api_key="deployment/$api_digest.zip"
aws s3 cp "$api_build/publisher.zip" "s3://$api_bucket/$api_key" --region us-east-1

aws cloudformation deploy --region us-east-1 --stack-name "$api_stack" \
  --template-file ops/photo_api_template.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides PublisherCodeKey="$api_key" Traffic=paused AlarmEmail=<address>
```

`AlarmEmail` is optional. When set, the stack creates an SNS topic that the `TruongPaper photo feed is down` alarm notifies, and SNS sends a confirmation email that must be accepted. `PreviewQueueName` defaults to the production preview queue.

Invoke the publisher while traffic is paused. Check that the returned album and photo totals are plausible and the invocation has no `FunctionError`. `photos` and `featured` count the default JPEG 3840 tier.

```sh
aws lambda invoke --region us-east-1 --cli-read-timeout 930 \
  --function-name ian-photography-public-photos-publisher "$api_build/result.json"
cat "$api_build/result.json"
```

After the main stack's bucket policy release succeeds, update the edge stack with `Traffic=live`. Check the base pick, a featured pick, both album modes, each JPEG width, a WebP width, and a HEAD on a returned image URL. Check that duplicate query parameters fail and a modified image signature is rejected.

For updates to a live stack, keep `Traffic=live` (and the same `AlarmEmail`) when deploying the template and publisher ZIP. Invoke the publisher, then repeat the checks in step 4 of the rollout. Deploy the website documentation after verifying the edge update.

The Free plan associates the existing Route 53 hosted zone so AWS includes its
eligible DNS charges in the plan. CloudFormation updates the subscription in place.

## Pause traffic

Update the edge stack with `Traffic=paused` to block all API traffic at WAF and stop scheduled refreshes. The public DNS record remains in place. Before reopening after an extended pause, invoke the publisher once and verify a fresh catalog. The Photo API has its own WAF with an approximate limit of 100 requests per IP per five minutes across both routes. The flat-rate plan means traffic spikes cannot add charges, so there is no bandwidth alarm. The `TruongPaper photo feed is down` alarm emails `AlarmEmail` when the hourly publisher fails or does not run for 3 hours in a row, an hour before the catalog snapshot expires and the API turns itself off. Review request metrics in `us-east-1` when diagnosing unexpected traffic.
