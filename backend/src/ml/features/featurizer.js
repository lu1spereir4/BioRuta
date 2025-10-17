"use strict";

import campusCatalog from "../config/campus.json" assert { type: "json" };
import poiCatalog from "../config/pois.json" assert { type: "json" };

const EARTH_RADIUS_M = 6371000;
const FLEX_MAPPING = new Map([
  ["Puntual", 0],
  ["± 5 minutos", 1],
  ["± 10 minutos", 2],
  ["± 15 minutos", 3]
]);

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function haversineDistanceMeters([lng1, lat1], [lng2, lat2]) {
  if (lng1 === undefined || lat1 === undefined || lng2 === undefined || lat2 === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  const dLat = degreesToRadians(lat2 - lat1);
  const dLon = degreesToRadians(lng2 - lng1);
  const lat1Rad = degreesToRadians(lat1);
  const lat2Rad = degreesToRadians(lat2);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

function degreesToRadians(value) {
  return value * (Math.PI / 180);
}

function minutesBetween(dateA, dateB) {
  if (!dateA || !dateB) return Number.POSITIVE_INFINITY;
  return Math.abs((dateA.getTime() - dateB.getTime()) / 60000);
}

function isWeekend(date) {
  if (!date) return false;
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

function nearestDistanceToCatalog(point, catalog) {
  if (!point) return Number.POSITIVE_INFINITY;
  return catalog.reduce((min, item) => {
    const distance = haversineDistanceMeters([item.lng, item.lat], [point.lng, point.lat]);
    return Math.min(min, distance);
  }, Number.POSITIVE_INFINITY);
}

function computePriceSuggested({ distanciaTotalMetros, kilometrosRuta }) {
  const km = kilometrosRuta && kilometrosRuta > 0
    ? kilometrosRuta
    : distanciaTotalMetros / 1000;
  const baseRate = 130; // CLP por km
  const baseFee = 300;  // CLP base
  return Math.round(baseFee + km * baseRate);
}

function deriveSegment({ nearUniversity, nearTourism, tipoPreferido }) {
  if (tipoPreferido === "universidad" && nearUniversity) return "universidad";
  if (tipoPreferido === "turismo" && nearTourism) return "turismo";
  if (nearUniversity) return "universidad";
  if (nearTourism) return "turismo";
  return "general";
}

function catalogMatch(distanceMeters, threshold) {
  return Number.isFinite(distanceMeters) && distanceMeters <= threshold;
}

function buildFeatureDebug(names, vector) {
  return names.reduce((acc, name, idx) => {
    acc[name] = Number.isFinite(vector[idx]) ? Number(vector[idx].toFixed(4)) : vector[idx];
    return acc;
  }, {});
}

export async function buildFeatures({ viaje, userC, veh, reqUser, query }) {
  const featureNames = [];
  const vector = [];
  const insights = [];

  const origenCoords = {
    lat: viaje?.origen?.ubicacion?.coordinates?.[1],
    lng: viaje?.origen?.ubicacion?.coordinates?.[0]
  };
  const destinoCoords = {
    lat: viaje?.destino?.ubicacion?.coordinates?.[1],
    lng: viaje?.destino?.ubicacion?.coordinates?.[0]
  };

  const queryDate = resolveQueryDate(query?.fechaViaje);
  const viajeDate = viaje?.fecha_ida ? new Date(viaje.fecha_ida) : null;

  const distanciaOrigen = haversineDistanceMeters(
    [Number.parseFloat(query?.origenLng), Number.parseFloat(query?.origenLat)],
    [origenCoords.lng, origenCoords.lat]
  );
  const distanciaDestino = haversineDistanceMeters(
    [Number.parseFloat(query?.destinoLng), Number.parseFloat(query?.destinoLat)],
    [destinoCoords.lng, destinoCoords.lat]
  );
  const distanciaTotal = distanciaOrigen + distanciaDestino;

  const deltaMinutos = minutesBetween(queryDate?.target ?? null, viajeDate);
  const weekendMatch = queryDate?.target
    ? (isWeekend(queryDate.target) === isWeekend(viajeDate))
    : isWeekend(viajeDate);

  const plazasDisponibles = viaje?.plazas_disponibles ?? 0;
  const maxPasajeros = viaje?.max_pasajeros ?? veh?.nro_asientos ?? 4;
  const soloMujeres = Boolean(viaje?.solo_mujeres);
  const pasajeroEsMujer = reqUser?.genero === "femenino";
  const conductorRating = userC?.clasificacion ?? 4;
  const cantidadValoraciones = userC?.cantidadValoraciones ?? 0;
  const reportes = userC?.contadorReportes ?? 0;

  const nearUniversityOrigen = nearestDistanceToCatalog(origenCoords, campusCatalog);
  const nearUniversityDestino = nearestDistanceToCatalog(destinoCoords, campusCatalog);
  const nearPoiOrigen = nearestDistanceToCatalog(origenCoords, poiCatalog);
  const nearPoiDestino = nearestDistanceToCatalog(destinoCoords, poiCatalog);
  const hasUniversityContext = catalogMatch(Math.min(nearUniversityOrigen, nearUniversityDestino), 1000);
  const hasTourismContext = catalogMatch(Math.min(nearPoiOrigen, nearPoiDestino), 1500);

  const priceSuggested = computePriceSuggested({
    distanciaTotalMetros: distanciaTotal,
    kilometrosRuta: viaje?.kilometros_ruta
  });
  const priceGap = (viaje?.precio ?? priceSuggested) - priceSuggested;

  const flexibilidadIndex = FLEX_MAPPING.get(viaje?.flexibilidad_salida) ?? 0;

  const push = (name, value) => {
    featureNames.push(name);
    vector.push(value);
  };

  push("proximidad_origen", 1 - clamp(distanciaOrigen / 10000, 0, 1));
  push("proximidad_destino", 1 - clamp(distanciaDestino / 10000, 0, 1));
  push("penalizacion_caminata", 1 - clamp(distanciaTotal / 20000, 0, 1));
  push("puntualidad", 1 - clamp(deltaMinutos / 180, 0, 1));
  push("ratio_plazas", clamp(plazasDisponibles / Math.max(1, maxPasajeros), 0, 1));
  push("solo_mujeres_match", soloMujeres ? (pasajeroEsMujer ? 1 : 0) : 1);
  push("conductor_rating", clamp(conductorRating / 5, 0, 1));
  push("conductor_valoraciones", clamp(Math.log1p(cantidadValoraciones) / Math.log(50), 0, 1));
  push("conductor_reportes", 1 - clamp(Math.log1p(reportes) / Math.log(10), 0, 1));
  push("precio_competitividad", clamp(1 - Math.abs(priceGap) / 4000, 0, 1));
  push("afinidad_fin_de_semana", weekendMatch ? 1 : 0);
  push("flexibilidad", clamp(flexibilidadIndex / 3, 0, 1));
  push("cercania_universidad", hasUniversityContext ? 1 : 0);
  push("cercania_turismo", hasTourismContext ? 1 : 0);
  push("origen_campus", catalogMatch(nearUniversityOrigen, 1000) ? 1 : 0);
  push("destino_campus", catalogMatch(nearUniversityDestino, 1000) ? 1 : 0);
  push("origen_poi", catalogMatch(nearPoiOrigen, 1500) ? 1 : 0);
  push("destino_poi", catalogMatch(nearPoiDestino, 1500) ? 1 : 0);
  push("capacidad_vehiculo", clamp((veh?.nro_asientos ?? maxPasajeros) / 6, 0, 1));
  push("afinidad_social", 0); // Reservado para futuras integraciones
  push("pasajero_es_mujer", pasajeroEsMujer ? 1 : 0);

  const segmento = deriveSegment({
    nearUniversity: hasUniversityContext,
    nearTourism: hasTourismContext,
    tipoPreferido: query?.tipoPreferido
  });
  push("preferencia_segmento", query?.tipoPreferido ? (query.tipoPreferido === segmento ? 1 : 0) : 0.5);

  const featureDebug = buildFeatureDebug(featureNames, vector);

  if (vector[0] > 0.7) insights.push("El origen está muy cerca de tu punto de partida.");
  if (vector[1] > 0.7) insights.push("El destino queda cercano a donde quieres llegar.");
  if (vector[3] > 0.6) insights.push("La hora de salida es compatible con tu búsqueda.");
  if (vector[4] > 0.6) insights.push("Quedan suficientes cupos disponibles.");
  if (vector[9] > 0.6) insights.push("El precio está alineado con el mercado.");
  if (soloMujeres && pasajeroEsMujer) insights.push("Viaje exclusivo para mujeres.");
  if (segmento === "universidad") insights.push("Optimizado para traslados universitarios.");
  if (segmento === "turismo") insights.push("Viaje pensado para destinos turísticos.");

  return {
    vector,
    featureNames,
    insights,
    metadata: {
      distanciaOrigen,
      distanciaDestino,
      distanciaTotal,
      deltaMinutos,
      priceSuggested,
      priceGap,
      segmento,
      viajeDate,
      queryDate,
    },
    debug: featureDebug
  };
}

function resolveQueryDate(fechaViaje) {
  if (!fechaViaje) return null;
  if (fechaViaje.includes(",")) {
    const [inicioStr, finStr] = fechaViaje.split(",");
    const start = new Date(inicioStr);
    const end = new Date(finStr);
    return {
      start,
      end,
      target: new Date((start.getTime() + end.getTime()) / 2)
    };
  }
  const date = new Date(fechaViaje);
  if (Number.isNaN(date.getTime())) return null;
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return { start, end, target: date };
}
