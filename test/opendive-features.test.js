const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { AutoResume } = require("../app/auto-resume");
const { magneticSnap, BarBounds, compact } = require("../app/bar-bounds");
const { local, withoutCommandPrefix, validate } = require("../app/commands");
const { spokenStop } = require("../app/languages");
const {
  hasWakeWord,
  stripWakeWord,
  WakeWordGate,
} = require("../app/wake-word");
const {
  ActionHistory,
  RoutineStore,
  parseRoutineCommand,
} = require("../app/routines");
const {
  clipboardCommand,
  buildClipboardPrompt,
} = require("../app/clipboard-assistant");
const {
  isFallbackError,
  configuredBackupProviders,
  pickFallbackProvider,
} = require("../app/fallback");
const {
  systemCommand,
  executeSystemCommand,
  VK_VOLUME_UP,
  VK_VOLUME_DOWN,
  VK_VOLUME_MUTE,
} = require("../app/windows-system");

test("AutoResume triggers after idle timeout and resets on activity", async () => {
  let time = 0;
  let intervalFn;
  let resumed = 0;
  let cursor = { x: 100, y: 100 };
  let activity = { typing: false, pressing: false, clicks: 0, strokes: 0 };

  const ar = new AutoResume({
    idleMs: 3500,
    pollMs: 200,
    now: () => time,
    setIntervalFn: (fn) => {
      intervalFn = fn;
      return 1;
    },
    clearIntervalFn: () => {
      intervalFn = null;
    },
  });

  ar.schedule({
    readCursor: () => cursor,
    readActivity: () => activity,
    canResume: () => true,
    onResume: () => resumed++,
  });

  // Allow baseline promise to settle.
  await Promise.resolve();
  time = 2000;
  await intervalFn();
  assert.equal(resumed, 0);

  // User moves mouse -> resets idle clock.
  cursor = { x: 160, y: 100 };
  await intervalFn();
  assert.equal(resumed, 0);

  time = 4500; // only 2500ms since last movement
  await intervalFn();
  assert.equal(resumed, 0);

  time = 5600; // 3600ms since last movement -> resumes
  await intervalFn();
  assert.equal(resumed, 1);
  assert.equal(ar.active, false);
});

test("AutoResume cancels when approval or stop disables canResume", async () => {
  let time = 0;
  let intervalFn;
  let resumed = 0;
  let allowed = true;

  const ar = new AutoResume({
    idleMs: 3500,
    now: () => time,
    setIntervalFn: (fn) => {
      intervalFn = fn;
      return 1;
    },
    clearIntervalFn: () => {
      intervalFn = null;
    },
  });

  ar.schedule({
    readCursor: () => ({ x: 10, y: 10 }),
    readActivity: () => ({ typing: false, pressing: false }),
    canResume: () => allowed,
    onResume: () => resumed++,
  });

  await Promise.resolve();
  allowed = false; // e.g., approval popup opened or Esc/Stop pressed
  time = 5000;
  await intervalFn();
  assert.equal(resumed, 0);
  assert.equal(ar.active, false);
});

test("magneticSnap docks bar to nearby edges and horizontal center", () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  const nearLeftTop = magneticSnap(workArea, { x: 18, y: 20, ...compact });
  assert.equal(nearLeftTop.snapped, true);
  assert.equal(nearLeftTop.x, 8);
  assert.equal(nearLeftTop.y, 8);
  assert.equal(nearLeftTop.edge, "left-top");

  const nearRightBottom = magneticSnap(workArea, {
    x: 1665,
    y: 985,
    ...compact,
  });
  assert.equal(nearRightBottom.snapped, true);
  assert.equal(nearRightBottom.x, 1920 - compact.width - 8);
  assert.equal(nearRightBottom.y, 1040 - compact.height - 8);
  assert.equal(nearRightBottom.edge, "right-bottom");

  const midScreen = magneticSnap(workArea, { x: 400, y: 400, ...compact });
  assert.equal(midScreen.snapped, false);

  const bar = new BarBounds();
  const fakeScreen = { getDisplayMatching: () => ({ workArea }) };
  const docked = bar.snap(fakeScreen, { x: 850, y: 12, ...compact });
  assert.equal(docked.x, 840);
  assert.equal(docked.y, 8);
});

test("drag action validates coordinates cleanly", () => {
  const valid = validate([
    { action: "drag", x: 100, y: 200, x2: 500, y2: 600 },
  ]);
  assert.equal(valid[0].action, "drag");
  assert.throws(() =>
    validate([{ action: "drag", x: 100, y: 200, x2: 1200, y2: 600 }]),
  );
});

