const BADGE_CLASS = "solana-bag-badge";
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
let scanTimer = null;
let refreshTimer = null;
let observer = null;
let extensionContextActive = true;
let cachedAssets = [];

function usd(value) {
  if (!Number.isFinite(value)) return "$--";
  const digits = value >= 1 ? 2 : 6;
  return `$${value.toLocaleString(undefined, {
    minimumFractionDigits: value >= 1 ? 2 : 0,
    maximumFractionDigits: digits
  })}`;
}

function portfolioChange(asset) {
  const price = Number(asset.price);
  const addedPrice = Number(asset.addedPrice);
  if (!Number.isFinite(price) || !Number.isFinite(addedPrice) || addedPrice <= 0) return null;
  return ((price - addedPrice) / addedPrice) * 100;
}

function trendClass(asset) {
  const change = portfolioChange(asset);
  if (!Number.isFinite(change)) return "flat";
  return change >= 0 ? "long" : "short";
}

function trendLabel(asset) {
  const change = portfolioChange(asset);
  if (!Number.isFinite(change)) return "Flat";
  return `${change >= 0 ? "+" : "-"}${Math.abs(change).toFixed(2)}%`;
}

function fallbackLogo(symbol) {
  return `<span class="shw-fallback">${escapeHtml(String(symbol || "?").slice(0, 2))}</span>`;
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

function safeImageUrl(value) {
  const url = String(value || "");
  return /^https?:\/\//i.test(url) ? url : "";
}

function fallbackPriceForAsset(asset) {
  const symbol = String(asset?.symbol || "").toUpperCase();
  if (FALLBACK_PRICES[symbol]) return FALLBACK_PRICES[symbol];
  return Number(asset?.price) || Number(asset?.addedPrice) || 1;
}

function normalizeAssetForCard(asset) {
  const price = Number(asset?.price) || fallbackPriceForAsset(asset);
  return {
    ...asset,
    symbol: String(asset?.symbol || "ASSET").toUpperCase(),
    name: asset?.name || asset?.symbol || "Tracked asset",
    price,
    amount: Number(asset?.amount) || 0,
    addedPrice: Number(asset?.addedPrice) || price
  };
}

function makeBagBadge(asset) {
  const amount = Number(asset.amount) || 0;
  const price = Number(asset.price);
  const value = amount * price;
  const direction = trendClass(asset);
  const badge = document.createElement("span");

  badge.className = `${BADGE_CLASS} ${direction}`;
  badge.title = `${asset.symbol} bag: ${amount} x ${usd(price)} = ${usd(value)} | Since added: ${trendLabel(asset)}`;
  badge.textContent = `${usd(value)} ${trendLabel(asset)}`;

  return badge;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizedMentionText(text) {
  return String(text || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\$\s+([a-z0-9])/gi, "$$$1")
    .replace(/\s+/g, " ")
    .trim();
}

function getMentionedAssets(text, holdings) {
  const content = normalizedMentionText(text);
  const found = new Map();
  const cashtags = content.matchAll(/\$([a-z0-9]{1,20})\b/gi);

  for (const cashtag of cashtags) {
    const symbol = cashtag[1].toUpperCase();
    if (holdings.has(symbol)) found.set(symbol, holdings.get(symbol));
  }

  for (const asset of holdings.values()) {
    const key = String(asset.symbol).toUpperCase();
    if (found.has(key)) continue;

    const symbol = escapeRegExp(asset.symbol);
    const name = escapeRegExp(asset.name || "");
    const symbolPattern = new RegExp(`(^|[^a-z0-9])${symbol}([^a-z0-9]|$)`, "i");

    if (symbolPattern.test(content)) {
      found.set(key, asset);
      continue;
    }

    if (name && name.length > 2) {
      const namePattern = new RegExp(`(^|[^a-z0-9])${name}([^a-z0-9]|$)`, "i");
      if (namePattern.test(content)) found.set(key, asset);
    }
  }

  return [...found.values()];
}

function holdingsMapFromAssets(assets) {
  const holdings = new Map(
    assets
      .filter((asset) => Number(asset.amount) > 0 && Number.isFinite(Number(asset.price)))
      .map((asset) => [String(asset.symbol).toUpperCase(), asset])
  );

  return holdings;
}

function signatureForAssets(assets) {
  return assets
    .map((asset) => `${String(asset.symbol).toUpperCase()}:${asset.price}:${asset.amount}:${asset.addedPrice}`)
    .join("|");
}

function findTweetTextNodes() {
  const nodes = new Set();
  document.querySelectorAll("article").forEach((article) => {
    const tweetText = article.querySelector("[data-testid='tweetText']") || article.querySelector("[lang]");
    if (tweetText) nodes.add(tweetText);
  });

  document.querySelectorAll("[data-testid='tweetText']").forEach((node) => {
    if (!node.closest("article")) nodes.add(node);
  });

  return [...nodes];
}

function postTextForNode(textNode) {
  const article = textNode.closest("article");
  const source = article || textNode;
  const existingRows = [...source.querySelectorAll(".solana-bag-row")].map((row) => row.textContent).join(" ");
  return normalizedMentionText(source.innerText || source.textContent).replace(existingRows, "");
}

function renderInlineBags(assets, force = false) {
  const holdings = holdingsMapFromAssets(assets.map(normalizeAssetForCard));
  if (!holdings.size) {
    document.querySelectorAll(".solana-bag-row").forEach((row) => row.remove());
    return;
  }

  findTweetTextNodes().forEach((textNode) => {
    const existingRow = textNode.querySelector(".solana-bag-row");
    const cleanText = postTextForNode(textNode);
    const mentionedAssets = getMentionedAssets(cleanText, holdings);

    if (!mentionedAssets.length) {
      if (existingRow) existingRow.remove();
      delete textNode.dataset.solanaBagSignature;
      return;
    }

    const signature = signatureForAssets(mentionedAssets);
    if (!force && existingRow && textNode.dataset.solanaBagSignature === signature) return;

    if (existingRow) existingRow.remove();

    const badgeRow = document.createElement("div");
    badgeRow.className = "solana-bag-row";
    mentionedAssets.forEach((asset) => badgeRow.append(makeBagBadge(asset)));

    textNode.dataset.solanaBagSignature = signature;
    textNode.prepend(badgeRow);
  });
}

function hasExtensionContext() {
  return extensionContextActive && typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
}

function cleanupInvalidContext() {
  extensionContextActive = false;
  if (scanTimer) window.clearTimeout(scanTimer);
  if (refreshTimer) window.clearInterval(refreshTimer);
  if (observer) observer.disconnect();
}

function shouldStopForRuntimeError(message = "") {
  return message.toLowerCase().includes("extension context invalidated");
}

function renderFromAssets(assets, force = false) {
  cachedAssets = assets.map(normalizeAssetForCard);
  renderInlineBags(cachedAssets, force);
}

function loadHoldingsFromStorage(force = false) {
  if (!hasExtensionContext()) {
    cleanupInvalidContext();
    return;
  }

  try {
    chrome.storage.local.get(
      [TOKENS_KEY, SOL_AMOUNT_KEY, "solPrice", "solAddedAt", "solAddedPrice"],
      (stored) => {
        if (chrome.runtime.lastError) {
          if (shouldStopForRuntimeError(chrome.runtime.lastError.message)) cleanupInvalidContext();
          return;
        }

        const customAssets = Array.isArray(stored[TOKENS_KEY]) ? stored[TOKENS_KEY] : [];
        const solAsset = {
          id: "sol",
          symbol: "SOL",
          name: "Solana",
          kind: "coin",
          assetId: "solana",
          amount: Number(stored[SOL_AMOUNT_KEY]) || 0,
          price: Number(stored.solPrice) || FALLBACK_PRICES.SOL,
          addedAt: stored.solAddedAt || null,
          addedPrice: Number(stored.solAddedPrice) || Number(stored.solPrice) || FALLBACK_PRICES.SOL
        };

        renderFromAssets([solAsset, ...customAssets], force);
      }
    );
  } catch (_error) {
    cleanupInvalidContext();
  }
}

function loadHoldings() {
  if (!hasExtensionContext()) {
    cleanupInvalidContext();
    return;
  }

  try {
    chrome.runtime.sendMessage({ type: "GET_HOLDINGS" }, (response) => {
      if (chrome.runtime.lastError) {
        if (shouldStopForRuntimeError(chrome.runtime.lastError.message)) {
          cleanupInvalidContext();
          return;
        }

        loadHoldingsFromStorage(true);
        return;
      }

      if (!response?.ok || !Array.isArray(response.assets)) {
        loadHoldingsFromStorage(true);
        return;
      }

      renderFromAssets(response.assets, true);
    });
  } catch (_error) {
    loadHoldingsFromStorage(true);
  }
}

loadHoldingsFromStorage(true);
loadHoldings();
refreshTimer = window.setInterval(loadHoldings, 5 * 60 * 1000);

observer = new MutationObserver(() => {
  if (!hasExtensionContext()) {
    cleanupInvalidContext();
    return;
  }

  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(() => {
    if (cachedAssets.length) renderInlineBags(cachedAssets);
  }, 250);
});

observer.observe(document.documentElement, {
  childList: true,
  subtree: true
});
