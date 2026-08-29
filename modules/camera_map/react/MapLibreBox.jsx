'use client'

// React wrapper around the framework-free MapLibreBox class, for embedding
// the camera map in a Next.js app (e.g. as a tab in rtod).
//
//   import MapLibreBox from '@ofm/camera-map/react';
//   <MapLibreBox compact style={{ height: 320 }} />
//
// The component's JS/CSS is loaded at runtime from the deployment that
// serves it (map.totalgood.org by default) rather than bundled, so that
// deployment stays the single source of truth: redeploy there and every
// embedding app picks the change up without a rebuild or version bump.
//
// This file only handles the React lifecycle - create on mount, remove() on
// unmount. All map behavior lives in the class it loads.

import { useEffect, useRef } from 'react'

const DEFAULT_SRC_BASE = 'https://map.totalgood.org/cameras'
const MAPLIBRE_VERSION = '5'

// Load order matters: popups.js resolves its deps from window, and
// mapLibreBox.js expects every other module already installed.
const MODULES = [
  'cookies',
  'tooltip',
  'memory',
  'popups',
  'api',
  'baseStyle',
  'cameraIcon',
  'pinStyle',
  'targetIcon',
  'mapView',
  'navCluster',
  'shortcuts',
  'mapLibreBox',
]

function loadOnce(tag, attrs, key) {
  if (document.querySelector(`[data-mlb="${key}"]`)) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const el = document.createElement(tag)
    Object.assign(el, attrs)
    el.dataset.mlb = key
    el.onload = () => resolve()
    el.onerror = () => reject(new Error(`MapLibreBox: failed to load ${key}`))
    document.head.appendChild(el)
  })
}

// Scripts are loaded strictly in sequence, not Promise.all: these are plain
// (non-module) scripts sharing one global scope, so a later one can observe
// an earlier one's window.CameraX only if it actually ran after it.
async function loadAssets(srcBase) {
  await loadOnce(
    'link',
    {
      rel: 'stylesheet',
      href: `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`,
    },
    'maplibre-css',
  )
  await loadOnce('link', { rel: 'stylesheet', href: `${srcBase}/src/maplibre-box.css` }, 'mlb-css')

  if (!window.maplibregl) {
    await loadOnce(
      'script',
      {
        src: `https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`,
      },
      'maplibre-js',
    )
  }
  for (const name of MODULES) {
    await loadOnce('script', { src: `${srcBase}/src/${name}.js` }, `mlb-${name}`)
  }
}

export default function MapLibreBox({
  srcBase = DEFAULT_SRC_BASE,
  apiBase,
  tileHost,
  view,
  compact = false,
  memories,
  navCluster,
  readViewFromUrl,
  syncViewToUrl,
  persistViewInCookie,
  className,
  style,
  onReady,
  onError,
}) {
  const containerRef = useRef(null)
  const boxRef = useRef(null)
  // Held in refs so a parent re-rendering with new inline callbacks doesn't
  // tear the map down and rebuild it.
  const onReadyRef = useRef(onReady)
  const onErrorRef = useRef(onError)
  onReadyRef.current = onReady
  onErrorRef.current = onError

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      try {
        await loadAssets(srcBase)
        if (cancelled || !containerRef.current) return

        const box = new window.MapLibreBox({
          container: containerRef.current,
          // Same origin as the component itself unless told otherwise, so
          // the embed talks to the deployment it was loaded from.
          apiBase: apiBase || `${srcBase}/api`,
          tileHost: tileHost || new URL(srcBase, window.location.href).host,
          view,
          compact,
          ...(memories !== undefined ? { memories } : {}),
          ...(navCluster !== undefined ? { navCluster } : {}),
          // An embedded tab must not rewrite its host app's address bar
          // unless the host explicitly opts in.
          readViewFromUrl: readViewFromUrl ?? false,
          syncViewToUrl: syncViewToUrl ?? false,
          persistViewInCookie,
        })
        boxRef.current = box
        onReadyRef.current?.(box)
      } catch (err) {
        if (!cancelled) onErrorRef.current?.(err)
      }
    })()

    return () => {
      cancelled = true
      boxRef.current?.remove()
      boxRef.current = null
    }
  }, [
    srcBase,
    apiBase,
    tileHost,
    compact,
    memories,
    navCluster,
    readViewFromUrl,
    syncViewToUrl,
    view,
    persistViewInCookie,
  ])

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ width: '100%', height: '100%', ...style }}
    />
  )
}
