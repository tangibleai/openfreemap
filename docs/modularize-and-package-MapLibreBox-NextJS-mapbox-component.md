# MapLibreBox — packaging and reuse

Progress report and TODO for extracting the camera map into a portable
component embeddable on both `map.totalgood.org` and `od.totalgood.org`.

Status as of 2026-08-24: **both embeds are live and verified.** The
remaining work is the rtod-side data integration and a set of known
follow-ups, listed at the bottom.

---

## What exists

### The component

`modules/camera_map/` packages `MapLibreBox`, which mirrors the shape of
maplibre-gl's own `Map` — construct with a container plus options, tear down
with `.remove()`:

```js
new MapLibreBox({ container: 'map' });                 // full map
new MapLibreBox({ container: el, compact: true });     // small embed
```

`index.html` is now 55 lines (it was 833) — a single constructor call.
Everything else lives in `src/`, and every module there is DOM- and
MapLibre-free where it can be, so it is unit-testable without a browser:

| Module | Responsibility |
| --- | --- |
| `mapLibreBox.js` | The component: map creation, layers, memories, drag, popups, lifecycle |
| `api.js` | camera_db client; all endpoint knowledge, injectable `fetch` |
| `baseStyle.js` | Self-hosted vector style + flat/north-up interaction options |
| `cameraIcon.js` | Camera glyph (isosceles triangle) + its rotated symbol layer |
| `targetIcon.js` | Concentric-circle reticle, used for the center marker, the toggle, and saved memories |
| `memory.js` | Saved-location logic: cookie ownership, slots, tags, move, view/url |
| `popups.js` | Popup markup for cameras and memories |
| `tooltip.js` | Hover tooltip incl. compass heading formatting, HTML escaping |
| `mapView.js` | `?lng=&lat=&zoom=` parse/build |
| `navCluster.js` | Pan cross with the center target toggle |
| `pinStyle.js` | Cluster layer specs |
| `shortcuts.js` | Ctrl/⌘+D matching |

`package.json` exposes `.`, `./react`, and `./style.css`, with `maplibre-gl`
and `react` as peer dependencies.

### The two embeds

**`map.totalgood.org/`** — compact embed on the homepage (320 px, zoom only,
no memory machinery), replacing a hand-inlined copy of the style and
URL-param handling that had already drifted from the component's version.
URL params stay honoured here because that was an explicit requirement.

**`map.totalgood.org/cameras/`** — the full map: camera pins rotated to
their heading, hover tooltips with compass bearings, saved memories with a
draggable pink target, the pan/target cluster, and Ctrl/⌘+D.

**`od.totalgood.org/`** — a `Cameras` tab immediately right of `Detect`
(`rtod/components/CameraMap.tsx`, wired in `rtod/pages/index.tsx`).

### Single source of truth

rtod does **not** bundle or vendor the component. `CameraMap.tsx` injects
`<script>`/`<link>` tags pointing at `map.totalgood.org/cameras/src/*` at
runtime. A redeploy of this repo therefore reaches the od.totalgood.org tab
with no rebuild there and no version to keep in step. The only contract
between the two projects is those URLs.

Scripts load **strictly in sequence**, not `Promise.all`: they are plain
non-module scripts sharing one global scope, so a later one only observes an
earlier one's `window.CameraX` if it genuinely ran after it.

---

## Verification

| Suite | Count |
| --- | --- |
| `modules/camera_map` (Jest) | 132 |
| `modules/camera_db` (pytest, real PostGIS in Docker) | 36 |
| `rtod` (Jest, incl. 7 new for `CameraMap`) | 81 |

Plus `tsc --noEmit` and `next build` clean in rtod, ruff clean here, and
both Ansible playbooks syntax-checked.

Confirmed in a real browser on both sites: modules load, component mounts,
no console errors; on od.totalgood.org the tab order is
`Detect · Cameras · Map` and 13 scripts are fetched cross-origin from
map.totalgood.org.

---

## Notable fixes made along the way

**Memory pins leaked to every user.** `search_pins` had no `source` filter,
so the viewport query returned *everyone's* saved locations to *everyone*,
rendered as cameras — defeating the cookie-ownership model, which only ever
guarded the `by-ids` read path. Now excluded by default, with regression
tests.

**Camera locations were published from every tile server.** The `/cameras/`
nginx blocks lived in `modules/http_host/.../location_static.conf`, which
`nginx.py` appends verbatim to every vhost on every host deployed from this
repo — so any self-hoster syncing that module got a public `/cameras/api/`
reverse-proxying whatever sat on *their* port 8000, punching through the
`deny all` catch-all. Moved to a `/data/nginx/site_locations/*.conf`
drop-in that `nginx.py` wildcard-includes (harmless when empty).

**A global-scope collision silently killed a module.** `popups.js`
destructured `escapeHtml` at top level, colliding with `tooltip.js`'s own
declaration; plain `<script>` tags share one global scope, so it died with a
redeclaration `SyntaxError` and `CameraPopups` never installed.
`src/__tests__/globalScope.test.js` now scans every module for duplicate
top-level names, catching the class rather than the instance.

