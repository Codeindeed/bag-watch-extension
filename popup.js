const API_BASE_URL = "https://api.tokens.xyz/v1";
const API_KEY_STORAGE_KEY = "tokensApiKey";
const TOKENS_KEY = "trackedTokens";
const SOL_AMOUNT_KEY = "solHoldingAmount";
const ASSET_PAGE_SIZE = 50;
const FALLBACK_PRICES = {
  SOL: 180,
  JUP: 0.95,
  BONK: 0.000022,
  USDC: 1,
  PYTH: 0.32,
  RAY: 2.4
};
const FALLBACK_ASSETS = [
  { assetId: "solana", symbol: "SOL", name: "Solana", price: FALLBACK_PRICES.SOL },
  { assetId: "jupiter", symbol: "JUP", name: "Jupiter", price: FALLBACK_PRICES.JUP },
  { assetId: "bonk", symbol: "BONK", name: "Bonk", price: FALLBACK_PRICES.BONK },
  { assetId: "usd-coin", symbol: "USDC", name: "USD Coin", price: FALLBACK_PRICES.USDC },
  { assetId: "pyth-network", symbol: "PYTH", name: "Pyth Network", price: FALLBACK_PRICES.PYTH },
  { assetId: "raydium", symbol: "RAY", name: "Raydium", price: FALLBACK_PRICES.RAY }
];

const DEFAULT_TOKENS = [
  {
    id: "sol",
    symbol: "SOL",
    name: "Solana",
    source: "Tokens.xyz",
    kind: "coin",
    assetId: "solana",
    amount: 0,
    addedAt: null,
    addedPrice: null,
    price: FALLBACK_PRICES.SOL
  }
];

const state = {
  tokens: [],
  selectedTokenId: "sol",
  detailTokenId: "",
  availableAssets: [],
  assetQuery: "",
  assetOffset: 0,
  hasMoreAssets: true,
  isLoadingAssets: false
};

const els = {
  portfolioValue: document.querySelector("#portfolio-value"),
  portfolioPnl: document.querySelector("#portfolio-pnl"),
  refreshButton: document.querySelector("#refresh-button"),
  settingsButton: document.querySelector("#settings-button"),
  updatedAt: document.querySelector("#updated-at"),
  tokenList: document.querySelector("#token-list"),
  addTokenForm: document.querySelector("#add-token-form"),
  openAddButton: document.querySelector("#open-add-button"),
  addBackButton: document.querySelector("#add-back-button"),
  assetSearchInput: document.querySelector("#asset-search-input"),
  assetBrowserList: document.querySelector("#asset-browser-list"),
  loadMoreAssets: document.querySelector("#load-more-assets"),
  detailScreen: document.querySelector("#asset-detail-screen"),
  detailBackButton: document.querySelector("#detail-back-button"),
  detailRemoveButton: document.querySelector("#detail-remove-button"),
  detailAvatar: document.querySelector("#detail-avatar"),
  detailSymbol: document.querySelector("#detail-symbol"),
  detailName: document.querySelector("#detail-name"),
  detailPrice: document.querySelector("#detail-price"),
  detailValue: document.querySelector("#detail-value"),
  detailEntry: document.querySelector("#detail-entry"),
  detailPnl: document.querySelector("#detail-pnl"),
  detailAmountInput: document.querySelector("#detail-amount-input"),
  detailSaveButton: document.querySelector("#detail-save-button"),
  statusMessage: document.querySelector("#status-message")
};

function formatUsd(value) {
  if (!Number.isFinite(value)) return "$--";

  return `$${value.toLocaleString(undefined, {
    minimumFractionDigits: value >= 1 ? 2 : 0,
    maximumFractionDigits: value >= 1 ? 2 : 8
  })}`;
}

function formatDate(timestamp) {
  if (!timestamp) return "Not updated yet";
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });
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

function normalizeMint(value) {
  return value.trim();
}

