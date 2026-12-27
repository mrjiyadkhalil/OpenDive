const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { existsSync, writeFileSync, unlinkSync } = require("node:fs");
const { homedir, tmpdir } = require("node:os");
const { join, delimiter } = require("node:path");
const { createInterface } = require("node:readline");
const {
  validate,
  maxSteps,
  InvalidPlan,
  LocalCommands,
  repeats,
  maxRounds,
  longPause,
} = require("./commands");
const { View } = require("./zoom");
const { quickInstructions: instructions } = require("./realtime");
const { Speech, noTranscript } = require("./speech");

const unsure =
  "OpenDive did the first part, but can’t tell if it’s finished. Check the screen, then ask for the next step.";
const leavesTraces = ({ action }) => /click|^type$/.test(action);
const mostRepeats = 5;
const mostInARow = 12;
const movesOn = ([step, key, ...more]) =>
  step?.action === "type" &&
  key?.action === "press" &&
  /^(?:tab|down|right)$/.test(key.text) &&
  !more.length;

function findCommand(env = process.env, platform = process.platform) {
  const win = platform === "win32";
  const home = homedir();
  const pathDirs = (env.PATH || env.Path || "")
    .split(delimiter)
    .filter(Boolean);
  const candidates = [];

  if (win) {
    const appData = env.APPDATA || join(home, "AppData", "Roaming");
    candidates.push(
      join(
        appData,
        "npm",
        "node_modules",
        "@opencode",
        "cli",
        "bin",
        "opencode.exe",
      ),
      join(appData, "npm", "opencode.exe"),
      join(home, ".local", "bin", "opencode.exe"),
    );
    for (const dir of pathDirs) {
      candidates.push(
        join(dir, "node_modules", "@opencode", "cli", "bin", "opencode.exe"),
        join(dir, "opencode.exe"),
      );
    }
  } else {
    candidates.push(
      join(home, ".local", "bin", "opencode"),
      "/opt/homebrew/bin/opencode",
      "/usr/local/bin/opencode",
    );
    for (const dir of pathDirs) {
      candidates.push(join(dir, "opencode"));
    }
  }

  for (const file of candidates) {
    if (file && existsSync(file)) return file;
  }
  return null;
}

function writeTempImage(dataUrl) {
  const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/.exec(
    String(dataUrl || ""),
  );
  if (!match) throw Error("Could not prepare screenshot for OpenCode.");
  const ext = match[1].toLowerCase() === "png" ? "png" : "jpg";
  const file = join(
    tmpdir(),
    `opendive-opencode-${randomBytes(8).toString("hex")}.${ext}`,
  );
  writeFileSync(file, Buffer.from(match[2], "base64"));
  return file;
}

function removeTempFile(file) {
  if (!file) return;
  try {
    unlinkSync(file);
  } catch {
    // Ignore cleanup errors.
  }
}

function extractTextFromJsonLine(line) {
  try {
    const event = JSON.parse(line);
    const sessionId =
      event?.sessionID || event?.sessionId || event?.session?.id || null;
    let text = "";
    if (event?.type === "text" && typeof event?.part?.text === "string") {
      text = event.part.text;
    } else if (typeof event?.text === "string") {
      text = event.text;
    } else if (
      event?.type === "assistant" &&
      typeof event?.content === "string"
    ) {
      text = event.content;
    } else if (typeof event?.message?.content === "string") {
      text = event.message.content;
    }
    return { sessionId, text, isJson: true };
  } catch {
    return { sessionId: null, text: "", isJson: false };
  }
}

function parseReply(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { answer: "" };
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(stripped.slice(start, end + 1));
      if (parsed && Array.isArray(parsed.steps)) {
        return { steps: parsed.steps };
      }
      if (parsed && typeof parsed.answer === "string") {
        return { answer: parsed.answer.trim() };
      }
    } catch {
      // Fall through to plain text answer.
    }
  }
  return { answer: trimmed };
}

