'use strict';

const path = require('path');

const SUITE_WEIGHTS = {
  'physics-accuracy.test.js': 2000,
  'physics-solvers.test.js': 1950,
  'physics-truing-atmo.test.js': 1900,
  'physics-los.test.js': 1850,
  'effective-range.test.js': 1800,
  'physics-adr011.test.js': 1750,
  'physics-engine.test.js': 1700,
  'ballistics-init.test.js': 1650,
  'ballistics-render.test.js': 1600,
  'ballistics-share.test.js': 1550,
  'ballistics-custom-form.test.js': 1500,
  'ballistics-io-tabs.test.js': 1450,
  'ballistics-selection.test.js': 1400,
  'ballistics.test.js': 1350,
  'ballistics-profiles.test.js': 1300,
  'charts.test.js': 1000,
  'effective-range-card.test.js': 950,
  'range-card.test.js': 900,
  'tools.test.js': 850,
  'packed-points.test.ts': 800,
  'table.test.js': 750,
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
