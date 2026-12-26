(() => {
  if (location.origin !== 'https://docs.google.com' || !location.pathname.endsWith('/embed')) return null;
  // The viewer passes over a slide that the author marked to skip.
  const data = window.viewerData, slides = data?.docData?.[1]?.filter?.(s => s[12] !== 0);
  const content = document.querySelector('.sketchyViewerContent');
  if (!Array.isArray(slides) || !slides.length || !content?.querySelector('svg')) return null;
  // The address names the slide in view. Without a name it is the first one.
  const at = (location.hash + location.search).match(/slide=id\.([\w-]+)/)?.[1];
  const page = at ? slides.findIndex(s => s[0] === at) + 1 : 1;
  if (page < 1) return null;
  let watch = window.__mpWatch;
  if (!watch) {
    watch = window.__mpWatch = { drawn: performance.now(), images: new Map(), players: [] };
    new MutationObserver(() => watch.drawn = performance.now())
      .observe(content, { subtree: true, childList: true, attributes: true });
    // Players, notices and the pointer are not slide content.
    const style = document.createElement('style');
    style.textContent = 'iframe,.docs-butterbar-container,.docs-material,[role=tooltip],[class*=tooltip]'
      + '{visibility:hidden!important}*{cursor:none!important}';
    document.head.append(style);
  }
  const load = src => {
    if (!watch.images.has(src)) {
      const image = new Image();
      image.src = src;
      image.decode().catch(() => {}).finally(() => image.here = true);
      watch.images.set(src, image);
    }
    return watch.images.get(src);
  };
  // A player does not run here. The picture of the video stands in its place.
  const videos = slides[page - 1][4] ?? [];
  const poster = video => video.find(x => /^https:\/\/.+\.(jpg|png|webp)$/.test(x));
  const posters = videos.map(poster).filter(Boolean).map(load);
  watch.players = watch.players.filter(([frame, image]) => frame.isConnected || image.remove());
  for (const frame of document.querySelectorAll('iframe')) {
    const video = videos.find(v => v[0] && frame.src.includes(v[0]));
    if (!video || watch.players.some(p => p[0] === frame)) continue;
    const image = document.createElement('img'), { offsetLeft, offsetTop, offsetWidth, offsetHeight } = frame;
    image.style.cssText = `position:absolute;left:${offsetLeft}px;top:${offsetTop}px;width:${offsetWidth}px;`
      + `height:${offsetHeight}px;object-fit:cover;background:#000`;
    if (poster(video)) image.src = poster(video);
    frame.after(image);
    watch.players.push([frame, image]);
  }
  const visible = node => { const r = node.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  // An <image> in SVG does not say when it arrived. An ordinary image with the same address does.
  const images = [...content.querySelectorAll('image,img')].filter(visible)
    .map(node => load(node.href?.baseVal ?? node.src)).concat(posters);
  // The pictures of the next page have to be here before the click that shows it.
  const listed = [page - 1, page].flatMap(n => Object.values(slides[n]?.[13] ?? {})).filter(a => typeof a === 'string');
  const here = window.__mpClock.prepare(listed) && images.concat(listed.map(load)).every(i => i.here);
  const quiet = performance.now() - watch.drawn;
  return {
    page, pages: slides.length, moving: quiet < 120, quiet, media: false, playing: false,
    // A picture that did not arrive needs a look.
    review: images.some(i => i.here && !i.naturalWidth),
    ready: here && document.fonts.status === 'loaded',
    title: String(data.title ?? '').slice(0, 160)
  };
})()
