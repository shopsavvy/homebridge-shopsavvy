// End-to-end tests of the built plugin (dist/) inside a real Homebridge API.
//
// The plugin is loaded through Homebridge's own Plugin loader (package.json
// `main`, `engines`, default-export resolution) and initialized against a real
// HomebridgeAPI with real HAP services, then pointed at a local server that
// speaks the Data API wire contract.
//
// Runs under Node (`node --test`), not Bun: HAP needs the chacha20-poly1305
// cipher, which Bun does not implement. Run `npm run build` first.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIXTURE_API_KEY, startDataApiServer } from './test-fixture-data-api-server.mjs'

const repo = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const packageJSON = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
const schema = JSON.parse(readFileSync(join(repo, 'config.schema.json'), 'utf8'))

// Homebridge's package exports only its public entry; the loader and API
// classes are internal, so import them by file path from the installed copy.
const homebridgeDist = dirname(require.resolve('homebridge'))
const { HomebridgeAPI } = await import(join(homebridgeDist, 'api.js'))
const { Plugin } = await import(join(homebridgeDist, 'plugin.js'))
const { ShopSavvyDataAPI } = require('@shopsavvy/sdk')

function createLog() {
  const lines = { info: [], warn: [], error: [], debug: [], success: [] }
  const log = (...args) => lines.info.push(args.join(' '))
  for (const level of Object.keys(lines)) log[level] = (...args) => lines[level].push(args.join(' '))
  log.log = (level, ...args) => (lines[level] ?? lines.info).push(args.join(' '))
  log.prefix = 'ShopSavvy'
  log.lines = lines
  return log
}

async function waitFor(predicate, timeoutMs = 5000) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function loadPlatformConstructor() {
  const plugin = new Plugin(packageJSON.name, repo, packageJSON)
  await plugin.load()
  const api = new HomebridgeAPI()
  const registered = []
  api.on('registerPlatform', (name, ctor) => registered.push({ name, ctor }))
  await plugin.initialize(api)
  return { api, registered }
}

let server

before(async () => {
  server = await startDataApiServer({
    '0194253397137': [{ price: 199.99, retailer: 'bestbuy.com' }, { price: 169.0, retailer: 'amazon.com' }, { price: null }],
    B0CHX3QBCH: [{ price: 1099.0, retailer: 'apple.com' }, { price: 1129.0, retailer: 'bestbuy.com' }],
    'no-prices': [{ price: null }],
    missing: null,
    'https://www.amazon.com/Apple-Generation-Cancelling-Transparency-Personalized/dp/B0CHWRXH8B/?th=1': [{ price: 189.99 }],
  })
})

after(async () => {
  await server.stop()
})

describe('plugin registration', () => {
  test('package.json declares a Homebridge plugin', () => {
    assert.ok(packageJSON.keywords.includes('homebridge-plugin'))
    assert.ok(packageJSON.engines.homebridge)
    assert.equal(schema.pluginType, 'platform')
  })

  test('Homebridge loads the plugin and it registers the platform named in config.schema.json', async () => {
    const { registered } = await loadPlatformConstructor()
    assert.equal(registered.length, 1)
    assert.equal(registered[0].name, schema.pluginAlias)
    assert.equal(typeof registered[0].ctor, 'function')
  })
})

