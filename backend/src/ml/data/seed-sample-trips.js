#!/usr/bin/env node
"use strict";

import mongoose from "mongoose";
import 'dotenv/config';
import path from "path";
import { fileURLToPath } from "url";
import Viaje from "../../entity/viaje.entity.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function seed() {
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) {
    console.error("❌ Debes definir la variable de entorno MONGO_URI");
    process.exit(1);
  }

  await mongoose.connect(mongoUri);
  console.log("✅ Conectado a MongoDB");

  const dataPath = path.join(__dirname, "sampleTrips.concepcion.json");
  const raw = await import(pathToFileUrl(dataPath));
  const viajes = raw.default ?? [];

  if (!viajes.length) {
    console.error("⚠️ No se encontraron datos de ejemplo");
    process.exit(1);
  }

  await Viaje.insertMany(viajes, { ordered: false });
  console.log(`🎉 Se insertaron ${viajes.length} viajes de prueba`);
  await mongoose.disconnect();
}

function pathToFileUrl(filePath) {
  const resolved = path.resolve(filePath);
  const url = new URL(`file://${resolved}`);
  return url.href;
}

seed().catch((error) => {
  console.error("❌ Error al sembrar datos de prueba:", error);
  process.exit(1);
});
