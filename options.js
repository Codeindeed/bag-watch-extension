const API_KEY_STORAGE_KEY = "tokensApiKey";

const els = {
  input: document.querySelector("#api-key-input"),
  save: document.querySelector("#save-button"),
  clear: document.querySelector("#clear-button"),
  status: document.querySelector("#status-message")
};

function setStatus(message, isError = false) {
  els.status.textContent = message;
  els.status.classList.toggle("error", isError);
}

async function loadKey() {
  const stored = await chrome.storage.local.get(API_KEY_STORAGE_KEY);
  els.input.value = stored[API_KEY_STORAGE_KEY] || "";
}

async function saveKey() {
  const key = els.input.value.trim();

  if (!key.startsWith("tok_")) {
    setStatus("Enter a valid Tokens.xyz key starting with tok_.", true);
    return;
  }

  await chrome.storage.local.set({ [API_KEY_STORAGE_KEY]: key });
  setStatus("API key saved.");
}

async function clearKey() {
  await chrome.storage.local.remove(API_KEY_STORAGE_KEY);
  els.input.value = "";
  setStatus("API key cleared.");
}

els.save.addEventListener("click", saveKey);
els.clear.addEventListener("click", clearKey);

loadKey();