describe('ShopSavvyPriceDrop platform', () => {
  test('creates one ContactSensor per product and trips it when the lowest price is at or below the threshold', async () => {
    const { api, registered } = await loadPlatformConstructor()
    const Platform = registered[0].ctor
    const { Characteristic, Service } = api.hap

    const newAccessories = []
    api.on('registerPlatformAccessories', (accessories) => newAccessories.push(...accessories))

    const log = createLog()
    const platform = new Platform(log, {
      platform: schema.pluginAlias,
      name: 'ShopSavvy',
      apiKey: FIXTURE_API_KEY,
      products: [
        { identifier: '0194253397137', name: 'AirPods Pro', priceThreshold: 179 },
        { identifier: 'B0CHX3QBCH', name: 'iPhone 15 Pro Max', priceThreshold: 999 },
        { identifier: 'no-prices', priceThreshold: 50 },
        { identifier: 'missing', priceThreshold: 50 },
      ],
    }, api)
    platform.client = new ShopSavvyDataAPI({ apiKey: FIXTURE_API_KEY, baseUrl: server.baseUrl })

    server.requests.length = 0
    api.signalFinished()
    await waitFor(() => server.requests.length === 4)
    await waitFor(() => log.lines.warn.some((l) => l.includes('missing')))

    try {
      assert.equal(newAccessories.length, 4)
      for (const r of server.requests) {
        assert.equal(r.path, '/v1/products/offers')
        assert.equal(r.authorization, `Bearer ${FIXTURE_API_KEY}`)
      }
      assert.deepEqual(server.requests.map((r) => r.params.ids ?? r.params.identifier).sort(), ['0194253397137', 'B0CHX3QBCH', 'missing', 'no-prices'])

      const byName = Object.fromEntries(platform.accessories.map((a) => [a.displayName, a]))
      const state = (name) => byName[name].getService(Service.ContactSensor).getCharacteristic(Characteristic.ContactSensorState)

      // 169.00 (lowest, ignoring the unpriced offer) <= 179 -> triggered
      assert.equal(byName['AirPods Pro'].context.latestPrice, 169)
      assert.equal(state('AirPods Pro').value, Characteristic.ContactSensorState.CONTACT_NOT_DETECTED)
      assert.equal(await state('AirPods Pro').handleGetRequest(), Characteristic.ContactSensorState.CONTACT_NOT_DETECTED)

      // 1099 > 999 -> normal
      assert.equal(byName['iPhone 15 Pro Max'].context.latestPrice, 1099)
      assert.equal(state('iPhone 15 Pro Max').value, Characteristic.ContactSensorState.CONTACT_DETECTED)
      assert.equal(await state('iPhone 15 Pro Max').handleGetRequest(), Characteristic.ContactSensorState.CONTACT_DETECTED)

      // No priced offers / unknown product -> stays normal and says why
      assert.equal(byName['ShopSavvy: no-prices'].context.latestPrice, null)
      assert.equal(await state('ShopSavvy: no-prices').handleGetRequest(), Characteristic.ContactSensorState.CONTACT_DETECTED)
      assert.ok(log.lines.info.some((l) => l.includes('No priced offers') && l.includes('no-prices')))
      assert.ok(log.lines.warn.some((l) => l.includes('No product found for missing')))
      assert.ok(log.lines.info.some((l) => l.includes('Price drop detected') && l.includes('0194253397137')))
    } finally {
      // Stops the poll timer; if it didn't, node --test would never exit.
      api.signalShutdown()
    }
  })

  test('restores cached accessories without re-registering them, and removes ones no longer configured', async () => {
    const { api, registered } = await loadPlatformConstructor()
    const Platform = registered[0].ctor

    const added = []
    const removed = []
    api.on('registerPlatformAccessories', (a) => added.push(...a))
    api.on('unregisterPlatformAccessories', (a) => removed.push(...a))

    const cachedKept = new api.platformAccessory('AirPods Pro', api.hap.uuid.generate('shopsavvy-0194253397137'))
    const cachedStale = new api.platformAccessory('Old thing', api.hap.uuid.generate('shopsavvy-gone'))

    const log = createLog()
    const platform = new Platform(log, {
      platform: schema.pluginAlias,
      apiKey: FIXTURE_API_KEY,
      products: [{ identifier: '0194253397137', name: 'AirPods Pro', priceThreshold: 179 }],
    }, api)
    platform.client = new ShopSavvyDataAPI({ apiKey: FIXTURE_API_KEY, baseUrl: server.baseUrl })
    platform.configureAccessory(cachedKept)
    platform.configureAccessory(cachedStale)

    api.signalFinished()
    try {
      await waitFor(() => cachedKept.context.latestPrice === 169)
      assert.equal(added.length, 0)
      assert.deepEqual(removed, [cachedStale])
      assert.deepEqual(platform.accessories, [cachedKept])
    } finally {
      api.signalShutdown()
    }
  })

  test('accessory names satisfy HomeKit naming rules even for URL identifiers and odd product names', async () => {
    const { api, registered } = await loadPlatformConstructor()
    const Platform = registered[0].ctor
    const url = 'https://www.amazon.com/Apple-Generation-Cancelling-Transparency-Personalized/dp/B0CHWRXH8B/?th=1'

    const hapWarnings = []
    const originalWarn = console.warn
    console.warn = (...args) => {
      const line = args.join(' ')
      if (line.includes('HAP-NodeJS')) hapWarnings.push(line)
      else originalWarn(...args)
    }

    const platform = new Platform(createLog(), {
      platform: schema.pluginAlias,
      apiKey: FIXTURE_API_KEY,
      products: [
        { identifier: url, priceThreshold: 200 },
        { identifier: '0194253397137', name: 'AirPods Pro (2nd gen) 🎧', priceThreshold: 179 },
      ],
    }, api)
    platform.client = new ShopSavvyDataAPI({ apiKey: FIXTURE_API_KEY, baseUrl: server.baseUrl })

    api.signalFinished()
    try {
      await waitFor(() => platform.accessories.every((a) => a.context.latestPrice != null))
      assert.deepEqual(hapWarnings, [])
      const names = platform.accessories.map((a) => a.displayName)
      assert.equal(names[1], 'AirPods Pro (2nd gen')
      for (const name of names) {
        assert.ok(name.length <= 64, name)
        assert.match(name, /^[\p{L}\p{N}].*[\p{L}\p{N}]$/u)
      }
      // The full URL is still what gets looked up.
      assert.equal(platform.accessories[0].context.latestPrice, 189.99)
      assert.equal(await platform.accessories[0].getService(api.hap.Service.ContactSensor)
        .getCharacteristic(api.hap.Characteristic.ContactSensorState).handleGetRequest(),
      api.hap.Characteristic.ContactSensorState.CONTACT_NOT_DETECTED)
    } finally {
      console.warn = originalWarn
      api.signalShutdown()
    }
  })

  test('without an API key it logs an error and never polls', async () => {
    const { api, registered } = await loadPlatformConstructor()
    const Platform = registered[0].ctor
    const log = createLog()
    const platform = new Platform(log, { platform: schema.pluginAlias, products: [] }, api)
    assert.equal(platform.client, null)
    assert.ok(log.lines.error.some((l) => l.includes('No API key configured')))
    assert.equal(api.listenerCount('didFinishLaunching'), 0)
  })
})
