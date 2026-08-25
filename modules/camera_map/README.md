# camera_map

Static MapLibre GL frontend that renders camera pins from the
[`camera_db`](../camera_db) API as an SVG camera glyph rotated to each
camera's facing direction when a `direction_deg` is known.

The `src/*.js` modules are all DOM- and MapLibre-free — they just build
plain style/config objects — so they're unit-testable directly under Jest:

- `src/baseStyle.js` — the lean self-hosted vector style (reused from
  `ansible/templates/index.html.j2`, pointing at this server's own
  `/planet` tiles rather than the third-party public instance), plus the
  constructor options that lock the map to a flat, north-up view.
- `src/cameraIcon.js` — the camera pin SVG and the `symbol` layer that
  rotates it by `direction_deg` (GPU-side, via `icon-rotate`).
- `src/pinStyle.js` — the cluster layer specs and the per-manufacturer
  color helpers.
- `src/mapView.js` — reads/writes the `?lng=&lat=&zoom=` view params, so a
  URL is shareable and the address bar tracks panning, like Google Maps.
- `index.html` — the map page itself: loads MapLibre GL JS from a CDN,
  fetches `GET /pins/geojson?bbox=...` for the current viewport, and wires
  up click-to-edit-notes via `PATCH /pins/{id}`.

## Test

```bash
npm install
npm test
```

## Serve locally

Just a static file — point any web server at this directory, or open
`index.html` directly, with `camera_db`'s API running on `localhost:8000`
(see `../camera_db/README.md`).

## Production

Deployed alongside `camera_db` to `map.totalgood.org` by
`ansible/camera_map.yml`: `index.html` + `src/` are copied to
`/data/camera_map/frontend`, served at `/cameras/`, and the page's
`API_BASE` resolves to `<origin>/cameras/api`, which nginx
reverse-proxies to the `camera_db` container.
