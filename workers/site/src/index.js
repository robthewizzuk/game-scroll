// game-scroll.com website: serves the static files built into dist-site/ (see wrangler.toml), and
// redirects www.game-scroll.com to the bare domain. Shared links' pages (play.game-scroll.com/<id>) take each
// game's link-preview picture from /og/<id>.jpg here.
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    const res = await env.ASSETS.fetch(req);
    // A game's link-preview picture (/og/<id>.jpg, made by scripts/og-images.cjs when the site is built) that
    // isn't there, as for a game added since the last build: the website's own picture, so a shared link still shows one.
    if (res.status === 404 && /^\/og\/[a-z0-9-]+\.jpg$/.test(url.pathname)) {
      const pic = await env.ASSETS.fetch(new Request(new URL('/img/og.png', url), { method: req.method }));
      if (pic.ok) return new Response(pic.body, { headers: { 'Content-Type': pic.headers.get('Content-Type') || 'image/png', 'Cache-Control': 'public, max-age=300' } });
    }
    return res;
  },
};
