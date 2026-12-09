'use strict';

const path = require('path');

const SUITE_WEIGHTS = {
  'ballistics-render.test.js': 2000,
  'ballistics-init.test.js': 1950,
  'ballistics-share.test.js': 1900,
  'ballistics-custom-form.test.js': 1850,
  'ballistics-io-tabs.test.js': 1800,
  'ballistics-selection.test.js': 1750,
  'ballistics.test.js': 1700,
  'physics-accuracy.test.js': 1650,
  'effective-range.test.js': 1600,
  'physics-solvers.test.js': 1550,
  'physics-los.test.js': 1500,
  'physics-truing-atmo.test.js': 1450,
  'physics-adr011.test.js': 1400,
  'physics-engine.test.js': 1350,
  'ballistics-profiles.test.js': 1300,
  'range-card.test.js': 1000,
  'tools.test.js': 950,
  'effective-range-card.test.js': 900,
  'charts.test.js': 850,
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
