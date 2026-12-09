'use strict';

const path = require('path');

const SUITE_WEIGHTS = {
  'ballistics-init.test.js': 2000,
  'ballistics-share.test.js': 1960,
  'ballistics-render.test.js': 1940,
  'ballistics-cards.test.js': 1920,
  'ballistics-custom-form.test.js': 1850,
  'physics-accuracy.test.js': 1800,
  'ballistics-io-tabs.test.js': 1750,
  'range-card.test.js': 1700,
  'ballistics-selection.test.js': 1650,
  'effective-range-card.test.js': 1600,
  'effective-range.test.js': 1550,
  'ballistics.test.js': 1500,
  'physics-solvers.test.js': 1450,
  'physics-truing-atmo.test.js': 1400,
  'physics-adr011.test.js': 1350,
  'tools.test.js': 1300,
  'physics-engine.test.js': 1250,
  'physics-los.test.js': 1200,
  'ballistics-profiles.test.js': 1150,
  'charts.test.js': 900,
  'packed-points.test.ts': 800,
  'table.test.js': 750,
  'static-hygiene.test.js': 720,
  'view3d.test.js': 700,
  'custom-bullets.test.js': 680,
  'sweep.test.js': 660,
  'wind-direction.test.js': 640,
  'sweep-chartjs.test.js': 620,
  'bullet-catalog.test.js': 600,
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