**The UMD footer's `else` broke bundler use.** `if (module) … else if
(window) …` meant a bundler — which defines `module` — never set
`window.X`. Both installs are now independent.

**An index I added made queries worse.** `pins_created_at_idx` gave the
planner a tempting path (walk by date, filter by bbox) that degenerates into
a full ordered scan whenever the viewport matches fewer than `limit` rows —
the normal case. Dropped; ordering is now by `id` (free from the PK), with a
comment explaining why it should not come back.

**rtod's Ansible could not reach its own production box.** `playbooks/
group_vars/all.yml` outranks inventory group vars, so every value
`inventory/hosts-contabo.ini` set was silently overridden — `ssh_port` 22 →
2222 (connection timeout), `app_user` admin → cory, `repo_dir` →
`/home/cory/…`, `domain` → `od.proai.org`. Running it as-is would have
rsynced the app into the wrong home directory and handed Caddy the wrong
domain. Fixed at the right level with
`rtod/ansible/playbooks/host_vars/contabo_rtod.yml`, which *does* outrank
playbook group_vars.

Also: bulk seeding (one pipelined `executemany` instead of ~11k awaited
round trips), `update_pin` down to a single round trip via `COALESCE`,
`requestAnimationFrame` coalescing for memory drags, and removal of the dead
per-manufacturer colour system.

---

## Deploying

```bash
# map.totalgood.org — nginx locations + homepage, then the component
cd openfreemap/ansible
ansible-playbook site.yml       -i inventory.py --tags upload,sync,homepage
ansible-playbook camera_map.yml -i inventory.py \
  --extra-vars "@../.secrets/camera_map.yml" --tags upload,verify

# od.totalgood.org — Next.js app only (not the caddy role)
cd rtod/ansible
ansible-playbook playbooks/configure.yml -i inventory/hosts-contabo.ini --tags rtod_app
```

---

## TODO

### 1. Memories into the rtod image database — **not started**

Agreed design: memory locations live in rtod's **existing** schema as
`images` rows, using `gps_lat`/`gps_lon` and the existing tag machinery, with
a small pink target icon as the associated image. No new table.

- [ ] Generate the pink target PNG (reuse `targetIcon.js`'s `targetSvg`) and
      settle where the canonical file lives
- [ ] Decide the write path: a background service pushing to `/admin/`, or
      rtod reading camera_db directly. `/admin/`'s CRUD routers are all
      behind `Depends(_require_auth)`, so a service account/credential is
      needed either way
- [ ] Map memory fields onto `images` columns + tags (`memory`,
      `memory{0-9}`, zoom) and decide whether `sha256`/`file_path`/
      dimensions point at the shared icon or a per-memory copy
- [ ] Reconcile ownership: camera_db's model is cookie-only and
      deliberately has no server-side user; rtod has real `admin_users`

### 2. Known follow-ups in this repo

- [ ] **Duplication with the homepage template.** `ansible/templates/
      index.html.j2` still hand-rolls `readView`/`getCookie`/`setCookie`,
      duplicating `mapView.js` with *weaker* validation (it accepts
      out-of-range lat/lng). The homepage also lost its cookie-based view
      persistence in the consolidation — URL params still work. Fixable with
      a Jinja `lookup('file', …)` inline of the module.
- [ ] **FastAPI dependency injection.** `config.py`'s module-global
      `settings` and `db.py`'s `_pool` force `tests/test_api.py` to
      `importlib.reload()` five modules. `app.state` + `Depends` would
      delete that fixture (~30 lines).
- [ ] **Zoom/slot as JSONB strings.** `MemoryCreate.to_pin()` writes
      `zoom` as a formatted string and the slot as tag-key presence, so the
      client reparses with `Number()` and scans ten keys. Keep the tags as
      markers (they were a stated requirement) but move the values to
      `zoom DOUBLE PRECISION` / `memory_slot SMALLINT` columns.
- [ ] **ES modules.** Nine `<script>` tags, nine hand-written UMD footers,
      and a runtime module-presence guard are three symptoms of one missing
      layer. `<script type="module">` deletes all three; cost is Jest needing
      `--experimental-vm-modules` or babel.
- [ ] **Viewport refetch is unconditional.** `refreshCameras()` refires on
      every settled move; zooming *in* refetches a strict subset already
      held. Cache `lastBbox` + `lastFeatureCount` and skip when contained and
      uncapped.
- [ ] **`loadMemories()` after every mutation.** Create/label/delete each
      trigger a full re-fetch even though the server already returned the
      changed row. Splice locally; keep the re-read for initial load and
      error snap-back.

### 3. Deliberately not done

- **rtod's `hosts.ini` still targets a different box** (hetzner, `cory`,
  port 2222) than the live site. Only `hosts-contabo.ini` +
  the new `host_vars` are correct for od.totalgood.org. Worth reconciling so
  there is one obvious deploy path.
- **Per-manufacturer pin colours** were removed as dead code when pins
  became a single rotated icon. Restoring them means registering one icon
  image per colour — a deliberate feature decision, not a cleanup.
