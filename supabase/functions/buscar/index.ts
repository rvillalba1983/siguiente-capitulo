// Función "buscar": revisa AnimeFLV y Cuevana y actualiza el último capítulo
// disponible de cada serie del usuario que la llama. Nunca toca lo visto.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

// Cuevana bloquea las peticiones que llegan desde centros de datos (Supabase).
// Cuando eso pasa leemos la página con el lector público de Jina, que sí entra.
// Con una clave gratuita de Jina (https://jina.ai/reader) sube de 20 a 500 peticiones/minuto.
const JINA_KEY = Deno.env.get("JINA_KEY") || "";
const JINA_GAP = JINA_KEY ? 150 : 3300; // milisegundos entre peticiones al lector
let jinaCola: Promise<unknown> = Promise.resolve();
let plazo = 0; // instante límite para empezar lecturas lentas

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Serie = {
  id: string; user_id: string; title: string; site: string | null; cuevana: boolean; season: number | null;
  watch_tpl: string; alts: string[] | null; check_url: string; latest: number; up_to: number;
  summary: string | null; cover: string | null;
};

// Tipo de web a partir del campo `site` o, si es antiguo, de la dirección.
const tipoDe = (s: Pick<Serie, "site" | "check_url" | "cuevana">) => {
  const t = `${s.site || ""} ${s.check_url || ""}`.toLowerCase();
  if (s.cuevana || t.includes("cuevana")) return "cuevana";
  if (t.includes("poseidon")) return "poseidon";
  if (t.includes("serieskao")) return "serieskao";
  if (t.includes("jkanime")) return "jkanime";
  if (t.includes("animegratis")) return "animegratis";
  if (t.includes("animeflv") || t.includes("animeav1")) return "anime";
  return "anime";
};

// ¿Abre la página del capítulo n con esta plantilla? Cuenta como fallo si
// responde con error o redirige a una página que ya no es la del capítulo.
async function enlaceVivo(tpl: string, n: number) {
  const url = tpl.replace("{n}", String(n));
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow", signal: AbortSignal.timeout(12000) });
    await r.body?.cancel();
    if (!r.ok) return null;
    const fin = r.url || url;
    if (!new RegExp(`(^|[^0-9])${n}([^0-9]|$)`).test(new URL(fin).pathname)) return null;
    // Si el dominio cambió por redirección, devolvemos la plantilla con el dominio nuevo.
    const was = new URL(url).host, now = new URL(fin).host;
    return was === now ? tpl : tpl.replace(was, now);
  } catch (_) { return null; }
}

function decode(s: string) {
  return s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}
const strip = (h: string) => decode(h.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

async function leer(url: string) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9" }, redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { html: await r.text(), finalUrl: r.url || url };
}