function makeAssetId(asset) {
  const id = asset.assetId || asset.id || asset.slug || asset.name || asset.symbol;
  return String(id).toLowerCase();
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

function readMint(value) {
  const variants = [
    value?.mint,
    value?.contractAddress,
    value?.address,
    value?.asset?.mint,
    value?.asset?.contractAddress,
    value?.primaryVariant?.mint,
    value?.primaryVariant?.address,
    value?.primaryVariant?.contractAddress,
    value?.variant?.mint,
    value?.variant?.address,
    value?.variant?.contractAddress
  ];

  return variants.find((candidate) => typeof candidate === "string" && candidate.length > 0) || "";
}

function setStatus(message, isError = false) {
  els.statusMessage.textContent = message;
  els.statusMessage.classList.toggle("error", isError);
}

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
    const body = await response.json().catch(() => null);
    const message = body?.error?.message || body?.message || `Tokens API request failed with ${response.status}`;
    throw new Error(message);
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
    value.variantMarket?.priceUSD,
    value.includes?.markets?.data?.[0]?.price,
    value.includes?.markets?.data?.[0]?.priceUsd,
    value.includes?.markets?.data?.[0]?.priceUSD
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

function portfolioChange(asset) {
  const price = Number(asset.price);
  const addedPrice = Number(asset.addedPrice);
  if (!Number.isFinite(price) || !Number.isFinite(addedPrice) || addedPrice <= 0) return null;
  return ((price - addedPrice) / addedPrice) * 100;
}

function portfolioSummary() {
  return state.tokens.reduce(
    (summary, token) => {
      const amount = Number(token.amount) || 0;
      const price = Number(token.price);
      const addedPrice = Number(token.addedPrice);
      const value = Number.isFinite(price) ? amount * price : 0;
      const cost = Number.isFinite(addedPrice) ? amount * addedPrice : 0;

      summary.value += value;
      summary.cost += cost;
      return summary;
    },
    { value: 0, cost: 0 }
  );
}

function assetMetaLine(token) {
  const entry = Number(token.addedPrice);
  const amount = Number(token.amount) || 0;

  if (amount > 0 && Number.isFinite(entry)) {
    return `${amount} ${token.symbol} @ ${formatUsd(entry)}`;
  }

  if (Number.isFinite(entry)) return `${token.name || token.symbol} @ ${formatUsd(entry)}`;
  return token.error || token.name || token.source || "Tracked asset";
}

async function getStoredTokens() {
  const result = await chrome.storage.local.get([TOKENS_KEY, SOL_AMOUNT_KEY, "solPrice", "solPriceUpdatedAt"]);
  const customTokens = Array.isArray(result[TOKENS_KEY]) ? result[TOKENS_KEY] : [];
  const solToken = {
    ...DEFAULT_TOKENS[0],
    price: Number(result.solPrice) || FALLBACK_PRICES.SOL,
    amount: Number(result[SOL_AMOUNT_KEY]) || 0,
    addedAt: result.solAddedAt || null,
    addedPrice: Number(result.solAddedPrice) || Number(result.solPrice) || FALLBACK_PRICES.SOL,
    updatedAt: result.solPriceUpdatedAt || null
  };

  return [solToken, ...customTokens];
}

async function saveCustomTokens(tokens) {
  const sol = tokens.find((token) => token.kind === "coin");
  await chrome.storage.local.set({
    [TOKENS_KEY]: tokens.filter((token) => token.kind !== "coin"),
    [SOL_AMOUNT_KEY]: Number(sol?.amount) || 0,
    solAddedAt: sol?.addedAt || null,
    solAddedPrice: Number(sol?.addedPrice) || Number(sol?.price) || null
  });
}

async function fetchSolPrice() {
  const data = await tokensRequest("/assets/solana");
  const price = readNestedPrice(data);
  if (!Number.isFinite(price)) throw new Error("SOL price was not found");

  await chrome.storage.local.set({
    solPrice: price,
    solPriceUpdatedAt: Date.now(),
    solPriceError: ""
  });

  return price;
}

async function fetchSolAsset() {
  try {
    const data = await tokensRequest("/assets/solana");
    const price = readNestedPrice(data);
    if (!Number.isFinite(price)) throw new Error("SOL price was not found");

    await chrome.storage.local.set({
      solPrice: price,
      solPriceUpdatedAt: Date.now(),
      solPriceError: ""
    });

    return {
      assetId: readAssetId(data) || "solana",
      symbol: readSymbol(data).toUpperCase(),
      name: readName(data),
      source: readSource(data),
      price,
      change24h: readNestedChange(data),
      image: readNestedImage(data),
      updatedAt: Date.now()
    };
  } catch (_error) {
    return fallbackAssetSnapshot(DEFAULT_TOKENS[0]);
  }
}

async function fetchTokenPrice(mint) {
  const resolveParams = new URLSearchParams({ mint });
  const resolved = await tokensRequest(`/assets/resolve?${resolveParams.toString()}`);
  const assetId = resolved?.assetId || resolved?.resolution?.assetId || `solana-${mint}`;
  const marketParams = new URLSearchParams({ mint });
  const market = await tokensRequest(`/assets/${encodeURIComponent(assetId)}/variant-market?${marketParams.toString()}`);
  let price = readNestedPrice(market);

  if (!Number.isFinite(price)) {
    const detailParams = new URLSearchParams({ include: "markets", mint });
    const detail = await tokensRequest(`/assets/${encodeURIComponent(assetId)}?${detailParams.toString()}`);
    price = readNestedPrice(detail);
  }

  if (!Number.isFinite(price)) {
    throw new Error("That mint was found, but no USD price is available yet");
  }

  return {
    price,
    assetId,
    change24h: readNestedChange(market),
    image: readNestedImage(market)
  };
}

function readAssetCollection(payload) {
  const collection =
    payload?.data?.assets ||
    payload?.data?.items ||
    payload?.data?.results ||
    payload?.data ||
    payload?.assets ||
    payload?.items ||
    payload?.results ||
    payload?.collection ||
    payload;

  return Array.isArray(collection) ? collection : [];
}

function normalizeAsset(rawAsset) {
  const assetId = readAssetId(rawAsset);
  const symbol = readSymbol(rawAsset).toUpperCase();
  const name = readName(rawAsset);
  const mint = readMint(rawAsset);

  if (!assetId || !symbol) return null;

  return {
    id: makeAssetId({ assetId, symbol }),
    assetId,
    symbol,
    name,
    mint,
    kind: "asset",
    source: "Tokens.xyz",
    price: readNestedPrice(rawAsset),
    change24h: readNestedChange(rawAsset),
    image: readNestedImage(rawAsset),
    amount: 0,
    updatedAt: readNestedPrice(rawAsset) ? Date.now() : null,
    error: ""
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };
    return entities[char];
  });
}

