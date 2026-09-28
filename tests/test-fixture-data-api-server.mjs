// A local HTTP server that speaks the ShopSavvy Data API wire contract for
// GET /v1/products/offers (path, `ids` param, Bearer auth, response envelope),
// so the plugin can be exercised end-to-end through the real @shopsavvy/sdk
// client without a live API key.
//
// Plain node:http (not Bun.serve): these tests run under Node because
// Homebridge's HAP stack needs the chacha20-poly1305 cipher, which Bun lacks.

import { createServer } from 'node:http'

export const FIXTURE_API_KEY = 'ss_test_fixturekey123'

/**
 * @param {Record<string, Array<{ price?: number | null, retailer?: string }> | null>} offersByIdentifier
 *   identifier -> offers for that product; null means "no product found".
 */
export async function startDataApiServer(offersByIdentifier) {
  const requests = []

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    requests.push({
      path: url.pathname,
      params: Object.fromEntries(url.searchParams),
      authorization: req.headers.authorization ?? null,
    })

    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }

    if (req.headers.authorization !== `Bearer ${FIXTURE_API_KEY}`) {
      return send(401, { success: false, error: { code: 'ERR_UNAUTHORIZED', message: 'Invalid API key' } })
    }
    if (url.pathname !== '/v1/products/offers') {
      return send(404, { success: false, error: { code: 'ERR_NOT_FOUND', message: `No route for ${url.pathname}` } })
    }

    const id = url.searchParams.get('ids') ?? url.searchParams.get('identifier')
    const offers = offersByIdentifier[id]
    const data = offers
      ? [{
          title: `Product ${id}`,
          shopsavvy: `ss-${id}`,
          offers: offers.map((o, i) => ({ id: `${id}-${i}`, currency: 'USD', ...o })),
        }]
      : []
    send(200, { success: true, data, meta: { credits_used: 1, credits_remaining: 999 } })
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    stop: () => new Promise((resolve) => server.close(resolve)),
  }
}
