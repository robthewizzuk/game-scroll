// A composition guide in screen units. Recalculate when the display or controls move,
// then test projected subjects from any camera. No changes to simulation or rendering.
const finite = n => Number.isFinite(n) ? n : 0;
const box = p => p.r != null
  ? { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 }
  : { x: p.x, y: p.y, w: p.w || 0, h: p.h || 0 };

export class FrameGuide {
  constructor(w, h, options) { this.layout(w, h, options); }
  /** Find the largest clear rectangle below the score and away from each control. */
  layout(w, h, { margin = 8, score = null, thumbs = [] } = {}) {
    this.w = w = Math.max(0, finite(w));
    this.h = h = Math.max(0, finite(h));
    const m = Math.max(0, finite(margin));
    const left = Math.min(w / 2, m), right = w - left;
    const bottom = Math.max(h / 2, h - m);
    const top = Math.min(bottom, Math.max(0, finite(score?.bottom ?? (score ? score.y + score.h : 0))) + m);
    this.score = score ? box(score) : null;
    this.thumbs = thumbs.map(box).filter(b => b.w > 0 && b.h > 0);
    const avoid = this.thumbs.map(b => ({
      x0: Math.max(left, b.x - m), x1: Math.min(right, b.x + b.w + m),
      y0: Math.max(top, b.y - m), y1: Math.min(bottom, b.y + b.h + m),
    })).filter(b => b.x0 < b.x1 && b.y0 < b.y1).sort((a, b) => a.y0 - b.y0);
    // Any maximal rectangle is bounded by a screen edge or the side of a control.
    // For each horizontal span, walk the excluded intervals from top to bottom.
    const xs = [left, right];
    for (const b of avoid) xs.push(b.x0, b.x1);
    let best = 0;
    this.safe = { x: left, y: top, w: 0, h: 0 };
    const consider = (x, y, dx, dy) => {
      const area = dx * dy;
      if (area > best) { this.safe = { x, y, w: dx, h: dy }; best = area; }
    };
    for (const x of xs) for (const end of xs) if (end > x) {
      let y = top;
      for (const b of avoid) if (x < b.x1 && end > b.x0) {
        consider(x, y, end - x, b.y0 - y);
        y = Math.max(y, b.y1);
      }
      consider(x, y, end - x, bottom - y);
    }
    return this;
  }
  /** A screen point, circle or rectangle is entirely within the guide. */
  contains(subject) {
    const p = box(subject), b = this.safe;
    return b.w > 0 && b.h > 0 && p.x >= b.x && p.y >= b.y && p.x + p.w <= b.x + b.w && p.y + p.h <= b.y + b.h;
  }
  /** A suggested Camera2D centre and zoom for world points, circles or boxes. */
  frame(subjects, { minZoom = .01, maxZoom = 1 } = {}) {
    const b = this.safe;
    if (!subjects.length || !b.w || !b.h) return null;
    let l = Infinity, r = -Infinity, t = Infinity, d = -Infinity;
    for (const subject of subjects) {
      const p = box(subject);
      l = Math.min(l, p.x); r = Math.max(r, p.x + p.w);
      t = Math.min(t, p.y); d = Math.max(d, p.y + p.h);
    }
    const fit = Math.min(b.w / Math.max(0, r - l), b.h / Math.max(0, d - t));
    const zoom = Math.max(.001, finite(minZoom), Math.min(fit, finite(maxZoom)));
    return { x: (l + r + (this.w - b.w - 2 * b.x) / zoom) / 2,
      y: (t + d + (this.h - b.h - 2 * b.y) / zoom) / 2, zoom, fits: fit >= zoom };
  }
  /** Optional maker overlay. Subjects are projected into game-space screen units first. */
  draw(c, subjects = []) {
    c.save(); c.lineWidth = 1.5;
    const rect = (p, colour) => { c.strokeStyle = colour; c.strokeRect(p.x, p.y, p.w, p.h); };
    if (this.score) rect(this.score, '#ffcd51');
    for (const b of this.thumbs) rect(b, '#ff768c');
    rect(this.safe, '#39e7df');
    for (const subject of subjects) {
      const b = box(subject);
      if (!b.w && !b.h) { b.w = b.h = 6; b.x -= 3; b.y -= 3; }
      rect(b, this.contains(subject) ? '#99ed74' : '#ff5773');
    }
    c.restore();
  }
}
