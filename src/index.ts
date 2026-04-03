import type { API } from "homebridge"

import { PLATFORM_NAME } from "./platform"
import { ShopSavvyPlatform } from "./platform"

export default (api: API) => {
  api.registerPlatform(PLATFORM_NAME, ShopSavvyPlatform)
}
