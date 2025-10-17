"use strict";

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MODEL_PATH = path.join(__dirname, "model.onnx");
const MODEL_JSON_PATH = path.join(__dirname, "model.json");

let ortModulePromise = null;
let sessionPromise = null;
let weightsPromise = null;

async function loadOrt() {
  if (!ortModulePromise) {
    ortModulePromise = import("onnxruntime-node").catch((error) => {
      console.warn("⚠️ onnxruntime-node no está disponible. Se utilizará el fallback heurístico.", error.message);
      ortModulePromise = null;
      return null;
    });
  }
  return ortModulePromise;
}

async function loadSession() {
  if (sessionPromise) return sessionPromise;

  const ort = await loadOrt();
  if (!ort) return null;

  sessionPromise = ort.InferenceSession.create(MODEL_PATH, {
    executionProviders: ["cpuExecutionProvider"],
  }).catch((error) => {
    console.warn("⚠️ No se pudo cargar el modelo ONNX. Usando heurísticas.", error.message);
    sessionPromise = null;
    return null;
  });

  return sessionPromise;
}

function ensure2DMatrix(rows) {
  if (!rows.length) return { data: new Float32Array(), shape: [0, 0] };
  const cols = rows[0].length;
  const flat = new Float32Array(rows.length * cols);
  rows.forEach((row, rowIndex) => {
    row.forEach((value, colIndex) => {
      flat[rowIndex * cols + colIndex] = Number.isFinite(value) ? value : 0;
    });
  });
  return { data: flat, shape: [rows.length, cols] };
}

function heuristicScores(X) {
  if (!X.length) return new Float32Array();
  const weights = [
    0.12, 0.12, 0.1, 0.1, 0.08,
    0.05, 0.08, 0.05, 0.05, 0.1,
    0.03, 0.02, 0.02, 0.02, 0.02,
    0.02, 0.02, 0.02, 0.02, 0.06,
    0.04
  ];
  return Float32Array.from(
    X.map((row) => {
      const limit = Math.min(row.length, weights.length);
      let score = 0;
      for (let i = 0; i < limit; i += 1) {
        score += weights[i] * row[i];
      }
      return clamp(score, 0, 1);
    })
  );
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export async function scoreBatch(featureMatrix) {
  if (!featureMatrix.length) return new Float32Array();

  const session = await loadSession();
  if (!session) {
    return fallbackScores(featureMatrix);
  }

  const ort = await loadOrt();
  if (!ort) {
    return fallbackScores(featureMatrix);
  }

  const { data, shape } = ensure2DMatrix(featureMatrix);
  const feeds = {};
  const inputName = session.inputNames[0];
  feeds[inputName] = new ort.Tensor("float32", data, shape);

  try {
    const results = await session.run(feeds);
    const outputName = session.outputNames[0];
    const tensor = results[outputName];

    if (!tensor) {
      return fallbackScores(featureMatrix);
    }

    if (tensor.dims.length === 2 && tensor.dims[1] >= 2) {
      const { data: probs } = tensor;
      const scores = new Float32Array(tensor.dims[0]);
      for (let i = 0; i < tensor.dims[0]; i += 1) {
        scores[i] = probs[i * tensor.dims[1] + 1];
      }
      return scores;
    }

    if (tensor.data?.length === featureMatrix.length) {
      return Float32Array.from(tensor.data);
    }

    return fallbackScores(featureMatrix);
  } catch (error) {
    console.warn("⚠️ Error durante la inferencia ONNX. Fallback heurístico.", error.message);
    return fallbackScores(featureMatrix);
  }
}

async function loadWeights() {
  if (!weightsPromise) {
    weightsPromise = fs.readFile(MODEL_JSON_PATH, "utf-8")
      .then((raw) => JSON.parse(raw))
      .catch((error) => {
        console.warn("⚠️ No se pudo cargar model.json para el fallback logístico.", error.message);
        weightsPromise = null;
        return null;
      });
  }
  return weightsPromise;
}

async function fallbackScores(matrix) {
  if (!matrix.length) return new Float32Array();
  const logistic = await loadWeights();
  if (logistic?.weights?.length) {
    return Float32Array.from(matrix.map((row) => logisticPredict(row, logistic)));
  }
  return heuristicScores(matrix);
}

function logisticPredict(row, logistic) {
  const weights = logistic.weights;
  const bias = logistic.bias ?? 0;
  const limit = Math.min(row.length, weights.length);
  let score = bias;
  for (let i = 0; i < limit; i += 1) {
    score += weights[i] * row[i];
  }
  return 1 / (1 + Math.exp(-score));
}
