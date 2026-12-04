import { Human } from '@vladmandic/human';

const humanConfig = {
  modelBasePath: '/human-models/',
  backend: 'webgl',
  async: true,
  debug: false,
  cacheSensitivity: 0,
  filter: { enabled: false },
  face: {
    enabled: true,
    detector: {
      enabled: true,
      rotation: true,
      maxDetected: 3,
      minConfidence: 0.45,
      return: false,
    },
    mesh: { enabled: true },
    description: { enabled: true },
    iris: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: false },
    liveness: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
};

let humanInstance = null;
let loadPromise = null;
let isReady = false;

export const getHumanInstance = () => {
  if (!humanInstance) {
    humanInstance = new Human(humanConfig);
  }
  return humanInstance;
};

export const isHumanReady = () => isReady;

/**
 * Memuat seluruh model Human (BlazeFace, FaceMesh, FaceRes) dari /human-models/
 * secara singleton agar tidak dimuat berulang.
 */
export const ensureHumanLoaded = async (onProgress) => {
  if (isReady) {
    if (onProgress) onProgress(100, 'Sistem siap digunakan.');
    return getHumanInstance();
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const human = getHumanInstance();

    if (onProgress) onProgress(25, 'Memuat pendeteksi wajah (BlazeFace)...');
    try {
      await human.load();
    } catch (webglErr) {
      console.warn('Backend WebGL gagal, beralih ke WASM:', webglErr);
      human.config.backend = 'wasm';
      await human.load();
    }

    if (onProgress) onProgress(75, 'Menyiapkan pemetaan 3D & pengenal identitas (FaceRes)...');
    await human.warmup();

    isReady = true;
    if (onProgress) onProgress(100, 'Sistem siap digunakan.');
    return human;
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
};

/**
 * Menjalankan deteksi wajah pada elemen <video> atau <img>
 * dan mengembalikan daftar wajah berformat seragam untuk overlay & matching.
 */
export const detectFacesWithHuman = async (sourceEl) => {
  const human = await ensureHumanLoaded();
  const result = await human.detect(sourceEl);
  const faces = Array.isArray(result?.face) ? result.face : [];

  return faces
    .filter((f) => Array.isArray(f.box) && Array.isArray(f.embedding) && f.embedding.length > 0)
    .map((f) => ({
      box: {
        x: f.box[0],
        y: f.box[1],
        width: f.box[2],
        height: f.box[3],
      },
      descriptor: new Float32Array(f.embedding),
      score: f.faceScore || f.boxScore || 0,
    }));
};

const SIMILARITY_THRESHOLD = 0.48;
const AMBIGUITY_MARGIN = 0.04;

/**
 * Mencocokkan embedding wajah (1024D) dengan daftar kerabat di localStorage
 * menggunakan similarity score Human + ambiguity margin check agar oklusi tidak salah tebak.
 */
export const findBestHumanMatch = (queryDescriptor, knownFaces) => {
  if (!queryDescriptor || !knownFaces || knownFaces.length === 0) return null;

  const human = getHumanInstance();
  let bestPerson = null;
  let bestSimilarity = -1;
  let secondBestSimilarity = -1;

  for (const person of knownFaces) {
    if (!person.descriptorFloat || person.descriptorFloat.length !== queryDescriptor.length) {
      continue;
    }
    const sim = human.match.similarity(queryDescriptor, person.descriptorFloat);
    if (sim > bestSimilarity) {
      secondBestSimilarity = bestSimilarity;
      bestSimilarity = sim;
      bestPerson = person;
    } else if (sim > secondBestSimilarity) {
      secondBestSimilarity = sim;
    }
  }

  if (!bestPerson || bestSimilarity < SIMILARITY_THRESHOLD) {
    return null;
  }

  // Jika dua kandidat punya kemiripan yang terlalu mepet (mis. saat oklusi), tolak daripada salah tebak
  if (
    secondBestSimilarity >= 0 &&
    bestSimilarity < 0.65 &&
    bestSimilarity - secondBestSimilarity < AMBIGUITY_MARGIN
  ) {
    return null;
  }

  return {
    ...bestPerson,
    similarity: bestSimilarity,
  };
};
