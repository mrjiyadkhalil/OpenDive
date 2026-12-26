// Local Windows system quick commands: Volume (up/down/mute/set) & Brightness (up/down/set).
// Supports English, Bangla, and Banglish voice/typed commands with zero shell interpolation.
const { execFile: nodeExecFile } = require("node:child_process");
const { promisify } = require("node:util");
const { withoutCommandPrefix } = require("./commands");
const { withoutTrailingPunctuation } = require("./languages");

const execFileAsync = promisify(nodeExecFile);

// Win32 virtual key codes for media volume keys.
const VK_VOLUME_MUTE = 0xad;
const VK_VOLUME_DOWN = 0xae;
const VK_VOLUME_UP = 0xaf;

const bengaliDigits = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

function normalizeDigits(text) {
  return String(text || "").replace(/[০-৯]/g, (ch) => bengaliDigits[ch] || ch);
}

function cleanInput(input) {
  return normalizeDigits(
    withoutTrailingPunctuation(
      withoutCommandPrefix(String(input || "").trim()),
    ),
  )
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function clampPercent(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 0 || rounded > 100) return null;
  return rounded;
}

function systemCommand(input) {
  const text = cleanInput(input);
  if (!text) return null;

  // Volume mute / unmute
  if (
    /^(?:toggle\s+)?(?:mute|unmute)(?:\s+(?:the\s+)?(?:volume|audio|sound))?$/.test(
      text,
    ) ||
    /^(?:mute|unmute)\s+koro$/.test(text) ||
    /^(?:sound|volume)\s+bondho\s+koro$/.test(text) ||
    /^(?:মিউট|আনমিউট)\s*(?:করো|করুন)?$/u.test(text) ||
    /^(?:সাউন্ড|ভলিউম|আওয়াজ|আওয়াজ)\s*(?:বন্ধ|মিউট)\s*(?:করো|করুন)?$/u.test(
      text,
    )
  )
    return { kind: "volume_mute" };

  // Volume up
  if (
    /^(?:volume\s+up|(?:increase|raise|turn\s+up)\s+(?:the\s+)?(?:volume|sound)|louder)$/.test(
      text,
    ) ||
    /^(?:volume|sound|awaj)\s+(?:barao|baran|up\s+koro)$/.test(text) ||
    /^(?:ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ)\s*(?:বাড়াও|বাড়াও|বাড়ান|বাড়ান)$/u.test(text)
  )
    return { kind: "volume_up", steps: 5 };

  // Volume down
  if (
    /^(?:volume\s+down|(?:decrease|lower|reduce|turn\s+down)\s+(?:the\s+)?(?:volume|sound)|quieter)$/.test(
      text,
    ) ||
    /^(?:volume|sound|awaj)\s+(?:komao|koman|down\s+koro)$/.test(text) ||
    /^(?:ভলিউম|সাউন্ড|আওয়াজ|আওয়াজ)\s*(?:কমাও|কমান)$/u.test(text)
  )
    return { kind: "volume_down", steps: 5 };

  // Volume set N%
  const volSet =
    /^(?:set\s+)?(?:the\s+)?(?:volume|sound)\s+(?:to\s+)?(\d{1,3})\s*%?(?:\s+(?:koro|korun))?$/.exec(
      text,
    ) ||
    /^(?:ভলিউম|সাউন্ড)\s+(\d{1,3})\s*%?\s*(?:করো|করুন)?$/u.exec(text);
  if (volSet) {
    const level = clampPercent(volSet[1]);
    if (level !== null) return { kind: "volume_set", level };
  }

  // Brightness up
  if (
    /^(?:brightness\s+up|(?:increase|raise|turn\s+up)\s+(?:the\s+)?(?:screen\s+)?brightness|brighter)$/.test(
      text,
    ) ||
    /^(?:screen\s+)?(?:brightness|alo)\s+(?:barao|baran|up\s+koro)$/.test(
      text,
    ) ||
    /^(?:স্ক্রিন\s+)?(?:ব্রাইটনেস|আলো)\s*(?:বাড়াও|বাড়াও|বাড়ান|বাড়ান)$/u.test(
      text,
    )
  )
    return { kind: "brightness_up", delta: 15 };

  // Brightness down
  if (
    /^(?:brightness\s+down|(?:decrease|lower|reduce|turn\s+down)\s+(?:the\s+)?(?:screen\s+)?brightness|dimmer)$/.test(
      text,
    ) ||
    /^(?:screen\s+)?(?:brightness|alo)\s+(?:komao|koman|down\s+koro)$/.test(
      text,
    ) ||
    /^(?:স্ক্রিন\s+)?(?:ব্রাইটনেস|আলো)\s*(?:কমাও|কমান)$/u.test(text)
  )
    return { kind: "brightness_down", delta: 15 };

  // Brightness set N%
  const brightSet =
    /^(?:set\s+)?(?:the\s+)?(?:screen\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?(?:\s+(?:koro|korun))?$/.exec(
      text,
    ) ||
    /^(?:স্ক্রিন\s+)?(?:ব্রাইটনেস|আলো)\s+(\d{1,3})\s*%?\s*(?:করো|করুন)?$/u.exec(
      text,
    );
  if (brightSet) {
    const level = clampPercent(brightSet[1]);
    if (level !== null) return { kind: "brightness_set", level };
  }

  return null;
}

function tapKey(driver, vk, times = 1) {
  for (let i = 0; i < times; i++) {
    driver.key(vk, true);
    driver.key(vk, false);
  }
}

async function runBrightnessScript(script, execFile = execFileAsync) {
  try {
    const { stdout } = await execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { timeout: 6000, windowsHide: true },
    );
    return String(stdout || "").trim();
  } catch {
    throw Error("Brightness control is only available on built-in displays.");
  }
}

