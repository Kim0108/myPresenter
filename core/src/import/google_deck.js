// What the public page says about its slides: the clicks, the length of each, and the videos and sounds.
(() => {
  const [size, slides] = window.viewerData?.docData ?? [];
  if (!size || !Array.isArray(slides)) return null;
  const scale = Math.min(1920 / size[0], 1080 / size[1]);
  const left = (1920 - size[0] * scale) / 2, top = (1080 - size[1] * scale) / 2;
  const place = ([x0, y0, x1, y1]) => [left + x0 * scale, top + y0 * scale, (x1 - x0) * scale, (y1 - y0) * scale];
  // The viewer passes over a slide that the author marked to skip.
  return slides.filter(slide => slide[12] !== 0).map(slide => {
    const presses = [0], starts = new Map();
    for (const [effects] of slide[7]?.[0] ?? []) {
      if (effects[0]?.[4] === 1) presses.push(0);
      const at = presses.length - 1, before = presses[at];
      for (const [timeline, object, length, offset] of effects) {
        presses[at] = Math.max(presses[at], before + (offset || 0) + (length || 0));
        // Effect 6 starts a video or a sound. It takes no time of the page.
        if (timeline[0]?.[0] === 6) starts.set(object, at);
      }
    }
    const videos = (slide[4] ?? []).map(v => ({
      id: String(v[0]), youtube: v[1] === 1, sound: false, place: place(v[2]),
      start: v[5] || 0, end: v[6] || 0, mute: v[7] === 1, at: starts.get(v[10]) ?? (v[4] === 1 ? 0 : null)
    }));
    // An empty list means "without end": the sound plays on over the next slides, or repeats.
    const sounds = (slide[3] ?? []).map(a => ({
      id: String(a[1]), youtube: false, sound: true, place: place(a[3]),
      start: 0, end: 0, mute: false, at: starts.get(a[0]) ?? (a[5] ? 0 : null),
      volume: a[4] ?? 100, stays: a[7]?.length === 0, looping: a[8]?.length === 0
    }));
    return { id: slide[0], presses, media: videos.concat(sounds) };
  });
})()