function normalizeSearchValue(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function strictAssetSearchScore(asset, query) {
  const normalizedQuery = normalizeSearchValue(query);
  if (!normalizedQuery) return 1;

  const fields = [
    asset.symbol,
    asset.name,
    asset.mint,
    asset.assetId
  ].map(normalizeSearchValue);

  if (fields.some((field) => field === normalizedQuery)) return 100;
  if (normalizeSearchValue(asset.symbol).startsWith(normalizedQuery)) return 80;
  if (normalizeSearchValue(asset.name).startsWith(normalizedQuery)) return 60;

  return 0;
}

function filterStrictAssetSearch(assets, query) {
  const normalizedQuery = normalizeSearchValue(query);
  if (!normalizedQuery) return assets;

  return assets
    .map((asset) => ({
      asset,
      score: strictAssetSearchScore(asset, normalizedQuery)
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.asset.symbol.localeCompare(b.asset.symbol))
    .map((item) => item.asset);
}

function fallbackAvailableAssets(query = "") {
  return filterStrictAssetSearch(
    FALLBACK_ASSETS.map((asset) => normalizeAsset({
      ...asset,
      source: "Fallback"
    })).filter(Boolean),
    query
  );
}

async function fetchAvailableAssets(query = "", offset = 0) {
  const page = Math.floor(offset / ASSET_PAGE_SIZE) + 1;
  const params = new URLSearchParams({
    limit: String(ASSET_PAGE_SIZE),
    offset: String(offset),
    page: String(page),
    cursor: String(offset)
  });
  const trimmedQuery = query.trim();
  if (trimmedQuery) {
    params.set("query", trimmedQuery);
    params.set("q", trimmedQuery);
    params.set("search", trimmedQuery);
  }

  const paths = trimmedQuery
    ? [`/assets/search?${params.toString()}`, `/assets?${params.toString()}`]
    : [`/assets?${params.toString()}`, `/assets/curated?${params.toString()}`];

  let lastError = null;

  for (const path of paths) {
    try {
      const payload = await tokensRequest(path);
      const assets = readAssetCollection(payload)
        .map(normalizeAsset)
        .filter(Boolean);
      const strictAssets = filterStrictAssetSearch(assets, trimmedQuery);

      if (strictAssets.length) {
        return {
          assets: strictAssets,
          hasMore: assets.length >= ASSET_PAGE_SIZE
        };
      }
    } catch (error) {
      lastError = error;
    }
  }

  const fallbackAssets = fallbackAvailableAssets(trimmedQuery);
  if (fallbackAssets.length) return { assets: fallbackAssets, hasMore: false };
  if (lastError) throw lastError;
  return { assets: [], hasMore: false };
}

async function fetchAssetPrice(asset) {
  if (asset.kind === "coin" || asset.assetId === "solana") {
    return fetchSolAsset();
  }

  try {
    if (asset.mint) return fetchTokenPrice(asset.mint);

    const detail = await tokensRequest(`/assets/${encodeURIComponent(asset.assetId)}?include=markets`);
    const price = readNestedPrice(detail);

    if (!Number.isFinite(price)) {
      throw new Error(`${asset.symbol} has no USD price available yet`);
    }

    return {
      price,
      assetId: asset.assetId,
      change24h: readNestedChange(detail),
      image: readNestedImage(detail)
    };
  } catch (_error) {
    return fallbackAssetSnapshot(asset);
  }
}

async function refreshPrices() {
  setStatus("Refreshing prices...");
  els.refreshButton.disabled = true;

  try {
    const updatedTokens = await Promise.all(
      state.tokens.map(async (token) => {
        try {
          const { price, assetId, symbol, name, source, change24h, image } = await fetchAssetPrice(token);
          return {
            ...token,
            assetId,
            symbol: symbol || token.symbol,
            name: name || token.name,
            source: source || token.source,
            price,
            change24h,
            image: image || token.image,
            addedAt: token.addedAt || Date.now(),
            addedPrice: token.addedPrice || price,
            updatedAt: Date.now(),
            error: ""
          };
        } catch (error) {
          return {
            ...token,
            error: error instanceof Error ? error.message : "Could not update token"
          };
        }
      })
    );

    state.tokens = updatedTokens;
    await saveCustomTokens(state.tokens);
    render();
    setStatus("Prices updated.");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not update prices", true);
    render();
  } finally {
    els.refreshButton.disabled = false;
  }
}

function renderTokenList() {
  els.tokenList.innerHTML = "";

  state.tokens.forEach((token) => {
    const row = document.createElement("div");
    row.className = "token-row";
    row.tabIndex = 0;
    row.setAttribute("role", "button");
    row.setAttribute("aria-label", `View ${token.symbol} details`);
    row.addEventListener("click", () => openAssetDetail(token.id));
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openAssetDetail(token.id);
      }
    });

    const avatar = document.createElement("div");
    avatar.className = "asset-avatar";
    if (token.image) {
      const img = document.createElement("img");
      img.src = token.image;
      img.alt = "";
      avatar.append(img);
    } else {
      avatar.textContent = token.symbol.slice(0, 2);
    }

    const name = document.createElement("div");
    name.className = "token-name";

    const symbol = document.createElement("span");
    symbol.className = "token-symbol";
    symbol.textContent = token.symbol;

    const source = document.createElement("span");
    source.className = "token-source";
    source.textContent = token.error || assetMetaLine(token);

    const price = document.createElement("span");
    price.className = "token-price";
    const amount = Number(token.amount) || 0;
    const value = amount * Number(token.price);
    price.innerHTML = `<strong>${formatUsd(Number.isFinite(value) && amount > 0 ? value : Number(token.price))}</strong>`;

    const trend = document.createElement("span");
    const change = portfolioChange(token);
    trend.className = `trend-pill ${Number.isFinite(change) ? (change >= 0 ? "long" : "short") : "flat"}`;
    trend.textContent = Number.isFinite(change)
      ? `${change >= 0 ? "+" : "-"}${Math.abs(change).toFixed(2)}%`
      : "Flat";

    name.append(symbol, source);
    const metrics = document.createElement("span");
    metrics.className = "token-metrics";
    metrics.append(price, trend);

    row.append(avatar, name, metrics);

    if (token.kind !== "coin") {
      const removeButton = document.createElement("button");
      removeButton.className = "remove-token";
      removeButton.type = "button";
      removeButton.title = `Remove ${token.symbol}`;
      removeButton.setAttribute("aria-label", `Remove ${token.symbol}`);
      removeButton.textContent = "x";
      removeButton.addEventListener("click", (event) => {
        event.stopPropagation();
        removeToken(token.id);
      });
      row.append(removeButton);
    } else {
      const spacer = document.createElement("span");
      row.append(spacer);
    }

    els.tokenList.append(row);
  });
}

