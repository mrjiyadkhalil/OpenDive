// Both Electron's video frame and the Linux compositor supply native pixels.
// Keep the two edges inside the requested rectangle and return what we drew.
function detailRect(width, height, { x, y, w, h }) {
  const left = Math.ceil((width * x) / 1000);
  const top = Math.ceil((height * y) / 1000);
  const wide = Math.floor((width * (x + w)) / 1000) - left;
  const tall = Math.floor((height * (y + h)) / 1000) - top;
  if (!(
    wide > 0 &&
    tall > 0 &&
    left >= 0 &&
    top >= 0 &&
    left + wide <= width &&
    top + tall <= height
  ))
    throw Error("Invalid region");
  return {
    rect: { x: left, y: top, width: wide, height: tall },
    region: {
      x: (left * 1000) / width,
      y: (top * 1000) / height,
      w: (wide * 1000) / width,
      h: (tall * 1000) / height,
    },
  };
}

function drawGrid(ctx, w, h) {
  ctx.save();
  ctx.strokeStyle = "rgba(0, 180, 255, 0.22)";
  ctx.lineWidth = 1;
  ctx.font = "bold 12px monospace";
  for (let i = 100; i < 1000; i += 100) {
    const gx = Math.round((w * i) / 1000) + 0.5;
    const gy = Math.round((h * i) / 1000) + 0.5;
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(gx + 2, 2, 28, 14);
    ctx.fillRect(2, gy + 2, 28, 14);
    ctx.fillStyle = "rgba(0, 230, 255, 0.92)";
    ctx.fillText(String(i), gx + 4, 13);
    ctx.fillText(String(i), 4, gy + 13);
  }
  ctx.restore();
}

function drawScreen(canvas, source, rect, detail = false) {
  const { x, y, width, height } = rect;
  const scale = Math.min(1, 1920 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(source, x, y, width, height, 0, 0, w, h);
  drawGrid(ctx, w, h);
  return canvas.toDataURL("image/jpeg", detail ? 0.95 : 0.88);
}

// Freeze just this frame while encoding both images. Only the close-up goes
// to the model. The overview stays local for focus and later click checks.
function detailSample(canvas, video, box) {
  const sample = new VideoFrame(video, { timestamp: 0 });
  try {
    const { displayWidth: width, displayHeight: height } = sample;
    const { rect, region } = detailRect(width, height, box);
    return {
      frame: drawScreen(canvas, sample, { x: 0, y: 0, width, height }),
      image: drawScreen(document.createElement("canvas"), sample, rect, true),
      region,
    };
  } finally {
    sample.close();
  }
}
if (typeof module !== "undefined")
  module.exports = { detailRect, drawScreen, detailSample };
