// Auto model/provider fallback for OpenDive.
// Automatically switches to a user-configured backup provider when the primary
// provider is rate-limited (429), out of credits (402), busy/overloaded (503/529),
// or times out. Never silently falls back from a local AI to a cloud AI.
const { defaults, slots, readKey } = require("./providers");

const localProviders = new Set(["here", "ollama", "studio", "minicpm"]);
const backupOrder = [
  "openrouter",
  "google",
  "openai",
  "deepseek",
  "vercel",
  "trustedrouter",
  "custom",
  "chatgpt",
  "here",
  "ollama",
];

function isFallbackError(errorOrMessage) {
  const text =
    typeof errorOrMessage === "string"
      ? errorOrMessage
      : String(errorOrMessage?.message || "");
  if (!text) return false;
  // Never trigger fallback on user pauses, cancellations, or auth failures.
  if (
    /^(?:Paused|Cancelled|Action cancelled|Check your .+ API key)/i.test(text)
  )
    return false;
  return (
    /\b(?:402|429|503|529)\b/.test(text) ||
    /rate limit|too many requests|quota|needs more credits|insufficient.*credit|payment required|overloaded|temporarily unavailable|service unavailable|timed out|busy/i.test(
      text,
    )
  );
}

function isProviderReady(id, config, storage, env) {
  if (!Object.hasOwn(defaults, id)) return false;
  if (id === "custom") return Boolean(config.customBaseUrl);
  if (id === "chatgpt" || id === "here" || id === "ollama") return true;
  if (slots[id]) {
    try {
      return Boolean(readKey(id, config, storage, env));
    } catch {
      return false;
    }
  }
  return false;
}

function configuredBackupProviders(config, storage, env, currentProvider) {
  const currentIsLocal = localProviders.has(currentProvider);
  return backupOrder.filter((id) => {
    if (id === currentProvider) return false;
    // Privacy rule: never send local-only requests to a cloud fallback.
    if (currentIsLocal && !localProviders.has(id)) return false;
    return isProviderReady(id, config, storage, env);
  });
}

function pickFallbackProvider({
  config,
  storage,
  env,
  currentProvider,
  attempted = new Set(),
}) {
  if (!config?.autoFallback) return null;
  const candidate = config.fallbackProvider;
  if (!candidate || candidate === currentProvider || attempted.has(candidate))
    return null;
  if (localProviders.has(currentProvider) && !localProviders.has(candidate))
    return null;
  if (!isProviderReady(candidate, config, storage, env)) return null;
  return candidate;
}

module.exports = {
  localProviders,
  isFallbackError,
  isProviderReady,
  configuredBackupProviders,
  pickFallbackProvider,
};
