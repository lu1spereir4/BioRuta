"use strict";

/**
 * Determina si un viaje candidato pasa los filtros duros
 * @param {Object} params
 * @param {Object} params.viaje Documento del viaje en Mongo
 * @param {Object} params.userC Información del conductor (PostgreSQL)
 * @param {Object} params.reqUser Usuario que ejecuta la búsqueda
 * @param {number} params.pasajeros Cantidad de asientos solicitados
 * @param {boolean} params.soloMujeres Si la búsqueda requiere viajes solo para mujeres
 * @returns {boolean}
 */
export function passHardFilters({ viaje, userC, reqUser, pasajeros, soloMujeres }) {
  if (!viaje || !reqUser) return false;

  const requestedSeats = Math.max(1, Number.parseInt(pasajeros, 10) || 1);

  // El viaje debe tener plazas disponibles suficientes
  if ((viaje.plazas_disponibles ?? 0) < requestedSeats) return false;

  // Debe encontrarse activo
  if (viaje.estado && viaje.estado !== "activo") return false;

  // Evitar recomendar el propio viaje del usuario
  if (viaje.usuario_rut && viaje.usuario_rut === reqUser.rut) return false;

  const requesterGender = reqUser.genero ?? null;
  const conductorGender = userC?.genero ?? null;

  // Si el viaje es solo para mujeres, únicamente mujeres pueden verlo
  if (viaje.solo_mujeres) {
    if (requesterGender !== "femenino") return false;
    if (conductorGender && conductorGender !== "femenino") return false;
  }

  // Si el usuario solicitó solo_mujeres explícitamente, verificar que el viaje lo cumpla
  if (soloMujeres) {
    if (!viaje.solo_mujeres) return false;
    if (requesterGender !== "femenino") return false;
  }

  return true;
}
