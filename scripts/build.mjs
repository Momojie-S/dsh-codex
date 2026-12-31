/**
 * Atomic build: compile the Host half with tsc into a staging directory, bundle the
 * plain-JS Client half into the module-loader wrapper, gate both, then swap `lib/`.
 * A failed build leaves the previous `lib/` untouched.
 */
import { execSync } from 'node:child_process'
import { readFile, rm, rename, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const stage = join(root, 'lib-tmp')
const live = join(root, 'lib')
const retired = join(root, 'lib-old')
const pkgName = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).name

// ---- 1. compile the Host half into staging ----
await rm(stage, { recursive: true, force: true })
const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc')
execSync(`${JSON.stringify(process.execPath)} ${JSON.stringify(tscBin)} -p tsconfig.json --outDir ${JSON.stringify(stage)}`, { cwd: root, stdio: 'inherit' })

// ---- 2. wrap the Client body into the module-loader registration ----
const body = await readFile(join(root, 'src', 'client', 'index.js'), 'utf8')
if (/^\s*import\s/m.test(body) || /^\s*export\s/m.test(body)) {
  throw new Error('client bundle: src/client/index.js must not use import/export (externals go through require)')
}
const bundle = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkgName)}, factory: (require) => {`,
  'var module = { exports: {} }; var exports = module.exports;',
  body.trimEnd(),
  'return module.exports; } });',
  '',
].join('\n')
await writeFile(join(stage, 'client.js'), bundle, 'utf8')

// ---- 3. gate the client bundle exactly like the loader does ----
{
  const reactStub = {
    createElement: () => null,
    useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    Component: class { constructor(props) { this.props = props } setState() {} },
  }
  const loadCalls = []
  const fakeWindow = { __ModuleLoader__: { load: (desc) => { loadCalls.push(desc) } } }
  const run = new Function('window', 'return (function () { ' + bundle + '\n})')
  run(fakeWindow).call(fakeWindow)
  const desc = loadCalls[0]
  if (desc === undefined) throw new Error('no __ModuleLoader__.load call')
  if (desc.id !== pkgName) throw new Error(`client bundle id mismatch: ${desc.id} !== ${pkgName}`)
  const componentStub = new Proxy({}, {
    get: (_target, prop) => (prop === '__esModule' ? false : function PrimitiveStub() { return null }),
  })
  const fakeRequire = (spec) => {
    if (spec === 'react') return reactStub
    // 平台基线外部：shell 的模块表提供官方组件库，gate 只验证模块能注册，不渲染组件。
    if (spec === '@deepseek-ai/dsh-client-ui-primitives') return componentStub
    throw new Error(`client gate: unexpected require "${spec}"`)
  }
  const factoryModule = { exports: {} }
  const returned = desc.factory.call(factoryModule.exports, fakeRequire)
  const pluginExports = returned ?? factoryModule.exports
  if (typeof pluginExports.apply !== 'function') throw new Error('client bundle has no apply export')
  if (!Array.isArray(pluginExports.inject)) throw new Error('client bundle declares no inject list')
  if (pluginExports.name !== `${pkgName}/client`) throw new Error(`client bundle name mismatch: ${pluginExports.name}`)
}

// ---- 4. gate the staged Host entry ----
const staged = await import(`${pathToFileURL(join(stage, 'index.js')).href}?gate=${Date.now()}`)
if (typeof staged.apply !== 'function') throw new Error('staged host entry has no apply export')

// ---- 5. atomic-ish swap ----
const liveExists = await readdir(live).then(() => true, () => false)
if (liveExists) {
  await rm(retired, { recursive: true, force: true })
  await rename(live, retired)
}
try {
  await rename(stage, live)
} catch (error) {
  if (liveExists) await rename(retired, live)
  throw error
}
await rm(retired, { recursive: true, force: true })

console.log(`build: lib/ swapped atomically (host + client ${bundle.length} bytes, id=${pkgName})`)
