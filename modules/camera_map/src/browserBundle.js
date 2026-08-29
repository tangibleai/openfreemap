// Single entry point that pulls in every MapLibreBox module and installs it
// on `window`, for consumers that import rather than use <script> tags (the
// React wrapper, or any bundler-based app).
//
// The modules use a UMD-ish footer so the same files work three ways:
// plain <script> tags (index.html), CommonJS require (Jest), and this
// import-for-side-effects path. Order matters: popups.js reads
// window.CameraTooltip / window.CameraMemory at module scope, so those two
// have to be installed first.

require('./cookies');
require('./tooltip');
require('./memory');
require('./popups');
require('./api');
require('./baseStyle');
require('./cameraIcon');
require('./pinStyle');
require('./targetIcon');
require('./mapView');
require('./navCluster');
require('./shortcuts');
require('./mapLibreBox');