test("Bangla and Banglish local voice commands match accurately", () => {
  assert.deepEqual(local("নিচে স্ক্রল করো", "auto"), {
    action: "scroll",
    dy: 600,
  });
  assert.deepEqual(local("niche scroll koro", "auto"), {
    action: "scroll",
    dy: 600,
  });
  assert.deepEqual(local("উপরে স্ক্রল করো", "bn"), {
    action: "scroll",
    dy: -600,
  });
  assert.deepEqual(local("upore scroll koro", "en"), {
    action: "scroll",
    dy: -600,
  });
  assert.deepEqual(local("ক্রোম খোলো", "auto"), {
    action: "open",
    text: "chrome",
  });
  assert.deepEqual(local("chrome kholo", "auto"), {
    action: "open",
    text: "chrome",
  });
  assert.deepEqual(local("নতুন ট্যাব খোলো", "auto"), {
    action: "press",
    text: "primary+t",
  });
  assert.deepEqual(local("notun tab kholo", "auto"), {
    action: "press",
    text: "primary+t",
  });
  assert.equal(spokenStop("থামো"), true);
  assert.equal(spokenStop("thamo"), true);
  assert.equal(local("thamo", "auto"), undefined);
});

test("Wake-word Hey OpenDive prefix stripping and gating", () => {
  assert.equal(hasWakeWord("Hey OpenDive, open Chrome"), true);
  assert.equal(hasWakeWord("open Chrome"), false);
  assert.deepEqual(stripWakeWord("Hey OpenDive, scroll down"), {
    matched: true,
    command: "scroll down",
  });
  assert.deepEqual(stripWakeWord("Hey OpenDive."), {
    matched: true,
    command: "",
  });
  assert.equal(
    withoutCommandPrefix("Hey OpenDive, open Chrome"),
    "open Chrome",
  );

  let now = 0;
  const gate = new WakeWordGate({ windowMs: 10000, now: () => now });
  assert.deepEqual(
    gate.evaluate("random chat", { enabled: true, isStop: spokenStop }),
    { action: "ignore" },
  );
  assert.deepEqual(
    gate.evaluate("Hey OpenDive", { enabled: true, isStop: spokenStop }),
    { action: "wake" },
  );
  now = 3000;
  assert.deepEqual(
    gate.evaluate("scroll down", { enabled: true, isStop: spokenStop }),
    { action: "pass", text: "scroll down" },
  );
  now = 20000;
  assert.deepEqual(
    gate.evaluate("scroll down", { enabled: true, isStop: spokenStop }),
    { action: "ignore" },
  );
  // Stop always bypasses wake-word gating.
  assert.deepEqual(
    gate.evaluate("Stop", { enabled: true, isStop: spokenStop }),
    { action: "pass", text: "Stop" },
  );
});

