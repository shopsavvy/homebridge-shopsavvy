import type {
  API,
  DynamicPlatformPlugin,
  Logger,
  PlatformAccessory,
  PlatformConfig,
} from "homebridge"

import { ShopSavvyDataAPI } from "@shopsavvy/sdk"
import { ProductPriceAccessory } from "./accessory"

export const PLATFORM_NAME = "ShopSavvyPriceDrop"
export const PLUGIN_NAME = "homebridge-shopsavvy"

interface ProductConfig {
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
        const displayName = productConfig.name || `ShopSavvy: ${productConfig.identifier}`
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
    const interval = (this.config.pollInterval || 3600) * 1000 // default 1 hour

    this.pollTimer = setInterval(() => {
      this.log.debug("Polling ShopSavvy for price updates...")
      this.updateAllAccessories()
    }, interval)

    // Initial fetch
    this.updateAllAccessories()
  }

  private async updateAllAccessories(): Promise<void> {
    if (!this.client) return

    for (const accessory of this.accessories) {
      const productConfig = accessory.context.productConfig as ProductConfig
      if (!productConfig) continue

      try {
        const result = await this.client.getProductOffers(productConfig.identifier)
        const product = result.data as any

        if (!product) {
          this.log.warn(`No data for ${productConfig.identifier}`)
          continue
        }

        const offers = product.offers || []
        let lowestPrice: number | null = null

        for (const offer of offers) {
          if (offer.price != null) {
            if (lowestPrice === null || offer.price < lowestPrice) {
              lowestPrice = offer.price
            }
          }
        }

        accessory.context.latestPrice = lowestPrice
        accessory.context.productTitle = product.title
        accessory.context.offerCount = offers.length

        // Update the contact sensor state
        const contactService = accessory.getService(this.Service.ContactSensor)
        if (contactService && lowestPrice !== null) {
          const triggered = lowestPrice <= productConfig.priceThreshold
          contactService.updateCharacteristic(
            this.Characteristic.ContactSensorState,
            triggered
              ? this.Characteristic.ContactSensorState.CONTACT_NOT_DETECTED
              : this.Characteristic.ContactSensorState.CONTACT_DETECTED
          )

          if (triggered) {
            this.log.info(
              `Price drop detected for ${product.title || productConfig.identifier}: $${lowestPrice} <= $${productConfig.priceThreshold}`
            )
          }
        }
      } catch (err) {
        this.log.warn(
          `Failed to update ${productConfig.identifier}: ${(err as Error).message}`
        )
      }
    }
  }
}
