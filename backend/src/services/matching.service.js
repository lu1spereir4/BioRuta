import { Viaje } from '../entity/viaje.entity.js';         // Mongo
import { AppDataSource } from '../config/configDb.js';     // PG
import { buildFeatures } from '../ml/features/featurizer.js';
import { scoreBatch } from '../ml/model/inference.js';
import { passHardFilters } from '../ml/rules/hard-filters.js';

const userRepo = AppDataSource.getRepository('User');
const vehRepo  = AppDataSource.getRepository('Vehiculo');

export async function searchWithML(reqUser, query) {
  const { origenLat, origenLng, destinoLat, destinoLng, fechaViaje, pasajeros=1, soloMujeres=false, k=10 } = query;

  // 1) Candidates (Mongo) – usa tu aggregate actual, limit 100
  const candidatos = await aggregateCandidatosMongo({ origenLat, origenLng, destinoLat, destinoLng, fechaViaje, pasajeros, soloMujeres });

  if (!candidatos.length) return [];

  // 2) Enrichment (PG)
  const ruts = [...new Set(candidatos.map(v => v.usuario_rut))];
  const patentes = [...new Set(candidatos.map(v => v.vehiculo_patente))];
  const [users, vehs] = await Promise.all([
    userRepo.findBy({ rut: ruts }),
    vehRepo.findBy({ patente: patentes })
  ]);
  const userByRut = new Map(users.map(u => [u.rut, u]));
  const vehByPat  = new Map(vehs.map(v => [v.patente, v]));

  // 3) Hard filters + Features
  const feRows = [];
  const kept   = [];
  for (const v of candidatos) {
    const userC = userByRut.get(v.usuario_rut);
    const veh   = vehByPat.get(v.vehiculo_patente);
    if (!passHardFilters({ viaje: v, userC, reqUser, pasajeros, soloMujeres })) continue;
    const feats = await buildFeatures({ viaje: v, userC, veh, reqUser, query });
    feRows.push(feats);
    kept.push({ viaje: v, userC, veh, feats });
  }

  if (!kept.length) return [];

  // 4) Rank (ONNX o fallback)
  const scores = await scoreBatch(feRows); // Float32Array
  const ranked = kept.map((item, i) => ({ ...item, score: scores[i] }))
                     .sort((a,b) => b.score - a.score)
                     .slice(0, k)
                     .map(({ viaje, score, feats }) => ({
                        viajeId: viaje._id,
                        score,
                        distancias: {
                          origen_m: Math.round(viaje.distancia_origen),
                          destino_m: Math.round(viaje.distancia_destino),
                          total_m: Math.round(viaje.distancia_total),
                        },
                        razones: explain(feats), // top-weights para UX
                        meta: { precio: viaje.precio, fecha: viaje.fecha_ida }
                     }));

  return ranked;
}