function buildPrompt({
  userText,
  preferences,
  round,
  hint,
  mode,
  correction,
  box,
}) {
  const parts = [];
  if (round === 0) {
    parts.push(
      instructions,
      preferences || "",
      "IMPORTANT: You are acting as the vision planner for OpenDive.",
      "Do NOT call any OpenCode tools (no bash, no file edits, no search).",
      "Reply with ONLY a single JSON object and nothing else:",
      '- To perform desktop actions: {"steps":[{"action":"click","x":100,"y":200,"effect":"none"}]}',
      '- To reply or finish: {"answer":"Your concise reply to the user."}',
      `Allowed actions: open, move, click, double_click, right_click, scroll, press, type, label, box, line, copy_region, record, wait. Include "effect" ("none", "pay", "delete", "send", "move", "run", or "agree") on every step.`,
      `User request: ${userText}`,
    );
  } else if (correction) {
    parts.push(correction);
  } else {
    parts.push(
      mode || "Updated screen after your actions.",
      'Reply with ONLY a single JSON object: either {"steps":[...]} or {"answer":"..."}.',
    );
  }
  if (hint) parts.push(hint);
  if (box) parts.push("Return at most one step for this close-up.");
  return parts.filter(Boolean).join("\n\n");
}

class OpenCode {
  static label = "OpenCode";
  static rate = 16000;

  constructor(_key, callbacks, runner) {
    Object.assign(this, callbacks);
    this.shortcuts ??= new LocalCommands();
    this.runner = runner || runOpenCodeCli;
    this.history = [];
    this.rate = this.constructor.rate;
    this.speech = new Speech(
      () => {
        this.interrupt();
        this.status("Listening…");
      },
      (audio, pending) => this.ask(null, audio, pending),
      this.prepare,
      this.rate,
      this.working,
    );
  }

  async connect() {
    if (this.runner === runOpenCodeCli && !findCommand()) {
      throw Error(
        "OpenCode CLI was not found. Install opencode and make sure it is on PATH.",
      );
    }
  }

  audio(data) {
    if (this.closed) return;
    this.speech.push(data);
  }

  commit() {
    this.speech.flush();
  }