function renderAssetPicker() {
  const selectedValue = state.selectedTokenId;
  els.assetBrowserList.innerHTML = "";

  if (!state.availableAssets.length) {
    const empty = document.createElement("p");
    empty.className = "empty-assets";
    empty.textContent = state.isLoadingAssets
      ? "Loading assets..."
      : state.assetQuery
        ? "No exact asset match"
        : "No assets loaded";
    els.assetBrowserList.append(empty);
    els.loadMoreAssets.disabled = state.isLoadingAssets || !state.hasMoreAssets;
    els.loadMoreAssets.textContent = state.isLoadingAssets
      ? "Loading..."
      : state.hasMoreAssets
        ? "Load more"
        : "No more assets";
    return;
  }

  state.availableAssets.forEach((asset) => {
    const row = document.createElement("button");
    row.className = "asset-browser-row";
    row.type = "button";
    row.addEventListener("click", () => {
      state.selectedTokenId = asset.id;
      renderAssetPicker();
    });

    const avatar = document.createElement("span");
    avatar.className = "asset-avatar";
    if (asset.image) {
      const img = document.createElement("img");
      img.src = asset.image;
      img.alt = "";
      avatar.append(img);
    } else {
      avatar.textContent = asset.symbol.slice(0, 2);
    }

    const copy = document.createElement("span");
    copy.className = "asset-browser-copy";
    copy.innerHTML = `<strong>${escapeHtml(asset.symbol)}</strong><small>${escapeHtml(asset.name)}</small>`;

    const price = document.createElement("span");
    price.className = "asset-browser-price";
    price.textContent = formatUsd(Number(asset.price));

    row.classList.toggle("selected", asset.id === selectedValue);
    row.append(avatar, copy, price);
    els.assetBrowserList.append(row);
  });

  els.loadMoreAssets.disabled = state.isLoadingAssets || !state.hasMoreAssets;
  els.loadMoreAssets.textContent = state.isLoadingAssets
    ? "Loading..."
    : state.hasMoreAssets
      ? "Load more"
      : "No more assets";
}

