# ShopSavvy for Homebridge

Track product prices through [Homebridge](https://homebridge.io) and get HomeKit alerts when prices drop below your target. Each tracked product becomes a ContactSensor accessory — "triggered" when the price hits your threshold.

[Documentation](https://shopsavvy.com/integrations/homebridge) · [Get an API key](https://shopsavvy.com/data) · [Other integrations](https://shopsavvy.com/integrations)

## Features

- **ContactSensor per product** — Each tracked product appears as a contact sensor in HomeKit
- **Price threshold alerts** — Sensor state changes when the lowest current offer drops at or below your target
- **Homebridge UI support** — Full configuration through the Homebridge web UI
- **Hourly polling** — Automatic price checks (configurable interval)
- Uses the official `@shopsavvy/sdk`

## How It Works

Each product you configure becomes a ContactSensor accessory in HomeKit:

- **Contact Detected** (closed) = Price is above your threshold (normal)
- **Contact Not Detected** (open) = Price is at or below your threshold (deal alert!)

This lets you use HomeKit automations to trigger notifications, lights, or other actions when a price drops.

## Installation

### Homebridge UI

1. Open the Homebridge UI
2. Go to the **Plugins** tab
3. Search for `homebridge-shopsavvy`
4. Click **Install**

### Command Line

```bash
npm install -g homebridge-shopsavvy
```

## Configuration

### Via Homebridge UI (Recommended)

After installing, go to the **Plugins** tab, find ShopSavvy, and click **Settings**. The settings form provides a guided setup.

### Manual Configuration

Add to your Homebridge `config.json`:

```json
{
  "platforms": [
    {
      "platform": "ShopSavvyPriceDrop",
      "name": "ShopSavvy",
      "apiKey": "ss_live_your_api_key_here",
      "pollInterval": 3600,
      "products": [
        {
          "identifier": "B0CHX3QBCH",
          "name": "iPhone 15 Pro Max",
          "priceThreshold": 999
        },
        {
          "identifier": "0194253397137",
          "name": "AirPods Pro",
          "priceThreshold": 179
        }
      ]
    }
  ]
}
```

Get your API key at [shopsavvy.com/data](https://shopsavvy.com/data).

### Configuration Options

| Option | Required | Default | Description |
|--------|----------|---------|-------------|
| `apiKey` | Yes | — | Your ShopSavvy Data API key |
| `pollInterval` | No | `3600` | Price check interval in seconds (minimum 300) |
| `products` | Yes | `[]` | Array of products to track |
| `products[].identifier` | Yes | — | Barcode, ASIN, URL, model number, or product name |
| `products[].name` | No | — | Display name in HomeKit (HomeKit allows letters, numbers, spaces and basic punctuation; other characters are replaced) |
| `products[].priceThreshold` | Yes | — | Alert when price drops at or below this value |

## Example Automation

In the Home app, create an automation:

1. **When** → "ShopSavvy: iPhone 15 Pro Max" detects **no contact** (price drop!)
2. **Do** → Turn on a smart light, send a notification, etc.

## Requirements

- Homebridge 1.8+ or 2.x
- Node.js 18.20+, 20, 22 or 24

## Development

```bash
bun install
bun run typecheck
npm test   # builds, then runs the plugin inside a real Homebridge API under node --test
```

## License

MIT
