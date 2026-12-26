// Wake-word ("Hey OpenDive") detection and gating for voice activation.

const wakePattern =
  /^(?:(?:hey|ok|okay|hi)[,.\s]+)?(?:open\s*dive|open\s*sky|হেই\s+ওপেন\s*ডাইভ|ওপেন\s*ডাইভ)(?:[,.:!?।]+(?:\s+|$)|\s+|$)/iu;

const bareWakePattern =
  /^(?:(?:hey|ok|okay|hi)[,.\s]+)?(?:open\s*dive|open\s*sky|হেই\s+ওপেন\s*ডাইভ|ওপেন\s*ডাইভ)[,.:!?।]*$/iu;

function hasWakeWord(input) {
  if (typeof input !== "string") return false;
  return wakePattern.test(input.trim());
}

function stripWakeWord(input) {
  if (typeof input !== "string") return { matched: false, command: "" };
  const trimmed = input.trim();
  if (!trimmed) return { matched: false, command: "" };
  if (bareWakePattern.test(trimmed)) return { matched: true, command: "" };
  const match = wakePattern.exec(trimmed);
  if (!match) return { matched: false, command: trimmed };
  return { matched: true, command: trimmed.slice(match[0].length).trim() };
}

class WakeWordGate {
  constructor({ windowMs = 10000, now = () => performance.now() } = {}) {
    this.windowMs = windowMs;
    this.now = now;
    this.awakeUntil = -Infinity;
  }

  reset() {
    this.awakeUntil = -Infinity;
  }

  isAwake() {
    return this.now() < this.awakeUntil;
  }

  // Evaluate a transcribed voice utterance.
  // Returns:
  // - { action: "pass", text } -> process this command
  // - { action: "wake" }       -> wake-word heard alone; keep listening for command
  // - { action: "ignore" }     -> ambient speech without wake-word; ignore silently
  evaluate(text, { enabled = false, isStop = () => false } = {}) {
    const trimmed = typeof text === "string" ? text.trim() : "";
    if (!trimmed) return { action: "ignore" };
    if (isStop(trimmed)) {
      this.reset();
      return { action: "pass", text: trimmed };
    }

    const { matched, command } = stripWakeWord(trimmed);
    if (!enabled) {
      return { action: "pass", text: matched && command ? command : trimmed };
    }

    if (matched) {
      this.awakeUntil = this.now() + this.windowMs;
      if (!command) return { action: "wake" };
      return { action: "pass", text: command };
    }

    if (this.isAwake()) {
      this.awakeUntil = this.now() + this.windowMs;
      return { action: "pass", text: trimmed };
    }

    return { action: "ignore" };
  }
}

module.exports = { hasWakeWord, stripWakeWord, WakeWordGate };
