// Laidu failu tarpininkas: GitHub Releases failu narsykle tiesiai neparsisiuncia (po 302 nera CORS),
// tad puslapis juos ima per /gh/<savininkas>/<saugykla>/<zyme>/<failas>.bin.
// Leidziamos tik saugyklos is site/profiles/*.json ir tik .bin failai.

const NAME = /^[A-Za-z0-9._-]+$/;
let repos = null;

async function allowedRepos(env, origin) {
  if (repos) return repos;
  const get = (p) => env.ASSETS.fetch(new Request(origin + p)).then((r) => r.json());
  const ids = await get("/profiles/index.json");
  const list = await Promise.all(ids.map((id) => get("/profiles/" + id + ".json")));
  repos = new Set(list.map((p) => p.releases.repo.toLowerCase()));
  return repos;
}

function fail(status, text) {
  return new Response(text + "\n", {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*" },
  });
}

async function release(request, env, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return fail(405, "GET only");
  const url = new URL(request.url);
  const parts = url.pathname.slice("/gh/".length).split("/");
  if (parts.length !== 4 || !parts.every((p) => NAME.test(p)) || !parts[3].endsWith(".bin")) {
    return fail(400, "Expected /gh/<owner>/<repo>/<tag>/<file>.bin");
  }
  const [owner, repo, tag, file] = parts;
  if (!(await allowedRepos(env, url.origin)).has((owner + "/" + repo).toLowerCase())) {
    return fail(403, "Not a TinyOwl device repository");
  }

  const cache = caches.default;
  const key = new Request(url.origin + url.pathname);
  const hit = await cache.match(key);
  if (hit) return hit;

  const src = await fetch(`https://github.com/${owner}/${repo}/releases/download/${tag}/${file}`, { redirect: "follow" });
  if (!src.ok) return fail(src.status === 404 ? 404 : 502, `GitHub: ${src.status} for ${tag}/${file}`);

  const headers = {
    "content-type": "application/octet-stream",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=86400",
  };
  const len = src.headers.get("content-length");
  if (len) headers["content-length"] = len;
  const res = new Response(src.body, { headers });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/gh/")) return release(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
