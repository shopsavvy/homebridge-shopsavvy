import type {
  PlatformAccessory,
  Service,
  CharacteristicValue,
} from "homebridge"

import type { ShopSavvyPlatform } from "./platform"

export class ProductPriceAccessory {
  private service: Service
  private readonly platform: ShopSavvyPlatform

  constructor(platform: ShopSavvyPlatform, accessory: PlatformAccessory) {
    this.platform = platform

    // Set accessory information
    const infoService =
      accessory.getService(platform.Service.AccessoryInformation) ||
      accessory.addService(platform.Service.AccessoryInformation)

    infoService
      .setCharacteristic(
        platform.Characteristic.Manufacturer,
        "ShopSavvy by Monolith Technologies, Inc."
      )
      .setCharacteristic(platform.Characteristic.Model, "Price Tracker")
      .setCharacteristic(
        platform.Characteristic.SerialNumber,
        accessory.context.productConfig?.identifier || "unknown"
      )

    // Create or restore the ContactSensor service
    this.service =
      accessory.getService(platform.Service.ContactSensor) ||
      accessory.addService(platform.Service.ContactSensor)

    const displayName =
      accessory.context.productConfig?.name ||
      `ShopSavvy: ${accessory.context.productConfig?.identifier || "Unknown"}`

    this.service.setCharacteristic(
      platform.Characteristic.Name,
      displayName
    )

    // Set up the contact sensor state handler
    this.service
      .getCharacteristic(platform.Characteristic.ContactSensorState)
      .onGet(this.getContactState.bind(this))
  }

  /**
   * Contact state:
   * - CONTACT_DETECTED (0) = price is above threshold (normal)
   * - CONTACT_NOT_DETECTED (1) = price is at or below threshold (triggered / deal alert!)
   */
  getContactState(): CharacteristicValue {
    const productConfig = this.service.accessory?.context?.productConfig
    const latestPrice = this.service.accessory?.context?.latestPrice

    if (latestPrice == null || !productConfig) {
      // No data yet — default to normal state
      return this.platform.Characteristic.ContactSensorState.CONTACT_DETECTED
    }

    const triggered = latestPrice <= productConfig.priceThreshold

    return triggered
      ? this.platform.Characteristic.ContactSensorState.CONTACT_NOT_DETECTED
      : this.platform.Characteristic.ContactSensorState.CONTACT_DETECTED
  }
}
