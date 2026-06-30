const API_BASE_URL = "https://api.tokens.xyz/v1";
const API_KEY_STORAGE_KEY = "tokensApiKey";
const PRICE_ALARM = "refresh-sol-price";
const TOKENS_KEY = "trackedTokens";
const SOL_AMOUNT_KEY = "solHoldingAmount";
const FALLBACK_PRICES = {
  SOL: 180,
  JUP: 0.95,
  BONK: 0.000022,
  USDC: 1,
  PYTH: 0.32,
  RAY: 2.4
};

const DEFAULT_TOKENS = [
  {
    id: "sol",
    symbol: "SOL",
    name: "Solana",
    source: "Tokens.xyz",
    kind: "coin",
    assetId: "solana",
    price: FALLBACK_PRICES.SOL,
    amount: 0
  }
];

async function tokensRequest(path) {
  const stored = await chrome.storage.local.get(API_KEY_STORAGE_KEY);
  const apiKey = stored[API_KEY_STORAGE_KEY];

  if (!apiKey) {
    throw new Error("Add your Tokens.xyz API key in extension settings.");
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      "x-api-key": apiKey
    }
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(message || `Tokens API request failed with ${response.status}`);
  }

  return response.json();
}

function readNestedPrice(value) {
  if (!value || typeof value !== "object") return null;

  const candidates = [
    value.price,
    value.priceUsd,
    value.priceUSD,
    value.usdPrice,
    value.usd,
    value.market?.price,
    value.market?.priceUsd,
    value.market?.priceUSD,
    value.stats?.price,
    value.stats?.priceUsd,
    value.stats?.priceUSD,
    value.primaryVariant?.market?.price,
    value.primaryVariant?.market?.priceUsd,
    value.primaryVariant?.market?.priceUSD,
    value.asset?.stats?.price,
    value.asset?.stats?.priceUsd,
    value.asset?.stats?.priceUSD,
    value.asset?.primaryVariant?.market?.price,
    value.asset?.primaryVariant?.market?.priceUsd,
    value.asset?.primaryVariant?.market?.priceUSD,
    value.variantMarket?.price,
    value.variantMarket?.priceUsd,
    value.variantMarket?.priceUSD
  ];

  for (const candidate of candidates) {
    const price = Number(candidate);
    if (Number.isFinite(price) && price > 0) return price;
  }

  return null;
}

function readNestedChange(value) {
  if (!value || typeof value !== "object") return null;

  const candidates = [
    value.change24h,
    value.change24H,
    value.priceChange24h,
    value.priceChange24H,
    value.priceChangePercentage24h,
    value.priceChangePercentage24H,
    value.market?.change24h,
    value.market?.priceChange24h,
    value.market?.priceChangePercentage24h,
    value.stats?.change24h,
    value.stats?.priceChange24h,
    value.stats?.priceChangePercentage24h,
    value.primaryVariant?.market?.change24h,
    value.primaryVariant?.market?.priceChange24h,
    value.asset?.stats?.change24h,
    value.asset?.stats?.priceChange24h,
    value.variantMarket?.change24h,
    value.variantMarket?.priceChange24h
  ];

  for (const candidate of candidates) {
    const change = Number(candidate);
    if (Number.isFinite(change)) return change;
  }

  return null;
}

function readNestedImage(value) {
  if (!value || typeof value !== "object") return "";

  const candidates = [
    value.image,
    value.imageUrl,
    value.logo,
    value.logoUrl,
    value.icon,
    value.iconUrl,
    value.asset?.image,
    value.asset?.imageUrl,
    value.asset?.logo,
    value.asset?.logoUrl,
    value.primaryVariant?.image,
    value.primaryVariant?.imageUrl
  ];

  return candidates.find((candidate) => typeof candidate === "string" && candidate.length > 0) || "";
}

function readAssetId(value) {
  return value?.assetId || value?.id || value?.asset?.assetId || value?.asset?.id || value?.slug;
}

function readSymbol(value) {
  return value?.symbol || value?.ticker || value?.asset?.symbol || value?.asset?.ticker || value?.name || "ASSET";
}

function readName(value) {
  return value?.name || value?.asset?.name || readSymbol(value);
}

function readSource(value) {
  return value?.source || value?.platform || value?.chain || value?.asset?.source || "Tokens.xyz";
}

function fallbackPriceForAsset(asset) {
  const symbol = String(asset?.symbol || "").toUpperCase();
  const assetId = String(asset?.assetId || asset?.id || "").toLowerCase();

  if (FALLBACK_PRICES[symbol]) return FALLBACK_PRICES[symbol];
  if (assetId === "solana") return FALLBACK_PRICES.SOL;
  return Number(asset?.price) || Number(asset?.addedPrice) || 1;
}

