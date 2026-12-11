# API notes

Existing routes are unchanged: `/api/state` (GET/PUT), `/api/verbs` (GET/POST, DELETE `/{inf}`), `/api/phrases` (GET/POST), `/api/seed` (POST), `/api/shown` (GET/POST/DELETE).

## Errors
Unhandled server errors return `500` with `{"error":"Internal server error"}` (no stack trace). Validation errors on verbs/phrases/seed still return `400 {"error":"<message>"}`.

## Caching / compression
- Responses are gzip/brotli compressed when the client accepts it.
- Static files: `Cache-Control: no-cache` (revalidated via ETag) for html, js, css, manifest and service worker; `public, max-age=86400` for `.svg`/`.png`/`.ico`.

## GET /api/stats (read-only)
Derived from the `verbs`, `phrases` and `shown` tables.

```json
{
  "verbs": 120,
  "phrases": 80,
  "shownItems": 45,
  "totalShown": 210,
  "totalWrong": 37,
  "byKind": { "verb": { "items": 30, "times": 150, "wrong": 25 } },
  "itemsPerLastShownDay": { "2026-12-11": 12 },
  "mostWrong": [ { "key": "andare", "kind": "verb", "times": 9, "wrong": 5 } ]
}
```

- `byKind`: keyed by `kind` as sent to `POST /api/shown`; `items` = distinct keys, `times`/`wrong` = summed counters.
- `itemsPerLastShownDay`: UTC date (`yyyy-MM-dd`) of `last_shown` -> number of items last shown that day (ascending).
- `mostWrong`: up to 10 items with `wrong > 0`, most wrong first.
