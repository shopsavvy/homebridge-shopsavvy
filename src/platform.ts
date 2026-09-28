import type {
  API,
  DynamicPlatformPlugin,
  Logger,
  PlatformAccessory,
  PlatformConfig,
} from "homebridge"

import { ShopSavvyDataAPI } from "@shopsavvy/sdk"
import { ProductPriceAccessory } from "./accessory"
import { homekitName } from "./homekit-name"

export const PLATFORM_NAME = "ShopSavvyPriceDrop"
export const PLUGIN_NAME = "homebridge-shopsavvy"

const DEFAULT_POLL_INTERVAL_SECONDS = 3600
const MIN_POLL_INTERVAL_SECONDS = 300

export interface ProductConfig {
  identifier: string
  name?: string
  priceThreshold: number
}

export interface ShopSavvyPlatformConfig extends PlatformConfig {
  apiKey: string
  products: ProductConfig[]
  pollInterval?: number
}

export class ShopSavvyPlatform implements DynamicPlatformPlugin {
  public readonly Service = this.api.hap.Service
  public readonly Characteristic = this.api.hap.Characteristic

  public readonly accessories: PlatformAccessory[] = []
  public client: ShopSavvyDataAPI | null = null

  private readonly config: ShopSavvyPlatformConfig
  private pollTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    public readonly log: Logger,
    config: PlatformConfig,
    public readonly api: API
  ) {
    this.config = config as ShopSavvyPlatformConfig

    if (!this.config.apiKey) {
      this.log.error("No API key configured. Get one at https://shopsavvy.com/data")
      return
    }

    try {
      this.client = new ShopSavvyDataAPI({ apiKey: this.config.apiKey })
    } catch (err) {
      this.log.error("Failed to initialize ShopSavvy client:", (err as Error).message)
      return
    }

    this.api.on("didFinishLaunching", () => {
      this.discoverDevices()
      this.startPolling()
    })

    this.api.on("shutdown", () => {
      if (this.pollTimer) {
        clearInterval(this.pollTimer)
        this.pollTimer = null
      }
    })
  }

  configureAccessory(accessory: PlatformAccessory): void {
    this.log.info("Loading accessory from cache:", accessory.displayName)
    this.accessories.push(accessory)
  }

  discoverDevices(): void {
    if (!this.config.products || !Array.isArray(this.config.products)) {
      this.log.info("No products configured.")
      return
    }

    for (const productConfig of this.config.products) {
      const uuid = this.api.hap.uuid.generate(
        `shopsavvy-${productConfig.identifier}`
      )

      const existingAccessory = this.accessories.find(
        (acc) => acc.UUID === uuid
      )

      if (existingAccessory) {
        this.log.info("Restoring existing accessory:", existingAccessory.displayName)
        existingAccessory.context.productConfig = productConfig
        new ProductPriceAccessory(this, existingAccessory)
      } else {
        const displayName = homekitName(productConfig.name || `ShopSavvy: ${productConfig.identifier}`)
        this.log.info("Adding new accessory:", displayName)

        const accessory = new this.api.platformAccessory(displayName, uuid)
        accessory.context.productConfig = productConfig

        new ProductPriceAccessory(this, accessory)
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory])
        this.accessories.push(accessory)
      }
    }

    // Remove accessories for products no longer in config
    const configuredUUIDs = new Set(
      this.config.products.map((p) =>
        this.api.hap.uuid.generate(`shopsavvy-${p.identifier}`)
      )
    )

    const toRemove = this.accessories.filter(
      (acc) => !configuredUUIDs.has(acc.UUID)
    )

    if (toRemove.length > 0) {
      this.log.info(`Removing ${toRemove.length} stale accessories.`)
      this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, toRemove)
      for (const acc of toRemove) {
        const idx = this.accessories.indexOf(acc)
        if (idx >= 0) this.accessories.splice(idx, 1)
      }
    }
  }

  private startPolling(): void {
    const seconds = Math.max(this.config.pollInterval || DEFAULT_POLL_INTERVAL_SECONDS, MIN_POLL_INTERVAL_SECONDS)

    this.pollTimer = setInterval(() => {
      this.log.debug("Polling ShopSavvy for price updates...")
      void this.updateAllAccessories()
    }, seconds * 1000)

    // Initial fetch
    void this.updateAllAccessories()
  }

  /** Fetch current offers for every tracked product and update its sensor. */
  async updateAllAccessories(): Promise<void> {
    if (!this.client) return

    for (const accessory of this.accessories) {
      const productConfig = accessory.context.productConfig as ProductConfig | undefined
      if (!productConfig) continue

      try {
        const result = await this.client.getCurrentOffers(productConfig.identifier)
        const product = result.data[0]

        if (!product) {
          this.log.warn(`No product found for ${productConfig.identifier}`)
          continue
        }

        const offers = product.offers ?? []
        const lowestPrice = lowestOfferPrice(offers)

        accessory.context.latestPrice = lowestPrice
        accessory.context.productTitle = product.title
        accessory.context.offerCount = offers.length

        if (lowestPrice === null) {
          this.log.info(`No priced offers right now for ${product.title || productConfig.identifier}`)
          continue
        }

        const triggered = lowestPrice <= productConfig.priceThreshold
        accessory
          .getService(this.Service.ContactSensor)
          ?.updateCharacteristic(
            this.Characteristic.ContactSensorState,
            triggered
              ? this.Characteristic.ContactSensorState.CONTACT_NOT_DETECTED
              : this.Characteristic.ContactSensorState.CONTACT_DETECTED
          )

        if (triggered) {
          this.log.info(
            `Price drop detected for ${product.title || productConfig.identifier}: ${lowestPrice} <= ${productConfig.priceThreshold}`
          )
        } else {
          this.log.debug(`${product.title || productConfig.identifier}: lowest price ${lowestPrice}`)
        }
      } catch (err) {
        this.log.warn(
          `Failed to update ${productConfig.identifier}: ${(err as Error).message}`
        )
      }
    }
  }
}

/** Lowest numeric price across a product's offers, or null if none are priced. */
export function lowestOfferPrice(offers: ReadonlyArray<{ price?: number | null }>): number | null {
  let lowest: number | null = null
  for (const offer of offers) {
    if (typeof offer.price === "number" && Number.isFinite(offer.price)) {
      if (lowest === null || offer.price < lowest) lowest = offer.price
    }
  }
  return lowest
}
