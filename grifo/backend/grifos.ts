// Grifo 95 — API de precios de combustibles (multiproducto)
// GET /grifos?lat=..&lon=..&r=5            -> estaciones en el radio, precios EN VIVO de Facilito (todos los productos) + SCOP
// GET /grifos?lat=..&lon=..&modo=base      -> todas las estaciones a <= 40 km (copia de Facilito cada 3 h + SCOP), rápida
// GET /grifos?lat=..&lon=..&modo=rutas&dest=la,lo;la,lo -> minutos y km por ruta (TomTom con tráfico si hay TOMTOM_KEY; si no, OSRM)
// Cada estación trae: fac {código SCOP: precio Facilito}, scop {código: {s: precio, d: fecha, a: activo}}, marca/gestión y semáforo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const hav = (a: number, b: number, c: number, d: number) => {
  const t = (x: number) => x * Math.PI / 180;
  const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
const txt = (s: unknown) => String(s ?? "").replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\s+/g, " ").trim();
const r2 = (x: number) => Math.round(x * 100) / 100;
// nombre en Facilito -> código SCOP
const COD: Record<string, string> = { "GASOHOL REGULAR": "126", "GASOHOL PREMIUM": "127", "GASOLINA REGULAR": "124", "GASOLINA PREMIUM": "125",
  "DIESEL B5 S-50 UV": "40", "GAS NATURAL VEHICULAR COMPRIMIDO": "131", "DIESEL B5 UV": "39", "GASOLINA 84": "06", "DIESEL 2 S-50 UV": "69" };
// Cada consulta trae las estaciones de ese grupo de producto, con TODOS sus precios
const CONSULTAS: [string, string][] = [["LIQ", "127"], ["LIQ", "125"], ["LIQ", "40"], ["GNV", "131"]];

// Versión de la app web: si la app que llama trae otra, se recarga sola (evita versiones viejas guardadas en el teléfono)
const APP_VERSION = "20261225c";
// Formato antiguo (apps sin ?v=2, solo Gasohol Premium): se mantiene para que una versión guardada no quede vacía
function legado(g: any) {
  const f = g.fac?.["127"]; if (f == null) return null;
  const s = g.scop?.["127"]; const sp = s && s.a !== false ? Number(s.s) : null;
  const { fac, scop, ...resto } = g;
  return { ...resto, precio: f, fuente: "Facilito", precio_facilito: f, precio_scop: sp, no_coincide: sp != null && Math.abs(f - sp) >= 0.01,
    fecha_reporte: s?.d || null, aplica_descuento: g.marca === "Repsol" && g.gestion === "propia", producto_activo: true };
}

type P = { codigo: string; nombre: string; direccion: string; lat: number; lon: number; precios: Record<string, number> };

