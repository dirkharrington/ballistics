'use strict';

const path = require('path');

const SUITE_WEIGHTS = {
  'ballistics-init.test.js': 2000,
  'ballistics-share.test.js': 1960,
  'ballistics-render.test.js': 1940,
  'ballistics-custom-form.test.js': 1900,
  'ballistics-selection.test.js': 1860,
  'ballistics-io-tabs.test.js': 1820,
  'ballistics-lazy-chunks.test.js': 1780,
  'ballistics.test.js': 1740,
  'tools.test.js': 1720,
  'range-card.test.js': 1700,
  'physics-accuracy.test.js': 1620,
  'effective-range.test.js': 1580,
  'physics-engine.test.js': 1540,
  'effective-range-card.test.js': 1500,
  'physics-solvers.test.js': 1460,
  'ballistics-profiles.test.js': 1420,
  'physics-adr011.test.js': 1340,
  'charts.test.js': 1300,
  'physics-los.test.js': 1260,
  'table.test.js': 1220,
  'dom-contract.test.js': 1200,
  'sweep.test.js': 1180,
  'static-hygiene.test.js': 1140,
  'custom-bullets.test.js': 1100,
  'packed-points.test.ts': 1060,
  'engine-async.test.ts': 1020,
  'elev-display.test.js': 980,
  'drag-preview.test.js': 940,
  'bullet-catalog.test.js': 900,
  'import-migrate.test.js': 860,
  'view3d.test.js': 820,
  'wind-direction.test.js': 780,
  'sweep-chartjs.test.js': 740,
  'dom.test.js': 720,
  'ballistics-boot-probe.test.js': 700,
};

function suiteWeight(test) {
  const base = path.basename(test.path);
  if (Object.prototype.hasOwnProperty.call(SUITE_WEIGHTS, base)) {
    return 1000000 + SUITE_WEIGHTS[base];
  }
  return test.context && test.context.hasteFS ? (test.context.hasteFS.getSize(test.path) ?? 0) : 0;
}

class BallisticsSequencer {
  sort(tests) {
    return [...tests].sort((a, b) => suiteWeight(b) - suiteWeight(a));
  }

  shard(tests, { shardIndex, shardCount }) {
    const shardSize = Math.ceil(tests.length / shardCount);
    const shardStart = shardSize * (shardIndex - 1);
    const shardEnd = shardSize * shardIndex;
    return [...tests]
      .sort((a, b) => (a.path > b.path ? 1 : -1))
      .slice(shardStart, shardEnd);
  }

  cacheResults() {}

  allFailedTests(tests) {
    return tests;
  }
}

module.exports = BallisticsSequencer;
