/** HomeKit string characteristics (Name, SerialNumber, ...) are capped at 64 characters. */
export const HOMEKIT_STRING_MAX_LENGTH = 64

/**
 * Turn arbitrary text (a product name, or an identifier such as a URL) into a
 * name HomeKit accepts: it must start and end with a letter or number and may
 * contain only letters, numbers, spaces, apostrophes and common punctuation
 * (& ! . _ : ; ( ) / , -). Anything else becomes a space. Names that break
 * these rules can stop the accessory being added in the Home app.
 */
export function homekitName(raw: string, fallback = "ShopSavvy Product"): string {
  const cleaned = raw
    .replace(/[^\p{L}\p{N}\p{Zs}’'&!._:;()/,-]/gu, " ")
    .replace(/\s+/g, " ")
    .slice(0, HOMEKIT_STRING_MAX_LENGTH)
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/[^\p{L}\p{N}]+$/u, "")
  return cleaned.length > 0 ? cleaned : fallback
}
