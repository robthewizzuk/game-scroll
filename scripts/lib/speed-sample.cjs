// Nearest rank. With 40 updates, 38 within budget is exactly 95%.
function percentile(values, q) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * q) - 1];
}

// Software rendering can take over a second per frame. Aim for three
// observations in the top 5%, regardless of whether the first ones were slow.
const minimum = 30;
function sampleWindow(is3d) {
  return is3d ? { target: 60, seconds: 90 } : { target: minimum, seconds: 40 };
}

module.exports = { percentile, minimum, sampleWindow };
