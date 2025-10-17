"use strict";

import { handleErrorClient, handleErrorServer, handleSuccess } from "../handlers/responseHandlers.js";
import { explainCandidate, searchWithML } from "../services/matching.service.js";

export async function searchMatching(req, res) {
  try {
    const resultados = await searchWithML(req.user, req.body);
    return handleSuccess(res, 200, `${resultados.length} viajes recomendados`, { resultados });
  } catch (error) {
    console.error("Error en búsqueda de matching:", error);
    return handleErrorServer(res, 500, "Error interno del servidor al procesar la búsqueda inteligente");
  }
}

export async function explainMatching(req, res) {
  try {
    const { viajeId } = req.params;
    const explicacion = await explainCandidate(req.user, viajeId, req.query);

    if (!explicacion) {
      return handleErrorClient(res, 404, "No se pudo generar la explicación para el viaje solicitado");
    }

    return handleSuccess(res, 200, "Explicación generada correctamente", explicacion);
  } catch (error) {
    console.error("Error al explicar matching:", error);
    return handleErrorServer(res, 500, "Error interno del servidor al generar la explicación");
  }
}