function renderAssetDetail() {
  const token = state.tokens.find((item) => item.id === state.detailTokenId);
  if (!token) {
    els.detailScreen.hidden = true;
    return;
  }

  const amount = Number(token.amount) || 0;
  const price = Number(token.price);
  const entry = Number(token.addedPrice);
  const value = Number.isFinite(price) ? amount * price : 0;
  const cost = Number.isFinite(entry) ? amount * entry : 0;
  const pnl = value - cost;
  const change = portfolioChange(token);

  els.detailAvatar.innerHTML = "";
  if (token.image) {
    const img = document.createElement("img");
    img.src = token.image;
    img.alt = "";
    els.detailAvatar.append(img);
  } else {
    els.detailAvatar.textContent = token.symbol.slice(0, 2);
  }

  els.detailSymbol.textContent = token.symbol;
  els.detailName.textContent = token.name || token.source || "Tracked asset";
  els.detailPrice.textContent = formatUsd(price);
  els.detailValue.textContent = formatUsd(value);
  els.detailEntry.textContent = formatUsd(entry);
  els.detailPnl.textContent = `${formatUsd(pnl)}${Number.isFinite(change) ? ` (${change >= 0 ? "+" : ""}${change.toFixed(2)}%)` : ""}`;
  els.detailPnl.classList.toggle("positive", pnl >= 0);
  els.detailPnl.classList.toggle("negative", pnl < 0);
  els.detailAmountInput.value = amount || "";
  els.detailRemoveButton.hidden = token.kind === "coin";
  els.detailScreen.hidden = false;
}

function openAssetDetail(tokenId) {
  state.detailTokenId = tokenId;
  renderAssetDetail();
}

function closeAssetDetail() {
  state.detailTokenId = "";
  els.detailScreen.hidden = true;
}

function openAddAsset() {
  els.addTokenForm.hidden = false;
  els.assetSearchInput.focus();
}

function closeAddAsset() {
  els.addTokenForm.hidden = true;
}

function render() {
  const sol = state.tokens.find((token) => token.id === "sol");
  const summary = portfolioSummary();
  const pnl = summary.value - summary.cost;
  const pnlPct = summary.cost > 0 ? (pnl / summary.cost) * 100 : null;

  els.portfolioValue.textContent = formatUsd(summary.value);
  els.portfolioPnl.textContent = `${pnl >= 0 ? "+" : ""}${formatUsd(pnl)}${
    Number.isFinite(pnlPct) ? ` (${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}%)` : ""
  }`;
  els.portfolioPnl.classList.toggle("positive", pnl >= 0);
  els.portfolioPnl.classList.toggle("negative", pnl < 0);
  els.updatedAt.textContent = `Updated ${formatDate(sol?.updatedAt)}`;
  renderTokenList();
  renderAssetPicker();
  renderAssetDetail();
}

