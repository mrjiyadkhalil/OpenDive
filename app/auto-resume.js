// Auto-resume controller for OpenDive.
// After a user takeover pause ("Paused · You took control"), monitors mouse
// and keyboard activity and automatically resumes once the user is idle for
// 3–4 seconds, unless cancelled by Esc/Stop, typing, or an approval prompt.

class AutoResume {
  constructor({
    idleMs = 3500,
    pollMs = 200,
    moveThreshold = 4,
    now = () => performance.now(),
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval,
  } = {}) {
    this.idleMs = idleMs;
    this.pollMs = pollMs;
    this.moveThreshold = moveThreshold;
    this.now = now;
    this.setIntervalFn = setIntervalFn;
    this.clearIntervalFn = clearIntervalFn;
    this.timer = null;
    this.token = 0;
  }

  get active() {
    return this.timer !== null;
  }

  cancel() {
    this.token++;
    if (this.timer !== null) {
      this.clearIntervalFn(this.timer);
      this.timer = null;
    }
  }

  schedule({
    readCursor,
    readActivity,
    canResume,
    onResume,
    onTick,
    idleMs = this.idleMs,
  }) {
    this.cancel();
    const myToken = this.token;
    let lastActive = this.now();
    let lastPoint = null;
    let lastCounts = null;
    let busyTick = false;

    const snapshot = async () => {
      const point = readCursor ? await Promise.resolve(readCursor()) : null;
      const activity = readActivity
        ? await Promise.resolve(readActivity())
        : null;
      return { point, activity };
    };

    const moved = (a, b) =>
      !!a &&
      !!b &&
      Math.hypot(a.x - b.x, a.y - b.y) > this.moveThreshold;

    const countsChanged = (a, b) =>
      !!a &&
      !!b &&
      ((a.clicks != null && b.clicks != null && a.clicks !== b.clicks) ||
        (a.strokes != null && b.strokes != null && a.strokes !== b.strokes));

    // Seed baseline asynchronously before polling.
    snapshot()
      .then(({ point, activity }) => {
        if (myToken !== this.token) return;
        lastPoint = point;
        lastCounts = activity;
      })
      .catch(() => {});

    this.timer = this.setIntervalFn(async () => {
      if (busyTick || myToken !== this.token) return;
      busyTick = true;
      try {
        if (!canResume || !canResume()) {
          this.cancel();
          return;
        }
        const { point, activity } = await snapshot();
        if (myToken !== this.token) return;
        if (!canResume()) {
          this.cancel();
          return;
        }

        const activeNow =
          Boolean(activity?.typing) ||
          Boolean(activity?.pressing) ||
          moved(lastPoint, point) ||
          countsChanged(lastCounts, activity);

        if (point) lastPoint = point;
        if (activity) lastCounts = activity;

        const t = this.now();
        if (activeNow) {
          lastActive = t;
          onTick?.(idleMs);
          return;
        }

        const remaining = Math.max(0, idleMs - (t - lastActive));
        onTick?.(remaining);

        if (remaining <= 0) {
          this.cancel();
          onResume?.();
        }
      } catch {
        this.cancel();
      } finally {
        busyTick = false;
      }
    }, this.pollMs);

    this.timer?.unref?.();
  }
}

module.exports = { AutoResume };