async function facilito(laLo: number, laHi: number, loLo: number, loHi: number): Promise<P[]> {
  const res = await Promise.all(CONSULTAS.map(async ([tipo, producto]) => {
    const q = new URLSearchParams({ method: "getPoints", tipo, producto,
      latitudeHI: String(laHi), longitudeHI: String(loHi), latitudeLO: String(laLo), longitudeLO: String(loLo) });
    const r = await fetch("https://www.facilito.gob.pe/facilito/actions/MapaAction.do?" + q, {
      headers: { "X-Requested-With": "XMLHttpRequest", "User-Agent": "Mozilla/5.0 (grifo-barato, uso personal)" }, signal: AbortSignal.timeout(25000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const raw = new TextDecoder("latin1").decode(await r.arrayBuffer()).trim();
    return raw && raw !== "null" ? JSON.parse(raw) : [];
  }));
  const m = new Map<string, P>();
  for (const arr of res) for (const it of arr) {
    const c = String(it.codigoOsinergmin);
    const p = m.get(c) || { codigo: c, nombre: txt(it.unidad), direccion: txt(it.direccion), lat: +it.latitud, lon: +it.longitud, precios: {} };
    for (const x of it.productos || []) { const k = COD[String(x.producto).toUpperCase().trim()]; if (k && x.precioVenta > 0) p.precios[k] = +x.precioVenta; }
    m.set(c, p);
  }
  return [...m.values()];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const u = new URL(req.url);
  const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
  const r = Math.min(Math.max(Number(u.searchParams.get("r") || 5), 0.5), 25);
  if (!isFinite(lat) || !isFinite(lon) || lat < -18.6 || lat > 0.5 || lon < -81.6 || lon > -68) return json({ error: "Ubicación fuera de Perú o inválida" }, 400);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const modo = u.searchParams.get("modo");
  const v2 = u.searchParams.get("v") === "2";

  // Carga base (primera vez): todas las estaciones a <= 40 km desde la copia de Facilito + SCOP, sin consulta en vivo
  if (modo === "base") {
    const { data, error } = await db.rpc("base_area2", { plat: lat, plon: lon, pkm: 40 });
    if (error) return json({ error: "No pude cargar la base", detail: error.message }, 500);
    let grifos = (data || []) as any[];
    if (!v2) grifos = grifos.map(legado).filter(Boolean);
    const vistos = grifos.map(g => g.visto).filter(Boolean).sort();
    return json({ base: true, v: 2, app: APP_VERSION, radio_base_km: 40, consulta: { lat, lon, hora: new Date().toISOString() },
      fuentes: { facilito: "copia", copia_desde: vistos[0] || null, copia_hasta: vistos.at(-1) || null }, grifos });
  }

  // Rutas desde tu ubicación a hasta 10 estaciones: TomTom con tráfico en vivo si hay clave (secreto TOMTOM_KEY); si no, OSRM sin tráfico.
  if (modo === "rutas") {
    const dests = (u.searchParams.get("dest") || "").split(";").map(x => x.split(",").map(Number))
      .filter(x => x.length === 2 && x.every(isFinite)).slice(0, 10);
    if (!dests.length) return json({ error: "Sin destinos" }, 400);
    const key = Deno.env.get("TOMTOM_KEY");
    let aviso = "";
    if (key) {
      try {
        const una = async ([la, lo]: number[]) => {
          const rr = await fetch(`https://api.tomtom.com/routing/1/calculateRoute/${lat},${lon}:${la},${lo}/json?key=${key}&traffic=true&travelMode=car&routeType=fastest`,
            { signal: AbortSignal.timeout(10000) });
          if (!rr.ok) throw new Error("TomTom HTTP " + rr.status);
          const s = (await rr.json()).routes[0].summary;
          return { min: s.travelTimeInSeconds / 60, km: s.lengthInMeters / 1000, retraso_min: (s.trafficDelayInSeconds || 0) / 60 };
        };
        const rutas: any[] = [];
        for (let i = 0; i < dests.length; i += 5) rutas.push(...await Promise.all(dests.slice(i, i + 5).map(una)));   // límite de 5 consultas/s
        return json({ fuente: "TomTom", trafico: true, rutas });
      } catch (e) { aviso = "TomTom falló (" + String(e) + "); se usó OSRM sin tráfico"; }
    }
    try {
      const coords = [[lon, lat], ...dests.map(([la, lo]) => [lo, la])].map(c => c.join(",")).join(";");
      const rr = await fetch(`https://router.project-osrm.org/table/v1/driving/${coords}?sources=0&annotations=duration,distance`,
        { headers: { "User-Agent": "grifo-barato/1.0 (uso personal)" }, signal: AbortSignal.timeout(12000) });
      const j = await rr.json();
      if (j.code !== "Ok") throw new Error(j.code || ("HTTP " + rr.status));
      const rutas = dests.map((_, i) => ({ min: j.durations[0][i + 1] / 60, km: j.distances[0][i + 1] / 1000, retraso_min: null }));
      return json({ fuente: "OSRM", trafico: false, rutas, aviso });
    } catch (e) { return json({ error: "No pude calcular rutas", detail: String(e) }, 502); }
  }

  // Radio en vivo
  const dLat = r / 111, dLon = r / (111 * Math.cos(lat * Math.PI / 180));
  const laLo = lat - dLat, laHi = lat + dLat, loLo = lon - dLon, loHi = lon + dLon;
  let pts: P[] = [], facilitoOk = true, facilitoError = "";
  const now = new Date().toISOString();
  try {
    pts = await facilito(laLo, laHi, loLo, loHi);
    if (pts.length) await db.from("facilito_cache").upsert(pts.filter(p => isFinite(p.lat))
      .map(p => ({ ...p, precio: p.precios["127"] ?? null, seen_at: now })));
  } catch (e) {
    facilitoOk = false; facilitoError = String(e);
    const { data } = await db.from("facilito_cache").select("*").gte("lat", laLo).lte("lat", laHi).gte("lon", loLo).lte("lon", loHi)
      .gte("seen_at", new Date(Date.now() - 4 * 864e5).toISOString());
    pts = (data || []).map((c: any) => ({ ...c, precios: c.precios || {}, visto: c.seen_at }));
  }
  pts = pts.filter(p => isFinite(p.lat) && isFinite(p.lon) && hav(lat, lon, p.lat, p.lon) <= r);

  const { data: enr, error } = await db.rpc("enriquecer3", { pts: pts.map(p => ({ codigo: p.codigo, lat: p.lat, lon: p.lon, nombre: p.nombre })) });
  if (error) return json({ error: "Error al cruzar datos", detail: error.message }, 500);
  const byCode = new Map((enr || []).map((e: any) => [e.codigo, e]));
  let grifos: any[] = pts.map((p: any) => {
    const e: any = byCode.get(p.codigo) || {};
    return {
      codigo: p.codigo, marca: e.marca || null, gestion: e.gestion || "sin_clasificar", fuente_marca: e.fuente_marca || null,
      marca_dudosa: e.marca_dudosa || null, razon: e.razon || p.nombre, nombre_repsol: e.repsol_nombre || null,
      direccion: p.direccion, distrito: e.distrito || null, provincia: e.provincia || null,
      lat: p.lat, lon: p.lon, km: r2(hav(lat, lon, p.lat, p.lon)),
      en_vivo: facilitoOk, visto: facilitoOk ? now : (p.visto || null),
      fac: p.precios, scop: e.scop || {}, semaforo: e.nivel || "sin_dato",
    };
  });
  if (!v2) grifos = grifos.map(legado).filter(Boolean);
  return json({ v: 2, app: APP_VERSION, consulta: { lat, lon, radio_km: r, hora: now },
    fuentes: { facilito: facilitoOk ? "ok" : "sin respuesta: " + facilitoError }, grifos });
});