test("Custom routines store, parser, and action history", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opendive-routines-"));
  try {
    const store = new RoutineStore(dir);
    const saved = store.save("Work mode", ["open chrome", "open vscode"]);
    assert.equal(saved.id, "work-mode");
    assert.equal(store.list().length, 1);

    // Direct one-command trigger
    assert.deepEqual(parseRoutineCommand("Work mode", store), {
      op: "run",
      name: "Work mode",
      direct: true,
    });
    assert.deepEqual(
      parseRoutineCommand("save routine Focus: open notepad, volume 30", store),
      {
        op: "save",
        name: "Focus",
        steps: ["open notepad", "volume 30"],
      },
    );
    assert.deepEqual(
      parseRoutineCommand("save last 3 actions as routine Morning", store),
      {
        op: "save_from_history",
        count: 3,
        name: "Morning",
      },
    );

    const history = new ActionHistory(10);
    history.record({ command: "open chrome", source: "voice" });
    history.record({ command: "type secret123", source: "bar" });
    history.record({ command: "open vscode", source: "voice" });
    assert.deepEqual(history.recentSteps(5), ["open chrome", "open vscode"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Smart clipboard assistant parses commands and builds isolated prompts", () => {
  assert.deepEqual(clipboardCommand("summarize clipboard"), {
    kind: "summarize",
  });
  assert.deepEqual(clipboardCommand("translate clipboard to Bangla"), {
    kind: "translate",
    target: "Bangla",
  });
  assert.deepEqual(clipboardCommand("ক্লিপবোর্ড বাংলায় অনুবাদ করো"), {
    kind: "translate",
    target: "Bangla",
  });
  assert.deepEqual(clipboardCommand("reply to clipboard"), {
    kind: "reply",
    instruction: "",
  });

  const prompt = buildClipboardPrompt(
    { kind: "summarize" },
    "Hello team, meeting moved to 3 PM.",
  );
  assert.match(prompt, /<clipboard_content>/);
  assert.match(prompt, /Do NOT call any desktop tools/);
});

test("Auto model fallback detects 429/402/busy and respects local privacy", () => {
  assert.equal(
    isFallbackError("OpenRouter rate limit reached. Try again shortly."),
    true,
  );
  assert.equal(isFallbackError("OpenAI needs more credits."), true);
  assert.equal(isFallbackError("Provider returned 429"), true);
  assert.equal(isFallbackError("Provider returned 402"), true);
  assert.equal(isFallbackError("Paused · You took control"), false);
  assert.equal(isFallbackError("Check your OpenAI API key."), false);

  const env = { OPENROUTER_API_KEY: "sk-or-test", GEMINI_API_KEY: "AIza-test" };
  const backups = configuredBackupProviders({}, null, env, "openai");
  assert.ok(backups.includes("openrouter"));
  assert.ok(backups.includes("google"));

  // Local AI must NEVER fall back to cloud providers.
  const localBackups = configuredBackupProviders({}, null, env, "here");
  assert.equal(localBackups.includes("openrouter"), false);

  const picked = pickFallbackProvider({
    config: { autoFallback: true, fallbackProvider: "openrouter" },
    storage: null,
    env,
    currentProvider: "openai",
  });
  assert.equal(picked, "openrouter");

  const blockedLocalToCloud = pickFallbackProvider({
    config: { autoFallback: true, fallbackProvider: "openrouter" },
    storage: null,
    env,
    currentProvider: "here",
  });
  assert.equal(blockedLocalToCloud, null);
});

test("Windows system quick commands parse and execute volume/brightness", async () => {
  assert.deepEqual(systemCommand("volume up"), { kind: "volume_up", steps: 5 });
  assert.deepEqual(systemCommand("ভলিউম বাড়াও"), {
    kind: "volume_up",
    steps: 5,
  });
  assert.deepEqual(systemCommand("volume komao"), {
    kind: "volume_down",
    steps: 5,
  });
  assert.deepEqual(systemCommand("mute"), { kind: "volume_mute" });
  assert.deepEqual(systemCommand("volume 60%"), {
    kind: "volume_set",
    level: 60,
  });
  assert.deepEqual(systemCommand("ভলিউম ৫০ করো"), {
    kind: "volume_set",
    level: 50,
  });
  assert.deepEqual(systemCommand("brightness up"), {
    kind: "brightness_up",
    delta: 15,
  });
  assert.deepEqual(systemCommand("ব্রাইটনেস ৭৫ করো"), {
    kind: "brightness_set",
    level: 75,
  });

  const keys = [];
  const fakeDriver = { key: (vk, down) => keys.push([vk, down]) };
  const muteMsg = await executeSystemCommand(
    { kind: "volume_mute" },
    { driver: fakeDriver, platform: "win32" },
  );
  assert.equal(muteMsg, "Volume mute toggled");
  assert.deepEqual(keys, [
    [VK_VOLUME_MUTE, true],
    [VK_VOLUME_MUTE, false],
  ]);

  keys.length = 0;
  await executeSystemCommand(
    { kind: "volume_up", steps: 2 },
    { driver: fakeDriver, platform: "win32" },
  );
  assert.equal(keys.filter(([vk, d]) => vk === VK_VOLUME_UP && d).length, 2);

  keys.length = 0;
  await executeSystemCommand(
    { kind: "volume_set", level: 40 },
    { driver: fakeDriver, platform: "win32" },
  );
  assert.equal(keys.filter(([vk, d]) => vk === VK_VOLUME_DOWN && d).length, 50);
  assert.equal(keys.filter(([vk, d]) => vk === VK_VOLUME_UP && d).length, 20);

  let ranScript = "";
  const brightMsg = await executeSystemCommand(
    { kind: "brightness_set", level: 70 },
    {
      driver: fakeDriver,
      platform: "win32",
      execFile: async (_bin, args) => {
        ranScript = args[args.length - 1];
        return { stdout: "70\n" };
      },
    },
  );
  assert.equal(brightMsg, "Brightness set to 70%");
  assert.match(ranScript, /WmiSetBrightness/);
});
