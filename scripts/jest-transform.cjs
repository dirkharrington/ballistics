'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const BABEL_CONFIG_PATH = path.resolve(__dirname, '../babel.config.js');
const CONFIG_HASH = crypto
  .createHash('sha1')
  .update(fs.readFileSync(BABEL_CONFIG_PATH))
  .update(fs.readFileSync(__filename))
  .digest('hex');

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
      return crypto
        .createHash('sha1')
        .update(CONFIG_HASH)
        .update('\0')
        .update(sourceText)
        .update('\0')
        .update(sourcePath)
        .update('\0')
        .update(options && options.instrument ? '1' : '0')
        .update('\0')
        .update(process.env.NODE_ENV || '')
        .digest('hex');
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
