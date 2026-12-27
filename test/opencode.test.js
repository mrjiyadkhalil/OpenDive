const test = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const {
  OpenCode,
  parseReply,
  extractTextFromJsonLine,
} = require("../app/opencode");
const { validModel, saveConfig, defaults } = require("../app/providers");
const { useDeepgram, ready, transcribe } = require("../app/local-services");

const fakeShot =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("providers: opencode allows empty default model or provider/model#variant", () => {
  assert.equal(defaults.opencode, "");
  assert.equal(validModel("opencode", ""), true);
  assert.equal(validModel("opencode", "anthropic/claude-sonnet-4"), true);
  assert.equal(validModel("opencode", "openai/gpt-5#high"), true);
  assert.equal(validModel("opencode", "bad model with spaces"), false);

  const saved = saveConfig(
    {},
    {
      provider: "opencode",
      model: "openai/gpt-5",
      preferences: "",
    },
    { isEncryptionAvailable: () => true },
  );
  assert.equal(saved.provider, "opencode");
  assert.equal(saved.models.opencode, "openai/gpt-5");
});

test("parseReply: extracts steps or answer from raw JSON or fenced JSON", () => {
  const steps = parseReply(
    '```json\n{"steps":[{"action":"click","x":10,"y":20,"effect":"none"}]}\n```',
  );
  assert.equal(Array.isArray(steps.steps), true);
  assert.equal(steps.steps[0].action, "click");

  const ans = parseReply('{"answer":"All done."}');
  assert.equal(ans.answer, "All done.");

  const plain = parseReply("Plain text answer");
  assert.equal(plain.answer, "Plain text answer");
});

test("extractTextFromJsonLine: parses sessionID and text parts", () => {
  const parsed = extractTextFromJsonLine(
    JSON.stringify({
      type: "text",
      sessionID: "ses_123",
      part: { text: "hello" },
    }),
  );
  assert.equal(parsed.sessionId, "ses_123");
  assert.equal(parsed.text, "hello");
  assert.equal(parsed.isJson, true);
});

test("OpenCode.ask: sends screenshot file, executes validated steps, cleans up temp file, and finishes", async () => {
  const seenFiles = [];
  const acted = [];
  let doneText = "";
  let round = 0;

  const client = new OpenCode(
    "",
    {
      model: "openai/gpt-5",
      preferences: "",
      arm: () => {},
      status: () => {},
      frame: async () => fakeShot,
      act: async (steps) => {
        acted.push(steps);
        return "ok";
      },
      done: (text) => {
        doneText = text;
      },
      fail: (err) => {
        throw err;
      },
    },
    async ({ file, model, sessionId }) => {
      assert.equal(model, "openai/gpt-5");
      assert.equal(existsSync(file), true);
      seenFiles.push(file);
      round++;
      if (round === 1) {
        return {
          sessionId: "ses_abc",
          text: JSON.stringify({
            steps: [{ action: "click", x: 120, y: 240, effect: "none" }],
          }),
        };
      }
      assert.equal(sessionId, "ses_abc");
      return {
        sessionId: "ses_abc",
        text: JSON.stringify({ answer: "Clicked the button." }),
      };
    },
  );

  await client.ask("Click the button");
  assert.equal(acted.length, 1);
  assert.equal(acted[0][0].action, "click");
  assert.equal(doneText, "Clicked the button.");
  for (const file of seenFiles) {
    assert.equal(existsSync(file), false);
  }
});

test("Deepgram voice: ready and transcribe use DEEPGRAM_API_KEY and nova-3", async () => {
  useDeepgram("dg_test_key", "nova-3");
  try {
    const url = await ready("whisper");
    assert.equal(url, "https://api.deepgram.com");

    let calledUrl = "";
    let calledAuth = "";
    const text = await transcribe(
      "data:audio/wav;base64,UklGRg==",
      async (endpoint, init) => {
        calledUrl = endpoint;
        calledAuth = init.headers.Authorization;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            results: {
              channels: [{ alternatives: [{ transcript: "open chrome" }] }],
            },
          }),
        };
      },
      new AbortController().signal,
      "en",
    );
    assert.equal(text, "open chrome");
    assert.match(calledUrl, /model=nova-3/);
    assert.equal(calledAuth, "Token dg_test_key");
  } finally {
    useDeepgram("");
  }
});
