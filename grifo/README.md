# Grifo 95

Web app personal de precios de combustible (Gasohol y Gasolina Premium/Regular, Diésel B5 S-50, GLP y GNV): grifo más barato cerca, comparación de precios por marca y mapa de estaciones.

- Precio: Facilito (Osinergmin) en vivo, contrastado con SCOP/PRICE (registro oficial, se sincroniza cada 3 h).
- Semáforo: robos denunciados SIDPOL (PNP, datos abiertos), últimos 12 meses publicados, por distrito.
- Backend: Supabase Edge Function `grifos` (proyecto `grifo-barato`): `lat`, `lon`, `r`; opcional `zona=distrito` (mi distrito) o `zona=distritos&d=SAN ISIDRO|LIMA;MIRAFLORES|LIMA` (hasta 10); `lista=distritos` devuelve los distritos con estaciones a ≤ 40 km.
- Datos en el teléfono: la primera vez se descarga `modo=base` (todas las estaciones a ≤ 40 km desde la copia de Facilito, que se refresca cada 3 h, + SCOP) y se guarda en el navegador. Cada «Actualizar» solo consulta Facilito en vivo en 5 km (o el radio elegido si es mayor) y lo mezcla. La base se vuelve a descargar si pasan 24 h, si te alejas más de 25 km o con «Recargar» en Ajustes.
- Estaciones sin marca identificada: «Blancas».
- «Cerca de mí»: Top 10 por precio final (Repsol propia con −S/ 3) y la «más conveniente» = carga + combustible ida y vuelta + tiempo ida y vuelta + recargo por riesgo (supuestos editables en Ajustes). Rutas con `modo=rutas`: TomTom con tráfico en vivo si existe el secreto `TOMTOM_KEY` en Supabase; si no, OSRM (sin tráfico).
- Mapa: Leaflet 1.9.4 (incluido en `vendor/leaflet`, licencia BSD-2) con teselas estándar de OpenStreetMap (sin clave) oscurecidas con un filtro CSS. CARTO dejó de servir sus teselas sin clave.

## Marca y gestión (red propia / terceros)

Tabla `estacion_marca`, recalculada a diario por `clasificar()` (tras `sync-facilito`).

Marca, en orden de prioridad:
1. Razón social del titular en SCOP: `REPSOL COMERCIAL…` → Repsol; `…COESTI…` → Primax; `PERUANA DE ESTACIONES DE SERVICIO…` → Pecsa; `PETROLEOS DEL PERU…` → Petroperú; `ENERGIGAS…` → Energigas.
2. Red oficial publicada en repsol.pe (emparejamiento 1 a 1, < ~150 m) → Repsol.
3. Nombre de marca dentro de la razón social (p. ej. «BENICORP PRIMAX», «E.S EL OVALO REPSOL»).
4. OpenStreetMap (`brand`/`name`, 1 a 1, < ~90 m). Un «Repsol» que solo está en OSM y no en repsol.pe queda sin marca.

Gestión:
- Propia: la razón social es la del titular de la red (regla 1).
- Terceros/abanderada: marca Repsol, Primax, Pecsa o Petroperú con otra razón social.
- Sin clasificar: sin marca identificada, o marcas sin titular conocido (AVA, Gazel, Petroamérica, Gran Prix).

Descuento Repsol + LATAM Pass (S/ 3.00/gal) y millas: solo Repsol propia.

## Productos
Selector arriba (afecta las 3 pestañas). Precio = el que muestra Facilito para ese producto en la estación; SCOP (`evpc_precios`, todos los productos) se usa para contrastar y dar la fecha del reporte. Si Facilito no lista el producto en una estación, la estación no aparece para ese producto (SCOP suele conservar productos que la estación ya dejó de vender). El descuento Repsol + LATAM Pass se aplica a líquidos, no al GNV. El GLP vehicular no está en el mapa abierto de Facilito (su buscador exige captcha): se toma el último precio registrado en SCOP (`GLP - G`, código 49), marcado como «no verificado en Facilito»; solo salen los gasocentros con coordenadas conocidas (~96 % en Lima).
