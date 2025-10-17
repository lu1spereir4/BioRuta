"use strict";

import { Router } from "express";
import { searchMatching, explainMatching } from "../controllers/matching.controller.js";
import { authenticateJwt } from "../middlewares/authentication.middleware.js";
import { validateBody, validateQuery } from "../middlewares/validation.middleware.js";
import { matchingExplainValidation, matchingSearchValidation } from "../validations/matching.validation.js";

const router = Router();

router.post(
  "/search",
  authenticateJwt,
  validateBody(matchingSearchValidation),
  searchMatching
);

router.get(
  "/explain/:viajeId",
  authenticateJwt,
  validateQuery(matchingExplainValidation),
  explainMatching
);

export default router;