function analizar(s: Pick<Serie, "check_url" | "cuevana" | "season" | "site">, html: string) {
  let max = 0, m: RegExpExecArray | null;
  const tipo = tipoDe(s as Serie), se = s.season || 1;
  if (tipo === "cuevana") {
    const slug = (s.check_url.match(/\/serie\/([^/]+)/) || [])[1] || "";
    const re = new RegExp(`/?serie/${slug}/episodio-${se}x(\\d+)`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
    // El lector de Jina devuelve markdown: los enlaces pueden venir sin la barra inicial.
    if (!max) {
      const re2 = new RegExp(`episodio-${se}x(\\d+)`, "g");
      while ((m = re2.exec(html))) max = Math.max(max, +m[1]);
    }
  } else if (tipo === "poseidon") {
    // La ficha de PoseidonHD trae los capítulos en el HTML (seasons/1/episodes/3)
    // y en los enlaces visibles (temporada/1/episodio/3).
    const re = new RegExp(`(?:seasons/${se}/episodes|temporada/${se}/episodio)/(\\d+)`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
  } else if (tipo === "serieskao") {
    // SeriesKao usa una sola página con anclas: /serie/slug#s1-e3
    const re = new RegExp(`#s${se}-e(\\d+)`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
  } else if (tipo === "jkanime") {
    // JKAnime carga los capítulos por AJAX; el HTML estático puede no tener
    // enlaces. Señales disponibles:
    //  - "Último episodio: /slug/N/" en series en emisión (ej. One Piece 1180)
    //  - "Episodios: N" en la ficha de series finalizadas (ej. Sand Land 13)
    const slug = (s.check_url.match(/\/([a-z0-9-]+)\/?$/) || [])[1] || "";
    const re = new RegExp(`/${slug}/(\\d+)`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
    if (!max) {
      const cnt =
        html.match(/<span>Episodios:<\/span>\s*(\d+)/i) ||
        html.match(/(\d+)\s*episodios?/i);
      if (cnt) max = +cnt[1];
    }
  } else if (tipo === "animegratis") {
    // AnimeGratis: /anime/slug/episodio-1180
    const slug = (s.check_url.match(/\/anime\/([^/]+)/) || [])[1] || "";
    const re = new RegExp(`/${slug}/episodio-(\\d+)`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
  } else {
    const slug = (s.check_url.match(/\/anime\/([^/]+)/) || [])[1] || "";
    const re = new RegExp(`/${slug}-episodio-(\\d+)-sub-espanol`, "g");
    while ((m = re.exec(html))) max = Math.max(max, +m[1]);
  }
  const og = (html.match(/property=["']og:image["'][^>]*content=["']([^"']+)/) || [])[1]
    || (html.match(/https:\/\/image\.tmdb\.org\/t\/p\/w\d+\/[A-Za-z0-9]+\.(?:jpg|jpeg|png|webp)/) || [])[0]
    || null;
  let syn: string | null = null;
  const ec = html.match(/class=["'][^"']*entry-content[^"']*["'][^>]*>([\s\S]*?)<\/div>/);
  if (ec) syn = strip(ec[1]);
  if (!syn || syn.length < 60) {
    const md = (html.match(/name=["']description["'][^>]*content=["']([^"']+)/) || [])[1];
    if (md && md.length > 80 && !/Ver todos los episodios|Gratis en HD/i.test(md)) syn = decode(md);
  }
  if (syn && syn.length > 320) syn = syn.slice(0, 317).replace(/\s+\S*$/, "") + "…";
  return { max, cover: og, summary: syn && syn.length >= 60 ? syn : null };
}

async function leerJina(url: string, formato?: "html") {
  const r = await fetch("https://r.jina.ai/" + url, {
    headers: {
      "Accept": "text/plain",
      "X-Cache-Tolerance": "3600",
      "X-Timeout": "25",
      ...(formato ? { "X-Return-Format": formato } : {}),
      ...(JINA_KEY ? { "Authorization": `Bearer ${JINA_KEY}` } : {}),
    },
    signal: AbortSignal.timeout(50000),
  });
  const txt = await r.text();
  if (r.status === 429) throw new Error("lector ocupado (429)");
  if (!r.ok) throw new Error(`lector HTTP ${r.status}`);
  if (/^\s*(Title:\s*)?429|Too Many Requests/i.test(txt.slice(0, 200))) throw new Error("lector ocupado");
  return txt;
}

// Una sola lectura lenta a la vez para respetar el límite de peticiones del lector.
function jina(url: string, formato?: "html"): Promise<string> {
  const run = jinaCola.then(async () => {
    if (plazo && Date.now() > plazo) throw new Error("tiempo agotado");
    const txt = await leerJina(url, formato);
    await new Promise((ok) => setTimeout(ok, JINA_GAP));
    return txt;
  });
  jinaCola = run.catch(() => {});
  return run;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // Las lecturas lentas (Jina) se cortan antes del límite de tiempo de la función.
  plazo = Date.now() + 105000;
  let body: { ids?: string[]; test?: boolean; cron?: boolean } = {};
  try { body = await req.json(); } catch (_) { /* sin cuerpo */ }

  // Modo prueba: comprueba que las webs responden, sin tocar datos.
  if (body.test) {
    const pruebas = [
      { check_url: "https://animeflv.ar/anime/one-piece/", cuevana: false, season: null, site: "AnimeFLV" },
      { check_url: "https://cuevana3w.pro/serie/overgeared/temporada-1", cuevana: true, season: 1, site: "Cuevana" },
      { check_url: "https://serieskao.top/anime/la-emperatriz", cuevana: false, season: 1, site: "SeriesKao" },
      { check_url: "https://www.poseidonhd2.co/serie/94997/la-casa-del-dragon", cuevana: false, season: 1, site: "PoseidonHD" },
      { check_url: "https://jkanime.net/one-piece/", cuevana: false, season: null, site: "JKAnime" },
    ];
    const out = [];
    for (const p of pruebas) {
      try {
        const { html, finalUrl } = await leer(p.check_url);
        const a = analizar(p, html);
        const fila: Record<string, unknown> = { url: p.check_url, finalUrl, ...a, summary: a.summary?.slice(0, 60) };
        if (!a.max && p.site !== "AnimeFLV") {
          try {
            const txt = await jina(p.check_url, p.cuevana ? undefined : "html");
            const b = analizar(p, txt);
            fila.lector = { max: b.max, cover: b.cover, fuente: (txt.match(/^URL Source:\s*(\S+)/m) || [])[1] || null };
          } catch (e) { fila.lector = { error: String(e) }; }
        }
        out.push(fila);
      } catch (e) {
        const fila: Record<string, unknown> = { url: p.check_url, error: String(e) };
        if (p.site !== "AnimeFLV" && p.site !== "JKAnime") {
          try {
            const txt = await jina(p.check_url, p.cuevana ? undefined : "html");
            const b = analizar(p, txt);
            fila.lector = { max: b.max, cover: b.cover, fuente: (txt.match(/^URL Source:\s*(\S+)/m) || [])[1] || null };
          } catch (e2) { fila.lector = { error: String(e2) }; }
        }
        out.push(fila);
      }
    }
    const enlaces: Record<string, string | null> = {};
    for (const t of [
      "https://animeflv.ar/one-piece-episodio-{n}-sub-espanol/",
      "https://www4.animeflv.net/ver/one-piece-{n}",
      "https://cuevana3c.pro/serie/overgeared/episodio-1x{n}",
      "https://cuevana3w.pro/serie/overgeared/episodio-1x{n}",
      "https://animeav1.com/media/one-piece/{n}",
    ]) enlaces[t] = await enlaceVivo(t, 1180);
    return json({ test: out, enlaces });
  }

  const URL_ = Deno.env.get("SUPABASE_URL")!;
  const COLS = "id,user_id,title,site,cuevana,season,watch_tpl,alts,check_url,latest,up_to,summary,cover";

  // Modo automático (tarea de cada hora en la base de datos): busca para los
  // usuarios cuya última búsqueda tenga más de 3 días, como mucho 2 por llamada
  // (los más atrasados primero) para no pasar del tiempo máximo de la función.
  // Cuevana obliga a leer sus páginas de una en una a través del lector.
  // Llamarlo de más no hace nada.
  if (body.cron) {
    const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const [{ data: all }, { data: sets }] = await Promise.all([
      admin.from("series").select(COLS),
      admin.from("settings").select("user_id,last_check"),
    ]);
    const last = new Map((sets || []).map((x: { user_id: string; last_check: string | null }) => [x.user_id, x.last_check]));
    const porUsuario = new Map<string, Serie[]>();
    for (const s of (all || []) as Serie[]) porUsuario.set(s.user_id, [...(porUsuario.get(s.user_id) || []), s]);
    const hechos: string[] = [];
    const edad = (uid: string) => { const lc = last.get(uid); return lc ? Date.now() - Date.parse(String(lc)) : Infinity; };
    const toca = [...porUsuario.keys()].filter((uid) => edad(uid) >= EVERY - 3600e3)
      .sort((a, b) => edad(b) - edad(a)).slice(0, 2);
    for (const uid of toca) {
      const r = await procesar(admin, porUsuario.get(uid)!);
      await admin.from("settings").upsert({ user_id: uid, last_check: new Date().toISOString(), last_summary: r.summary });
      hechos.push(uid);
    }
    return json({ revisados: hechos.length });
  }

  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: u } = await sb.auth.getUser();
  if (!u?.user) return json({ error: "Inicia sesión para buscar capítulos." }, 401);

  let q = sb.from("series").select(COLS);
  if (body.ids?.length) q = q.in("id", body.ids);
  const { data: series, error } = await q;
  if (error) return json({ error: error.message }, 500);

  const r = await procesar(sb, series as Serie[]);
  if (!body.ids?.length) {
    await sb.from("settings").upsert({ user_id: u.user.id, last_check: new Date().toISOString(), last_summary: r.summary });
  }
  return json(r);
});

const EVERY = 3 * 864e5;

// Dominios de Cuevana conocidos que funcionan (el primero es el preferido).
const CUEVANA = ["cuevana3w.pro", "cuevana3.la"];

// Lee la página de la serie; si es de Cuevana y falla, prueba los otros
// dominios y, cuando la web bloquea al servidor, lee la página con Jina.
async function leerSerie(s: Serie) {
  const tipo = tipoDe(s);
  const urls = [s.check_url];
  if (tipo === "cuevana") {
    const host = new URL(s.check_url).host;
    for (const h of CUEVANA) if (h !== host) urls.push(s.check_url.replace(host, h));
  }
  const esperado = tipo === "cuevana" ? /cuevana/i : tipo === "poseidon" ? /poseidon/i : tipo === "serieskao" ? /serieskao/i : null;
  let ultimo: unknown = null;
  for (const url of urls) {
    try {
      const { html, finalUrl } = await leer(url);
      const a = analizar(s, html);
      const hostFinal = new URL(finalUrl).host;
      // Si la web nos manda a la página de "ver legalmente", está bloqueando.
      const bloqueado = !!esperado && !esperado.test(hostFinal);
      if (a.max && !bloqueado) return { html, finalUrl, a, via: "directo" as const };
      ultimo = new Error(bloqueado ? `bloqueado (${hostFinal})` : `0 capítulos en ${finalUrl}`);
    } catch (e) { ultimo = e; }
    if (!esperado) continue;
    try {
      const txt = await jina(url, tipo === "cuevana" ? undefined : "html");
      const b = analizar(s, txt);
      const fuente = (txt.match(/^URL Source:\s*(\S+)/m) || [])[1] || url;
      if (b.max) return { html: txt, finalUrl: fuente, a: b, via: "lector" as const };
      ultimo = new Error(`0 capítulos con lector en ${fuente}`);
    } catch (e) { ultimo = e; }
  }
  throw ultimo;
}

// deno-lint-ignore no-explicit-any
async function procesar(sb: any, series: Serie[]) {
  const errores: string[] = [], news: string[] = [], failed: string[] = [], fixed: string[] = [], broken: string[] = [];
  const cola = [...series];
  const trabajador = async () => {
    for (let s = cola.shift(); s; s = cola.shift()) {
      try {
        const { html, finalUrl, a, via } = await leerSerie(s);
        
        const patch: Record<string, unknown> = { latest_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        if (a.max > (s.latest || 0)) { patch.latest = a.max; news.push(`${s.title} (${a.max - (s.latest || 0)})`); }
        if (!s.cover && a.cover) patch.cover = a.cover;
        if (!s.summary && a.summary) patch.summary = a.summary;
        const tipo = tipoDe(s);
        const was = new URL(s.check_url).host, now = new URL(finalUrl).host;
        let primary = s.watch_tpl;
        if (tipo !== "anime" && was !== now) {
          patch.check_url = s.check_url.replace(was, now);
          primary = s.watch_tpl.replace(was, now);
        }
        // Comprobar que la opción principal abre el siguiente capítulo; si no, probar las alternativas.
        const latest = Math.max(a.max, s.latest || 0);
        const n = Math.min(Math.max(1, (s.up_to || 0) + 1), latest);
        const alts = (s.alts || []).filter((t) => t && t !== primary);
        // Si leímos la web con el lector, el enlace funciona en un navegador
        // normal (es el servidor quien estaba bloqueado): no gastamos otra lectura.
        // SeriesKao usa anclas (#s1-e3), que no llegan al servidor: no se pueden comprobar así.
        let ok: string | null = via === "lector" || tipo === "serieskao" || tipo === "jkanime" || tipo === "animegratis"
          ? primary
          : await enlaceVivo(primary, n);
        if (ok) primary = ok;
        else {
          for (const alt of alts) {
            const vivo = await enlaceVivo(alt, n);
            if (vivo) {
              patch.alts = [primary, ...alts.filter((t) => t !== alt)];
              primary = vivo; ok = vivo; fixed.push(`${s.title} → ${new URL(vivo.replace("{n}", "1")).host}`);
              break;
            }
          }
        }
        patch.watch_ok = !!ok;
        if (primary !== s.watch_tpl) patch.watch_tpl = primary;
        if (!ok) broken.push(s.title);
        await sb.from("series").update(patch).eq("user_id", s.user_id).eq("id", s.id);
      } catch (e) { failed.push(s.title); errores.push(`${s.title}: ${e}`); }
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
  const summary = (news.length ? `Nuevos: ${news.join(", ")}.` : "Sin capítulos nuevos.") +
    (fixed.length ? ` Cambiado a otra web: ${fixed.join(", ")}.` : "") +
    (broken.length ? ` Sin enlace que funcione: ${broken.join(", ")}.` : "") +
    (failed.length ? ` No se pudo leer: ${failed.join(", ")}.` : "");
  return { news, failed, fixed, broken, summary, errores };
}
