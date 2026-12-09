'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let _babelTransformer = null;
function getBabelTransformer() {
  if (!_babelTransformer) {
    const babelJest = require('babel-jest');
    _babelTransformer = (babelJest.default || babelJest).createTransformer();
  }
  return _babelTransformer;
}

function createTransformer() {
  return {
    canInstrument: true,
    getCacheKey(sourceText, sourcePath, options) {
      return getBabelTransformer().getCacheKey(sourceText, sourcePath, options);
    },
    process(sourceText, sourcePath, options) {
      const precompiledDir = process.env.BALLISTICS_RUN_COMPILED_DIR;
      if (precompiledDir) {
        const hash = crypto.createHash('sha1').update(path.resolve(sourcePath)).digest('hex');
        const hit = path.join(precompiledDir, `${hash}.${options && options.instrument ? 'cov' : 'raw'}.js`);
        if (fs.existsSync(hit)) {
          return { code: fs.readFileSync(hit, 'utf8') };
        }
      }
      return getBabelTransformer().process(sourceText, sourcePath, options);
    },
  };
}

module.exports = createTransformer();
