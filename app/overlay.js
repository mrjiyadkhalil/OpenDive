// Corner shapes follow the system, as in OpenDive's other windows.
if (!/Mac/.test(navigator.platform))
  document.documentElement.classList.add("win");
if (navigator.platform.startsWith("Win"))
  document.documentElement.classList.add("windows");
// The full-screen window can be a fraction of a DIP wider than the monitor.
// Position its marks from the native pixel offset when supplied.
function overlayPoint({ x, y }, pixel) {
  if (pixel)
    return { x: pixel.x / devicePixelRatio, y: pixel.y / devicePixelRatio };
  return { x: (x * innerWidth) / 1000, y: (y * innerHeight) / 1000 };
}
const place = (el, left, top, width, height) =>
  Object.assign(el.style, {
    left: left + "px",
    top: top + "px",
    width: width + "px",
    height: height + "px",
  });
function add(action) {
  const el = document.createElement("div");
  el.className = "mark " + action;
  document.body.append(el);
  return el;
}
// A box stands a little outside its target, but never off the screen.
function drawBox(el, x, y, w, h) {
  const edge = 4;
  const left = Math.max(edge, x - 10);
  const top = Math.max(edge, y - 10);
  const right = Math.min(innerWidth - edge, x + w + 10);
  const bottom = Math.min(innerHeight - edge, y + h + 10);
  place(el, left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}
function drawLine(el, x, y, w, h) {
  place(el, x, y, w, h);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.innerHTML = '<line x2="100%" y2="100%"/>';
  el.append(svg);
}
// OpenDive's Cyber Dive Wing pointer. The tip is the exact place. It glides
// smoothly across the screen from its last position and pulses on tap.
let peak;
function movePointer(step, pixel) {
  const { x, y } = overlayPoint(step, pixel);
  const at = `translate(${x}px, ${y}px)`;
  if (!peak?.isConnected) {
    peak = document.createElement("div");
    peak.innerHTML =
      '<span class="pointer-ripple"></span>' +
      '<svg viewBox="10 12 108 104">' +
      '<defs><linearGradient id="dive-wing" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="var(--color-primary)"/>' +
      '<stop offset="0.55" stop-color="var(--color-ice)"/>' +
      '<stop offset="1" stop-color="var(--color-sky)"/>' +
      "</linearGradient></defs>" +
      '<path class="wing-outer" d="M64 16 106 88q3 5-3 3L64 70 25 91q-6 2-3-3z"/>' +
      '<path class="wing-inner" d="M64 34 86 76 64 64 42 76z"/>' +
      '<circle class="wing-dot" cx="64" cy="96" r="6"/>' +
      "</svg>";
    peak.className = "pointer";
    document.body.append(peak);
    // The first time, it glides in from a little below.
    peak.style.transform = at + " translate(40px, 60px)";
    void peak.offsetWidth;
  }
  const speed = step.cursorSpeed || (step.slow ? "slow" : "normal");
  peak.className = "pointer speed-" + speed + " moving";
  peak.style.transform = at;
  if (typeof clearTimeout === "function") clearTimeout(peak._moveTimer);
  if (typeof setTimeout === "function") {
    peak._moveTimer = setTimeout(
      () => peak?.classList.remove("moving"),
      speed === "slow" ? 680 : speed === "fast" ? 160 : 360,
    );
  }
}
function tapPointer() {
  if (!peak) return;
  peak.classList.remove("tap");
  void peak.offsetWidth;
  peak.classList.add("tap");
}
sky.on("clear", () => document.body.replaceChildren());
sky.on("mark", (s, pixel) => {
  if (s.action === "pointer") return movePointer(s, pixel);
  if (s.action === "tap") return tapPointer();
  if (s.action === "numbers") {
    document.body.replaceChildren();
    for (const [i, { x, y }] of s.points.entries()) {
      const badge = add("number");
      badge.style.left = x + "px";
      badge.style.top = y + "px";
      badge.textContent = String(i + 1);
    }
    return;
  }
  const el = add(s.action);
  const { x, y } = overlayPoint(s, pixel);
  if (s.action === "label") {
    place(el, x, y, 0, 0);
    return placeLabel(el, s, x, y);
  }
  const w = ((s.w || 0) * innerWidth) / 1000;
  const h = ((s.h || 0) * innerHeight) / 1000;
  if (s.action === "line") drawLine(el, x, y, w, h);
  else drawBox(el, x, y, w, h);
  if (s.text) placeCaption(el, s.text);
});
