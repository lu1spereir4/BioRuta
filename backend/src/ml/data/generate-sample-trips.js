#!/usr/bin/env node
"use strict";

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const OUTPUT_PATH = path.join(__dirname, "sampleTrips.concepcion.json");

const ORIGIN_CENTER = { lat: -36.827, lng: -73.049 };
const DESTINATION_CENTER = { lat: -36.814, lng: -73.055 };
const FLEX_OPTIONS = ["Puntual", "± 5 minutos", "± 10 minutos", "± 15 minutos"];

function randomInRange(center, spread) {
  return center + (Math.random() - 0.5) * spread;
}

function randomChoice(array) {
  return array[Math.floor(Math.random() * array.length)];
}

function createTrip(index) {
  const origen = {
    nombre: `Punto origen ${index + 1}`,
    ubicacion: {
      type: "Point",
      coordinates: [
        Number(randomInRange(ORIGIN_CENTER.lng, 0.08).toFixed(6)),
        Number(randomInRange(ORIGIN_CENTER.lat, 0.08).toFixed(6))
      ]
    }
  };

  const destino = {
    nombre: `Punto destino ${index + 1}`,
    ubicacion: {
      type: "Point",
      coordinates: [
        Number(randomInRange(DESTINATION_CENTER.lng, 0.12).toFixed(6)),
        Number(randomInRange(DESTINATION_CENTER.lat, 0.12).toFixed(6))
      ]
    }
  };

  const fechaBase = new Date();
  fechaBase.setHours(7 + Math.floor(Math.random() * 12), Math.floor(Math.random() * 60), 0, 0);
  fechaBase.setDate(fechaBase.getDate() + Math.floor(Math.random() * 14));

  const maxPasajeros = 3 + Math.floor(Math.random() * 3);
  const plazasDisponibles = Math.max(1, maxPasajeros - Math.floor(Math.random() * 2));
  const kilometrosRuta = 4 + Math.random() * 20;
  const precio = Math.round(300 + kilometrosRuta * (100 + Math.random() * 40));
  const soloMujeres = Math.random() < 0.22;

  return {
    usuario_rut: `1${(index % 9) + 1}${(index % 7) + 2}4567-${index % 10}`,
    origen,
    destino,
    fecha_ida: fechaBase.toISOString(),
    fecha_vuelta: null,
    viaje_ida_vuelta: false,
    max_pasajeros: maxPasajeros,
    solo_mujeres: soloMujeres,
    flexibilidad_salida: randomChoice(FLEX_OPTIONS),
    precio,
    kilometros_ruta: Number(kilometrosRuta.toFixed(2)),
    plazas_disponibles: plazasDisponibles,
    comentarios: "Viaje de prueba generado automáticamente.",
    vehiculo_patente: `TEST${(index + 100).toString().slice(-4)}`,
    pasajeros: [],
    estado: "activo",
    fecha_creacion: new Date().toISOString(),
    fecha_actualizacion: new Date().toISOString(),
    fecha_finalizacion: null,
    distancia_origen: null,
    distancia_destino: null,
    distancia_total: null,
    tipo_prueba: "concepcion-demo"
  };
}

const trips = Array.from({ length: 100 }, (_, index) => createTrip(index));
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(trips, null, 2));
console.log(`✅ Archivo generado en ${OUTPUT_PATH}`);
