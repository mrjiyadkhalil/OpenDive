// Custom voice routines (One-Command Routines) and action history for OpenDive.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { withoutCommandPrefix } = require("./commands");
const { withoutTrailingPunctuation } = require("./languages");

const MAX_ROUTINES = 40;
const MAX_ROUTINE_STEPS = 12;
const MAX_HISTORY = 30;

function slugify(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\u0980-\u09ff-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function cleanPhrase(input) {
  return withoutTrailingPunctuation(
    withoutCommandPrefix(String(input || "").trim()),
  )
    .trim()
    .replace(/\s+/g, " ");
}

class ActionHistory {
  constructor(limit = MAX_HISTORY) {
    this.limit = limit;
    this.items = [];
  }

  record({ command, source = "bar", summary = "" }) {
    const clean = String(command || "").trim();
    if (!clean || clean.length > 300) return;
    // Never store routine/history meta-commands or sensitive raw typing in history.
    if (
      /^(?:list|show|clear|delete|save|create|run)\s+(?:routines?|history)\b/i.test(
        clean,
      )
    )
      return;
    const safeCommand = /^type\s+/i.test(clean) ? "type [redacted]" : clean;
    this.items.unshift({
      id: randomUUID(),
      command: safeCommand,
      source,
      summary: String(summary || "").slice(0, 120),
      at: new Date().toISOString(),
    });
    if (this.items.length > this.limit) this.items.length = this.limit;
  }

  list(limit = 15) {
    return this.items.slice(0, limit).map((item) => ({ ...item }));
  }

  recentSteps(count = 5) {
    const n = Math.max(1, Math.min(MAX_ROUTINE_STEPS, Number(count) || 5));
    return this.items
      .filter((item) => item.command !== "type [redacted]")
      .slice(0, n)
      .reverse()
      .map((item) => item.command);
  }

  clear() {
    this.items = [];
  }
}

class RoutineStore {
  constructor(directory) {
    this.directory = directory;
    this.file = directory ? path.join(directory, "routines.json") : null;
  }

  load() {
    if (!this.file || !fs.existsSync(this.file)) return {};
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8"));
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch {
      return {};
    }
  }

  persist(data) {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + "." + randomUUID();
    try {
      fs.writeFileSync(temp, JSON.stringify(data, null, 2), {
        mode: 0o600,
        flag: "wx",
      });
      fs.renameSync(temp, this.file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  list() {
    const all = this.load();
    return Object.entries(all)
      .map(([id, entry]) => ({
        id,
        name: entry.name || id,
        steps: Array.isArray(entry.steps) ? entry.steps : [],
        createdAt: entry.createdAt || "",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(nameOrId) {
    const id = slugify(nameOrId);
    if (!id) return null;
    const all = this.load();
    if (!Object.hasOwn(all, id)) return null;
    return { id, ...all[id] };
  }

  save(name, steps) {
    const title = String(name || "").trim();
    const id = slugify(title);
    if (!id || id.length > 48)
      throw Error("Give the routine a short name (e.g. Work mode).");
    const cleanSteps = (Array.isArray(steps) ? steps : [])
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    if (!cleanSteps.length || cleanSteps.length > MAX_ROUTINE_STEPS)
      throw Error(`A routine needs 1–${MAX_ROUTINE_STEPS} steps.`);
    if (cleanSteps.some((s) => s.length > 300))
      throw Error("Each routine step must be under 300 characters.");
    const all = this.load();
    if (!Object.hasOwn(all, id) && Object.keys(all).length >= MAX_ROUTINES)
      throw Error(`You can save up to ${MAX_ROUTINES} routines.`);
    all[id] = {
      name: title,
      steps: cleanSteps,
      createdAt: all[id]?.createdAt || new Date().toISOString(),
    };
    this.persist(all);
    return { id, ...all[id] };
  }

  remove(nameOrId) {
    const id = slugify(nameOrId);
    if (!id) throw Error("Specify a routine name.");
    const all = this.load();
    if (!Object.hasOwn(all, id)) throw Error("Routine not found.");
    const removed = all[id].name || id;
    delete all[id];
    this.persist(all);
    return removed;
  }
}

function parseRoutineCommand(input, store) {
  const text = cleanPhrase(input);
  if (!text) return null;

  if (/^(?:list|show)\s+routines?$|^রুটিন\s+দেখাও$/iu.test(text))
    return { op: "list" };

  if (
    /^(?:(?:show|list|view)\s+)?(?:action\s+history|last\s+actions|recent\s+actions)$|^হিস্ট্রি\s+দেখাও$/iu.test(
      text,
    )
  )
    return { op: "history" };

  if (/^clear\s+(?:action\s+)?history$/i.test(text))
    return { op: "clear_history" };

  const del = /^(?:delete|remove)\s+routine\s+(.+)$/i.exec(text);
  if (del) return { op: "delete", name: del[1].trim() };

  const saveFromHist1 =
    /^save\s+(?:last\s+(\d+)\s+actions?|history)\s+as\s+routine\s+(.+)$/i.exec(
      text,
    );
  if (saveFromHist1)
    return {
      op: "save_from_history",
      count: saveFromHist1[1] ? Number(saveFromHist1[1]) : 5,
      name: saveFromHist1[2].trim(),
    };

  const saveFromHist2 =
    /^(?:save|create)\s+routine\s+(.+?)\s+from\s+(?:last\s+(\d+)\s+actions?|history)$/i.exec(
      text,
    );
  if (saveFromHist2)
    return {
      op: "save_from_history",
      name: saveFromHist2[1].trim(),
      count: saveFromHist2[2] ? Number(saveFromHist2[2]) : 5,
    };

  const saveExplicit =
    /^(?:save|create)\s+routine\s+([^:=]+?)\s*[:=]\s*(.+)$/i.exec(text);
  if (saveExplicit) {
    const steps = saveExplicit[2]
      .split(/\s*(?:,|;|\bthen\b)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
    return { op: "save", name: saveExplicit[1].trim(), steps };
  }

  const runExplicit =
    /^(?:run|start|activate)\s+routine\s+(.+)$|^রুটিন\s+(.+?)\s+(?:চালাও|চালু করো)$/iu.exec(
      text,
    );
  if (runExplicit)
    return { op: "run", name: (runExplicit[1] || runExplicit[2]).trim() };

  // Direct one-command trigger: e.g. saying "Work mode" runs the saved "Work mode" routine.
  if (store) {
    const direct = store.get(text);
    if (direct) return { op: "run", name: direct.name, direct: true };
  }

  return null;
}

module.exports = {
  ActionHistory,
  RoutineStore,
  parseRoutineCommand,
  slugify,
};
