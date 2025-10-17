"use strict";

import Joi from "joi";

export const matchingSearchValidation = Joi.object({
  origenLat: Joi.number().required(),
  origenLng: Joi.number().required(),
  destinoLat: Joi.number().required(),
  destinoLng: Joi.number().required(),
  fechaViaje: Joi.string().required(),
  pasajeros: Joi.number().integer().min(1).max(8).default(1),
  soloMujeres: Joi.boolean().default(false),
  k: Joi.number().integer().min(1).max(20).default(10),
  radio: Joi.number().min(0.5).max(25).default(5),
  tipoPreferido: Joi.string().valid("universidad", "turismo", "general").optional()
});

export const matchingExplainValidation = Joi.object({
  origenLat: Joi.number().optional(),
  origenLng: Joi.number().optional(),
  destinoLat: Joi.number().optional(),
  destinoLng: Joi.number().optional(),
  fechaViaje: Joi.string().optional(),
  pasajeros: Joi.number().integer().min(1).max(8).default(1),
  soloMujeres: Joi.boolean().default(false),
  tipoPreferido: Joi.string().valid("universidad", "turismo", "general").optional()
});
