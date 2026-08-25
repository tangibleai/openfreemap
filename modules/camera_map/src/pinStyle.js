// Pure builders for the MapLibre cluster layers used by the camera pin map.
// Kept free of any MapLibre/DOM dependency so the layer specs themselves
// are unit-testable; index.html just calls map.addLayer(...) with these.
//
// (Per-manufacturer pin coloring used to live here. It was dropped when the
// pins became a single rotated SVG icon - see cameraIcon.js - and the color
// helpers went unreferenced, so they were removed rather than left as dead
// weight. Restoring it means registering one icon image per color.)

function cameraClusterLayer(sourceId) {
  return {
    id: 'camera-clusters',
    type: 'circle',
    source: sourceId,
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': ['step', ['get', 'point_count'], '#51bbd6', 25, '#f1f075', 100, '#f28cb1'],
      'circle-radius': ['step', ['get', 'point_count'], 16, 25, 24, 100, 32],
    },
  };
}

function cameraClusterCountLayer(sourceId) {
  return {
    id: 'camera-cluster-count',
    type: 'symbol',
    source: sourceId,
    filter: ['has', 'point_count'],
    layout: {
      'text-field': '{point_count_abbreviated}',
      'text-font': ['Noto Sans Regular'],
      'text-size': 12,
    },
  };
}

const CameraPinStyle = {
  cameraClusterLayer,
  cameraClusterCountLayer,
};

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraPinStyle;
}
if (typeof window !== 'undefined') {
  window.CameraPinStyle = CameraPinStyle;
}