async function addToken(event) {
  event.preventDefault();

  const selectedAsset =
    state.availableAssets.find((asset) => asset.id === state.selectedTokenId) ||
    state.availableAssets[0];

  if (!selectedAsset) {
    setStatus("Choose an asset to add.", true);
    return;
  }

  if (state.tokens.some((token) => token.assetId === selectedAsset.assetId || token.id === selectedAsset.id)) {
    setStatus("That asset is already in your list.", true);
    return;
  }

  setStatus(`Adding ${selectedAsset.symbol}...`);

  try {
    const { price, assetId, change24h, image } = await fetchAssetPrice(selectedAsset);
    const token = {
      ...selectedAsset,
      id: makeAssetId(selectedAsset),
      kind: "asset",
      assetId,
      price,
      change24h,
      image: image || selectedAsset.image,
      amount: 0,
      addedAt: Date.now(),
      addedPrice: price,
      updatedAt: Date.now(),
      error: ""
    };

    state.tokens.push(token);
    state.selectedTokenId = token.id;
    await saveCustomTokens(state.tokens);
    closeAddAsset();
    render();
    setStatus(`${token.symbol} added.`);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Could not add asset", true);
  }
}

async function removeToken(tokenId) {
  state.tokens = state.tokens.filter((token) => token.id !== tokenId);
  if (state.selectedTokenId === tokenId) state.selectedTokenId = "sol";
  if (state.detailTokenId === tokenId) closeAssetDetail();
  await saveCustomTokens(state.tokens);
  render();
  setStatus("Asset removed.");
}

async function updateHoldingAmount(tokenId, value) {
  const amount = Number(value);
  state.tokens = state.tokens.map((token) =>
    token.id === tokenId
      ? {
          ...token,
          amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
          addedAt: token.addedAt || Date.now(),
          addedPrice: token.addedPrice || token.price || null
        }
      : token
  );
  await saveCustomTokens(state.tokens);
  render();
  setStatus("Holdings updated.");
}

function dedupeAssets(assets) {
  const seen = new Set();
  return assets.filter((asset) => {
    const key = asset.assetId || asset.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function loadAssets(query = "", append = false) {
  const normalizedQuery = query.trim();
  const offset = append ? state.assetOffset : 0;

  if (!append) {
    state.assetOffset = 0;
    state.hasMoreAssets = true;
  }

  state.isLoadingAssets = true;
  renderAssetPicker();
  setStatus(append ? "Loading more assets..." : "Loading assets...");

  try {
    const previousCount = append ? state.availableAssets.length : 0;
    const result = await fetchAvailableAssets(normalizedQuery, offset);
    state.assetQuery = normalizedQuery;
    state.assetOffset = offset + result.assets.length;
    const nextAssets = append
      ? dedupeAssets([...state.availableAssets, ...result.assets])
      : result.assets;
    state.hasMoreAssets = result.hasMore && nextAssets.length > previousCount;
    state.availableAssets = nextAssets;
    renderAssetPicker();
    setStatus(state.availableAssets.length ? "Assets loaded." : "No assets found.");
  } catch (error) {
    if (!append) state.availableAssets = [];
    state.hasMoreAssets = false;
    renderAssetPicker();
    setStatus(error instanceof Error ? error.message : "Could not load assets", true);
  } finally {
    state.isLoadingAssets = false;
    renderAssetPicker();
  }
}

async function init() {
  state.tokens = await getStoredTokens();
  render();
  loadAssets();
  refreshPrices();
}

els.refreshButton.addEventListener("click", refreshPrices);
els.settingsButton.addEventListener("click", () => chrome.runtime.openOptionsPage());
els.openAddButton.addEventListener("click", openAddAsset);
els.addBackButton.addEventListener("click", closeAddAsset);
els.addTokenForm.addEventListener("submit", addToken);
els.loadMoreAssets.addEventListener("click", () => {
  loadAssets(state.assetQuery, true);
});
els.detailBackButton.addEventListener("click", closeAssetDetail);
els.detailRemoveButton.addEventListener("click", () => {
  if (state.detailTokenId) removeToken(state.detailTokenId);
});
els.detailSaveButton.addEventListener("click", () => {
  if (state.detailTokenId) updateHoldingAmount(state.detailTokenId, els.detailAmountInput.value);
});

let searchTimer = null;
els.assetSearchInput.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    loadAssets(els.assetSearchInput.value);
  }, 300);
});

init();