async function executeSystemCommand(
  cmd,
  { driver, execFile = execFileAsync, platform = process.platform } = {},
) {
  if (platform !== "win32")
    throw Error("System volume and brightness commands are Windows-only.");

  if (cmd.kind === "volume_mute") {
    tapKey(driver, VK_VOLUME_MUTE, 1);
    return "Volume mute toggled";
  }
  if (cmd.kind === "volume_up") {
    tapKey(driver, VK_VOLUME_UP, cmd.steps || 5);
    return "Volume increased";
  }
  if (cmd.kind === "volume_down") {
    tapKey(driver, VK_VOLUME_DOWN, cmd.steps || 5);
    return "Volume decreased";
  }
  if (cmd.kind === "volume_set") {
    const level = clampPercent(cmd.level);
    if (level === null) throw Error("Volume must be between 0 and 100.");
    // Each Windows volume step is 2%. Zero out first, then step up cleanly.
    tapKey(driver, VK_VOLUME_DOWN, 50);
    tapKey(driver, VK_VOLUME_UP, Math.round(level / 2));
    return `Volume set to ${level}%`;
  }
  if (cmd.kind === "brightness_set") {
    const level = clampPercent(cmd.level);
    if (level === null) throw Error("Brightness must be between 0 and 100.");
    const script = `(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1) | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]${level} } | Out-Null; Write-Output ${level}`;
    await runBrightnessScript(script, execFile);
    return `Brightness set to ${level}%`;
  }
  if (cmd.kind === "brightness_up" || cmd.kind === "brightness_down") {
    const delta = Math.max(1, Math.min(50, Math.round(cmd.delta || 15)));
    const signed = cmd.kind === "brightness_up" ? delta : -delta;
    const script = `$cur = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness; $next = [Math]::Max(0, [Math]::Min(100, [int]$cur + (${signed}))); (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1) | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$next } | Out-Null; Write-Output $next`;
    const next = await runBrightnessScript(script, execFile);
    return next
      ? `Brightness ${next}%`
      : cmd.kind === "brightness_up"
        ? "Brightness increased"
        : "Brightness decreased";
  }
  throw Error("Unsupported system command.");
}

module.exports = {
  systemCommand,
  executeSystemCommand,
  VK_VOLUME_MUTE,
  VK_VOLUME_DOWN,
  VK_VOLUME_UP,
};