  async ask(text, audio, pending) {
    if (this.closed) return;
    this.turn?.abort();
    const turn = pending?.controller ?? new AbortController();
    this.turn = turn;

    try {
      if (audio && this.speech.recognize) {
        this.arm();
        this.status("Transcribing locally…");
        text = await this.speech.transcript(audio, turn.signal, pending);
        if (turn.signal.aborted) return;
        if (!text) return noTranscript(this, pending);
        const wake = this.wakeCheck?.(text);
        if (wake?.action === "ignore")
          return noTranscript(this, { brief: true });
        if (wake?.action === "wake") return this.missed?.(true);
        if (wake?.text) text = wake.text;
        this.partial?.(text);
        const workflow = this.workflow?.(text);
        if (workflow) {
          const result = await workflow;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        const step = this.shortcuts.match(text, this.language);
        const numbered = this.numbers?.(text);
        if (numbered) {
          const result = await numbered;
          if (!turn.signal.aborted) this.done(result);
          return;
        }
        if (step) {
          const result = await this.act(validate([step]), true);
          if (turn.signal.aborted) return;
          this.shortcuts.completed(step);
          this.done(result || "Done · " + text);
          return;
        }
        if (this.point && (await this.point(text))) {
          if (!turn.signal.aborted) this.done("Marked");
          return;
        }
        if (turn.signal.aborted) return;
        audio = null;
      }

      if (!text || !String(text).trim()) {
        this.done("Say or type a request for OpenCode.");
        return;
      }

      const view = new View(this);
      const past = [];
      let sessionId = null;
      let box;
      let correctionRound;
      let correctionText = "";

      for (let i = 0; i < maxRounds; i++) {
        if (i !== correctionRound) this.arm();
        let shot = null;
        if (i !== correctionRound) {
          this.status("Looking…");
          shot = await view.read(() => !turn.signal.aborted, box);
          if (turn.signal.aborted) return;
        }

        const prompt = buildPrompt({
          userText: text,
          preferences: this.preferences,
          round: i,
          hint: shot?.hint,
          mode: shot?.prompt,
          correction: i === correctionRound ? correctionText : "",
          box,
        });

        this.status("Thinking…");
        const tempFile = shot?.image ? writeTempImage(shot.image) : null;
        let output;
        try {
          output = await this.runner({
            prompt,
            file: tempFile,
            model: this.model || "",
            sessionId,
            signal: turn.signal,
          });
        } finally {
          removeTempFile(tempFile);
        }

        if (turn.signal.aborted) return;
        if (output?.sessionId) sessionId = output.sessionId;

        const parsed = parseReply(output?.text);
        if (!parsed.steps) {
          if (!parsed.answer) throw Error("No answer from OpenCode.");
          this.done(parsed.answer);
          return;
        }

        let next;
        try {
          next = view.resolve(parsed.steps);
        } catch (error) {
          if (correctionRound !== undefined || !(error instanceof InvalidPlan))
            throw error;
          correctionRound = i + 1;
          const size = box ? "one step" : `1 to ${maxSteps} steps`;
          const reason = error.hint ? ` ${error.message}. ${error.hint}` : "";
          correctionText = `Those steps could not run.${reason} Reply with ONLY JSON {"steps":[...]} with ${size}.`;
          continue;
        }

        const batch = Array.isArray(next) ? next : next.steps;
        if (!Array.isArray(batch) || !batch.length) {
          box = next?.box;
          continue;
        }
        const limit =
          batch.length === 1 && batch[0].action === "click"
            ? mostInARow
            : movesOn(batch)
              ? mostInARow
              : mostRepeats;
        if (repeats(past, batch, limit)) {
          this.done(past.some(leavesTraces) ? unsure : "Stopped repeating.");
          return;
        }
        past.push(...batch);

        const result = await this.act(batch);
        if (turn.signal.aborted) return;
        if (result && typeof result === "object" && result.box) {
          box = result.box;
        } else {
          box = undefined;
        }
      }

      this.paused?.(longPause);
    } catch (error) {
      if (!turn.signal.aborted && !this.closed)
        this.fail(error?.message || String(error));
    }
  }

  interrupt() {
    this.turn?.abort();
  }

  cancel() {
    this.turn?.abort();
  }

  reset() {
    this.history = [];
  }

  close() {
    this.closed = true;
    this.turn?.abort();
    this.speech.reset();
    this.history = [];
  }

  fail(message) {
    if (this.closed) return;
    this.close();
    this.error?.(message);
  }
}

function runOpenCodeCli({ prompt, file, model, sessionId, signal }) {
  const exe = findCommand();
  if (!exe) {
    return Promise.reject(
      Error(
        "OpenCode CLI was not found. Install opencode and make sure it is on PATH.",
      ),
    );
  }

  const args = ["run", "--format", "json", "--archived"];
  if (model) args.push("--model", model);
  if (sessionId) args.push("--session", sessionId);
  if (file) args.push("--file", file);
  args.push(prompt);

  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let capturedSessionId = sessionId || null;
    const textParts = [];
    const rawLines = [];
    const stderrChunks = [];

    const onAbort = () => {
      try {
        child.kill();
      } catch {
        // Ignore kill errors.
      }
    };
    if (signal?.aborted) {
      onAbort();
      reject(Error("Cancelled"));
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });

    const rl = createInterface({ input: child.stdout });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const parsed = extractTextFromJsonLine(trimmed);
      if (parsed.sessionId) capturedSessionId = parsed.sessionId;
      if (parsed.text) textParts.push(parsed.text);
      if (!parsed.isJson) rawLines.push(trimmed);
    });

    child.stderr.on("data", (chunk) => {
      stderrChunks.push(chunk.toString("utf8"));
    });

    child.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(Error(`Could not start OpenCode CLI: ${err.message}`));
    });

    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) {
        reject(Error("Cancelled"));
        return;
      }
      const text = textParts.join("").trim() || rawLines.join("\n").trim();
      if (code !== 0 && !text) {
        const errText = stderrChunks.join("").trim();
        reject(
          Error(
            errText
              ? `OpenCode CLI failed: ${errText.split("\n")[0]}`
              : `OpenCode CLI exited with code ${code}.`,
          ),
        );
        return;
      }
      resolve({ text, sessionId: capturedSessionId });
    });
  });
}

module.exports = {
  OpenCode,
  findCommand,
  parseReply,
  extractTextFromJsonLine,
  buildPrompt,
};
