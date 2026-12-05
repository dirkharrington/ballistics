import { defineConfig, minifySync } from 'vite'
import { createHash } from 'crypto'
import { readFileSync, writeFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import * as yaml from 'js-yaml'
import catalogProjection from './catalog-projection.cjs'
import physicsTablesProjection from './physics-tables-projection.cjs'

const { projectBulletCatalog } = catalogProjection
const { projectPhysicsTables } = physicsTablesProjection

const __dirname = dirname(fileURLToPath(import.meta.url))

function _compactTagWhitespace(rawTag) {
  let clean = '';
  let last = 0;
  let inQuote = '';
  const n = rawTag.length;
  for (let k = 0; k < n; k++) {
    const ch = rawTag[k];
    if (inQuote) {
      if (ch === inQuote) inQuote = '';
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      let end = k + 1;
      while (end < n) {
        const c = rawTag[end];
        if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r') break;
        end++;
      }
      clean += rawTag.slice(last, k);
      if (rawTag[end] !== '>') clean += ' ';
      last = end;
      k = end - 1;
    }
  }
  return last === 0 ? rawTag : clean + rawTag.slice(last);
}

function htmlMinifyPlugin() {
  const RAW_TAGS = new Set(['script', 'style', 'pre', 'textarea'])
  const WS_COLLAPSE = /\s+/g
  return {
    name: 'html-minify',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const out = []
        const len = html.length
        const lower = html.toLowerCase()
        let i = 0
        while (i < len) {
          if (html.startsWith('<!--', i)) {
            const end = html.indexOf('-->', i + 4)
            i = end === -1 ? len : end + 3
            continue
          }
          if (html[i] === '<') {
            let j = i + 1
            let quote = ''
            while (j < len) {
              const ch = html[j]
              if (quote) {
                if (ch === quote) quote = ''
              } else if (ch === '"' || ch === "'") {
                quote = ch
              } else if (ch === '>') {
                break
              }
              j++
            }
            const tagEnd = j < len ? j + 1 : len
            const cleanTag = _compactTagWhitespace(html.slice(i, tagEnd))
            out.push(cleanTag)
            i = tagEnd

            // Preserve raw-text element contents verbatim
            const spaceIdx = cleanTag.search(/[\s/>]/)
            const tagName = (spaceIdx === -1 ? cleanTag.slice(1) : cleanTag.slice(1, spaceIdx)).toLowerCase()
            if (RAW_TAGS.has(tagName) && !cleanTag.endsWith('/>')) {
              const closeNeedle = `</${tagName}`
              const closeStart = lower.indexOf(closeNeedle, i)
              if (closeStart !== -1) {
                const closeGt = html.indexOf('>', closeStart + closeNeedle.length)
                const rawEnd = closeGt === -1 ? len : closeGt + 1
                out.push(html.slice(i, rawEnd))
                i = rawEnd
              }
            }
            continue
          }
          const nextLt = html.indexOf('<', i)
          const textEnd = nextLt === -1 ? len : nextLt
          const text = html.slice(i, textEnd)
          if (text.trim().length > 0) {
            out.push(text.replace(WS_COLLAPSE, ' '))
          }
          i = textEnd
        }
        return out.join('').trim()
      },
    },
  }
}

function serviceWorkerPlugin() {
  let resolvedOutDir;
  return {
    name: 'sw-build',
    configResolved(config) {
      if (config.command === 'build') {
        resolvedOutDir = resolve(config.root, config.build.outDir);
      }
    },
    writeBundle(_options, bundle) {
      if (!resolvedOutDir) return;

      // Collect hashed assets emitted by Vite, excluding lazy vendor/three chunks
      // so first-visit SW install never competes with critical-path assets (PERF-24, S28-1).
      const hashedAssets = Object.keys(bundle)
        .filter(key => /\.(js|css|woff2?|ttf|eot|png|jpe?g|gif|svg|ico|webp)$/.test(key))
        .filter(key => !/^assets\/(vendor|three)-.*\.js$/.test(key))
        .sort()
        .map(key => `/ballistics/${key}`);

      // Always include un-hashed root-level URLs
      const allAssets = ['/ballistics/', '/ballistics/index.html', '/ballistics/manifest.json', ...hashedAssets];
      // Deterministic content-derived cache version so identical builds emit byte-identical sw.js
      const hash = createHash('sha256').update(allAssets.join('\n')).digest('hex').slice(0, 12);
      const manifestJson = allAssets.map(a => JSON.stringify(a)).join(', ');

      const swSrc = readFileSync(resolve(__dirname, 'app/sw.js'), 'utf-8');
      const swOut = swSrc
        .replace("let CACHE_VERSION = 'v1';", `let CACHE_VERSION = '${hash}';`)
        .replace("'__VITE_PRECACHE_MANIFEST__'", manifestJson);
      const minified = minifySync('sw.js', swOut, { compress: true, mangle: true });
      if (minified.errors?.length) {
        throw new Error(`Failed to minify sw.js: ${minified.errors.map(e => e.message).join('; ')}`);
      }
      writeFileSync(resolve(resolvedOutDir, 'sw.js'), minified.code);
    },
  };
}

