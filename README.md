# Bag Watch Extension

This Chrome/Edge extension shows tracked Solana asset bags in the popup and adds inline owned-asset value cards on webpages like X.

## Install locally

1. Open `chrome://extensions` or `edge://extensions`.
2. Turn on developer mode.
3. Choose "Load unpacked".
4. Select this `sol-price-extension` folder.
5. Open extension settings and add a Tokens.xyz API key.

## Required Configuration

Bag Watch requires a Tokens.xyz API key. The extension does not bundle this key and does not read a `.env` file at runtime; each user enters their own key in the extension settings screen.

For maintainers, copy `.env.example` to `.env` only for local notes or deployment documentation:

```ini
TOKENS_XYZ_API_KEY=tok_your_tokens_xyz_api_key_here
```

Do not commit `.env` or any real API key. Browser extension source files are visible to anyone who can access or package the extension.

## Use it

- The toolbar badge updates the SOL price every 5 minutes.
- Open the popup to calculate totals, such as `10 SOL x current SOL price`.
- Search assets from Tokens.xyz, pick one from the list, and add it to tracked assets.
- Use "Load more" under the asset dropdown to fetch the next batch of Assets API results.
- Click a tracked asset row to open its detail screen, edit holdings, and inspect price, entry, value, and PnL.
- On webpages like X, mentions such as `$SOL`, `SOL`, or `Solana` will get an inline bag badge showing your `$` bag value.
- Badge movement compares the current price against the price from when the asset was added to your portfolio, so green means it is up since your timeline started and red means it is down.

Prices are fetched from Tokens.xyz API v1 using the `x-api-key` header. Added assets only calculate when Tokens.xyz has a market snapshot or price data for that asset.

For marketplace publishing, the API key is not bundled; each user stores their own key locally in extension settings.