function fallbackAssetSnapshot(asset) {
  const price = fallbackPriceForAsset(asset);
  return {
    ...asset,
    assetId: asset?.assetId || asset?.id || String(asset?.symbol || "asset").toLowerCase(),
    symbol: String(asset?.symbol || "ASSET").toUpperCase(),
    name: asset?.name || asset?.symbol || "Tracked asset",
    source: "Fallback",
    price,
    change24h: 0,
    image: asset?.image || "",
    addedAt: asset?.addedAt || Date.now(),
    addedPrice: asset?.addedPrice || price,
    updatedAt: Date.now(),
    error: ""
  };
}

async function fetchAssetSnapshot(asset) {
  if (asset.kind === "coin" || asset.assetId === "solana") {
    try {
      const data = await tokensRequest("/assets/solana");
      const price = readNestedPrice(data);
      if (!Number.isFinite(price)) throw new Error("SOL price unavailable");
      return {
        ...asset,
        assetId: readAssetId(data) || "solana",
        symbol: readSymbol(data).toUpperCase(),
        name: readName(data),
        source: readSource(data),
        price,
        change24h: readNestedChange(data),
        image: readNestedImage(data),
        addedAt: asset.addedAt || Date.now(),
        addedPrice: asset.addedPrice || price,
        updatedAt: Date.now(),
        error: ""
      };
    } catch (_error) {
      return fallbackAssetSnapshot(asset);
    }
  }

  try {
    const path = asset.mint
      ? `/assets/${encodeURIComponent(asset.assetId)}/variant-market?${new URLSearchParams({ mint: asset.mint }).toString()}`
      : `/assets/${encodeURIComponent(asset.assetId)}?include=markets`;
    const data = await tokensRequest(path);
    const price = readNestedPrice(data);
    if (!Number.isFinite(price)) throw new Error("No USD price available");

    return {
      ...asset,
      price,
      change24h: readNestedChange(data),
      image: asset.image || readNestedImage(data),
      addedAt: asset.addedAt || Date.now(),
      addedPrice: asset.addedPrice || price,
      updatedAt: Date.now(),
      error: ""
    };
  } catch (_error) {
    return fallbackAssetSnapshot(asset);
  }
}

async function getTrackedAssetsWithPrices() {
  const result = await chrome.storage.local.get([
    TOKENS_KEY,
    SOL_AMOUNT_KEY,
    "solPrice",
    "solPriceUpdatedAt",
    "solAddedAt",
    "solAddedPrice"
  ]);
  const customAssets = Array.isArray(result[TOKENS_KEY]) ? result[TOKENS_KEY] : [];
  const baseAssets = [
    {
      ...DEFAULT_TOKENS[0],
      price: Number(result.solPrice) || FALLBACK_PRICES.SOL,
      amount: Number(result[SOL_AMOUNT_KEY]) || 0,
      addedAt: result.solAddedAt || null,
      addedPrice: Number(result.solAddedPrice) || Number(result.solPrice) || FALLBACK_PRICES.SOL,
      updatedAt: result.solPriceUpdatedAt || null
    },
    ...customAssets
  ];

  const pricedAssets = await Promise.all(
    baseAssets.map(async (asset) => {
      try {
        return await fetchAssetSnapshot(asset);
      } catch (error) {
        return {
          ...asset,
          error: error instanceof Error ? error.message : "Unable to load price"
        };
      }
    })
  );

  await chrome.storage.local.set({
    [TOKENS_KEY]: pricedAssets.filter((asset) => asset.kind !== "coin")
  });

  return pricedAssets;
}

async function fetchSolPrice() {
  const data = await tokensRequest("/assets/solana");
  const price = readNestedPrice(data);

  if (!Number.isFinite(price)) {
    throw new Error("SOL price was missing from the Tokens API response");
  }

  return price;
}

async function updateSolBadge() {
  try {
    const price = await fetchSolPrice();
    await chrome.storage.local.set({
      solPrice: price,
      solPriceUpdatedAt: Date.now(),
      solPriceError: ""
    });

    await chrome.action.setBadgeText({ text: "" });
    await chrome.action.setTitle({
      title: `SOL: $${price.toLocaleString(undefined, {
        maximumFractionDigits: 4
      })}`
    });
  } catch (error) {
    await chrome.storage.local.set({
      solPriceError: error instanceof Error ? error.message : "Unable to update SOL price"
    });
    await chrome.action.setBadgeText({ text: "" });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(PRICE_ALARM, { periodInMinutes: 5 });
  updateSolBadge();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(PRICE_ALARM, { periodInMinutes: 5 });
  updateSolBadge();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PRICE_ALARM) {
    updateSolBadge();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "GET_HOLDINGS") return false;

  getTrackedAssetsWithPrices()
    .then((assets) => sendResponse({ ok: true, assets }))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Unable to load holdings"
      });
    });

  return true;
});