let _cachedBulletCatalogModule
function bulletCatalogPlugin() {
  const virtualId = 'virtual:bullet-catalog'
  const resolvedId = '\0' + virtualId
  return {
    name: 'bullet-catalog',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id === resolvedId) {
        if (!_cachedBulletCatalogModule) {
          const raw = readFileSync(resolve(__dirname, 'app/data/bullets.yaml'), 'utf-8')
          const data = yaml.load(raw)
          _cachedBulletCatalogModule = `export default ${JSON.stringify(projectBulletCatalog(data.app.bullets))};`
        }
        return _cachedBulletCatalogModule
      }
    }
  }
}

// Exposes /app/data/physics-tables.yaml as a virtual ES module so
// the JS client has a single source of truth for the
// G1/G5/G7 reference C_d tables and atmosphere model constants.
let _cachedPhysicsTablesModule
function physicsTablesPlugin() {
  const virtualId = 'virtual:physics-tables'
  const resolvedId = '\0' + virtualId
  return {
    name: 'physics-tables',
    resolveId(id) {
      if (id === virtualId) return resolvedId
    },
    load(id) {
      if (id === resolvedId) {
        if (!_cachedPhysicsTablesModule) {
          const raw = readFileSync(resolve(__dirname, 'app/data/physics-tables.yaml'), 'utf-8')
          const { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE, ATMOSPHERE } = projectPhysicsTables(yaml.load(raw))
          _cachedPhysicsTablesModule = `export const G1_CD_TABLE = ${JSON.stringify(G1_CD_TABLE)};\n`
               + `export const G5_CD_TABLE = ${JSON.stringify(G5_CD_TABLE)};\n`
               + `export const G7_CD_TABLE = ${JSON.stringify(G7_CD_TABLE)};\n`
               + `export const ATMOSPHERE = ${JSON.stringify(ATMOSPHERE)};\n`
               + `export default { G1_CD_TABLE, G5_CD_TABLE, G7_CD_TABLE, ATMOSPHERE };\n`
        }
        return _cachedPhysicsTablesModule
      }
    }
  }
}

export default defineConfig({
  base: '/ballistics/',
  root: 'app',
  css: {
    transformer: 'lightningcss',
  },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    cssMinify: 'lightningcss',
    // Browser floor is already set by module workers + module SW; lowering gains no browsers.
    // Fallback to 'es2022' if a target browser breaks.
    target: 'esnext',
    reportCompressedSize: false,
    rolldownOptions: {
      treeshake: {
        // Chart.js unused scale classes (LogarithmicScale, RadialLinearScale, TimeScale,
        // TimeSeriesScale) read static properties (Ticks.formatters.*, TimeScale.defaults)
        // in class field initializers; mark property reads pure so Rolldown tree-shakes them
        // when excluded by app/chart-loader.js (PERF-26).
        propertyReadSideEffects: false,
      },
      output: {
        codeSplitting: {
          groups: [
            // Narrow tests: keep chart.js and three in dedicated lazy chunks — avoids pulling Vite helpers
            // into lazy vendor chunks and preserves lazy loading until Charts or 3D View opens.
            { name: 'three',   test: /[\\/]node_modules[\\/]three[\\/]/, priority: 25 },
            { name: 'vendor',  test: /[\\/]node_modules[\\/](chart\.js|@kurkle)[\\/]/, priority: 20 },
            { name: 'physics', test: /[\\/]app[\\/]physics[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  worker: {
    plugins: () => [physicsTablesPlugin()],
  },
  plugins: [htmlMinifyPlugin(), serviceWorkerPlugin(), bulletCatalogPlugin(), physicsTablesPlugin()],
})
