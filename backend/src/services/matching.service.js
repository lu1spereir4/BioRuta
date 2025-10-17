"use strict";

import { In } from "typeorm";
import Viaje from "../entity/viaje.entity.js";
import { AppDataSource } from "../config/configDb.js";
import { buildFeatures } from "../ml/features/featurizer.js";
import { scoreBatch } from "../ml/model/inference.js";
import { passHardFilters } from "../ml/rules/hard-filters.js";

const userRepo = AppDataSource.getRepository("User");
const vehRepo = AppDataSource.getRepository("Vehiculo");

const MAX_CANDIDATES = 120;
const DEFAULT_MAX_DISTANCE = 8000; // metros

export async function searchWithML(reqUser, query) {
  const {
    origenLat,
    origenLng,
    destinoLat,
    destinoLng,
    fechaViaje,
    pasajeros = 1,
    soloMujeres = false,
    k = 10,
    radio = 5
  } = query;

  const candidatos = await aggregateCandidatosMongo({
    origenLat,
    origenLng,
    destinoLat,
    destinoLng,
    fechaViaje,
    pasajeros,
    soloMujeres,
    maxDistance: (radio ? Number(radio) * 1000 : DEFAULT_MAX_DISTANCE)
  });

  if (!candidatos.length) return [];

  const ruts = [...new Set(candidatos.map((v) => v.usuario_rut).filter(Boolean))];
  const patentes = [...new Set(candidatos.map((v) => v.vehiculo_patente).filter(Boolean))];

  const [users, vehs] = await Promise.all([
    ruts.length ? userRepo.find({ where: { rut: In(ruts) } }) : [],
    patentes.length ? vehRepo.find({ where: { patente: In(patentes) } }) : []
  ]);

  const userByRut = new Map(users.map((u) => [u.rut, u]));
  const vehByPat = new Map(vehs.map((v) => [v.patente, v]));

  const featureRows = [];
  const kept = [];

  for (const viaje of candidatos) {
    const userC = userByRut.get(viaje.usuario_rut);
    const veh = vehByPat.get(viaje.vehiculo_patente);
    if (!passHardFilters({ viaje, userC, reqUser, pasajeros, soloMujeres })) continue;

    const featurePayload = await buildFeatures({ viaje, userC, veh, reqUser, query });
    featureRows.push(featurePayload.vector);
    kept.push({ viaje, userC, veh, featurePayload });
  }

  if (!kept.length) return [];

  const scores = await scoreBatch(featureRows);

  return kept
    .map((item, index) => ({
      viaje: item.viaje,
      score: scores[index] ?? 0,
      featurePayload: item.featurePayload,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Number.parseInt(k, 10) || 10))
    .map(({ viaje, score, featurePayload }) => ({
      viajeId: viaje._id,
      score: Number(score.toFixed(4)),
      resumen: {
        origen: viaje.origen?.nombre,
        destino: viaje.destino?.nombre,
        fecha: viaje.fecha_ida,
        precio: viaje.precio,
        soloMujeres: viaje.solo_mujeres,
        plazasDisponibles: viaje.plazas_disponibles
      },
      distancias: {
        origen_m: Math.round(featurePayload.metadata.distanciaOrigen ?? 0),
        destino_m: Math.round(featurePayload.metadata.distanciaDestino ?? 0),
        total_m: Math.round(featurePayload.metadata.distanciaTotal ?? 0)
      },
      metadata: {
        priceSuggested: featurePayload.metadata.priceSuggested,
        priceGap: featurePayload.metadata.priceGap,
        segmento: featurePayload.metadata.segmento,
        deltaMinutos: featurePayload.metadata.deltaMinutos
      },
      razones: featurePayload.insights,
      features: featurePayload.debug
    }));
}

export async function explainCandidate(reqUser, viajeId, query) {
  const viaje = await Viaje.findById(viajeId).lean();
  if (!viaje) {
    return null;
  }

  const conductor = viaje.usuario_rut
    ? await userRepo.findOne({ where: { rut: viaje.usuario_rut } })
    : null;
  const vehiculo = viaje.vehiculo_patente
    ? await vehRepo.findOne({ where: { patente: viaje.vehiculo_patente } })
    : null;

  if (!passHardFilters({ viaje, userC: conductor, reqUser, pasajeros: query?.pasajeros ?? 1, soloMujeres: query?.soloMujeres ?? false })) {
    return null;
  }

  const featurePayload = await buildFeatures({ viaje, userC: conductor, veh: vehiculo, reqUser, query });
  const [score] = await scoreBatch([featurePayload.vector]);

  return {
    viajeId: viaje._id,
    score: Number((score ?? 0).toFixed(4)),
    resumen: {
      origen: viaje.origen?.nombre,
      destino: viaje.destino?.nombre,
      fecha: viaje.fecha_ida,
      precio: viaje.precio,
      soloMujeres: viaje.solo_mujeres,
      plazasDisponibles: viaje.plazas_disponibles
    },
    metadata: featurePayload.metadata,
    razones: featurePayload.insights,
    features: featurePayload.debug
  };
}

async function aggregateCandidatosMongo({
  origenLat,
  origenLng,
  destinoLat,
  destinoLng,
  fechaViaje,
  pasajeros,
  soloMujeres,
  maxDistance = DEFAULT_MAX_DISTANCE
}) {
  if (!origenLat || !origenLng || !destinoLat || !destinoLng) return [];

  const parsed = resolveQueryDate(fechaViaje);
  const requestedSeats = Math.max(1, Number.parseInt(pasajeros, 10) || 1);

  const filtroBase = {
    estado: "activo",
    plazas_disponibles: { $gte: requestedSeats }
  };

  if (parsed?.start && parsed?.end) {
    filtroBase.fecha_ida = { $gte: parsed.start, $lte: parsed.end };
  }

  if (soloMujeres) {
    filtroBase.solo_mujeres = true;
  }

  const pipeline = [
    { $match: filtroBase },
    {
      $addFields: {
        distancia_origen: buildHaversineStage(Number.parseFloat(origenLat), Number.parseFloat(origenLng), "$origen.ubicacion.coordinates"),
        distancia_destino: buildHaversineStage(Number.parseFloat(destinoLat), Number.parseFloat(destinoLng), "$destino.ubicacion.coordinates"),
      }
    },
    {
      $addFields: {
        distancia_total: { $add: ["$distancia_origen", "$distancia_destino"] }
      }
    },
    {
      $match: {
        distancia_origen: { $lte: maxDistance },
        distancia_destino: { $lte: maxDistance }
      }
    },
    {
      $project: {
        usuario_rut: 1,
        vehiculo_patente: 1,
        origen: 1,
        destino: 1,
        fecha_ida: 1,
        flexibilidad_salida: 1,
        precio: 1,
        kilometros_ruta: 1,
        plazas_disponibles: 1,
        max_pasajeros: 1,
        solo_mujeres: 1,
        estado: 1,
        distancia_origen: 1,
        distancia_destino: 1,
        distancia_total: 1
      }
    },
    { $limit: MAX_CANDIDATES }
  ];

  const results = await Viaje.aggregate(pipeline).exec();
  return results ?? [];
}

function buildHaversineStage(lat, lng, coordPath) {
  return {
    $let: {
      vars: {
        lat1: { $degreesToRadians: lat },
        lat2: { $degreesToRadians: { $arrayElemAt: [coordPath, 1] } },
        dLat: {
          $degreesToRadians: {
            $subtract: [lat, { $arrayElemAt: [coordPath, 1] }]
          }
        },
        dLon: {
          $degreesToRadians: {
            $subtract: [lng, { $arrayElemAt: [coordPath, 0] }]
          }
        }
      },
      in: {
        $multiply: [
          6371000,
          {
            $multiply: [
              2,
              {
                $atan2: [
                  {
                    $sqrt: {
                      $add: [
                        { $pow: [{ $sin: { $divide: ["$$dLat", 2] } }, 2] },
                        {
                          $multiply: [
                            { $cos: "$$lat1" },
                            { $cos: "$$lat2" },
                            { $pow: [{ $sin: { $divide: ["$$dLon", 2] } }, 2] }
                          ]
                        }
                      ]
                    }
                  },
                  {
                    $sqrt: {
                      $subtract: [
                        1,
                        {
                          $add: [
                            { $pow: [{ $sin: { $divide: ["$$dLat", 2] } }, 2] },
                            {
                              $multiply: [
                                { $cos: "$$lat1" },
                                { $cos: "$$lat2" },
                                { $pow: [{ $sin: { $divide: ["$$dLon", 2] } }, 2] }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  }
                ]
              }
            ]
          }
        ]
      }
    }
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
      end
    };
  }
  const date = new Date(fechaViaje);
  if (Number.isNaN(date.getTime())) return null;
  const start = new Date(date);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setUTCHours(23, 59, 59, 999);
  return { start, end };
}
