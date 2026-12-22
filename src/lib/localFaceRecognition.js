import { SFACE_DIMENSION, loadSface, sfaceEmbedding } from './sfaceEmbedding'

const HUMAN_VERSION = '3.3.6'
const HUMAN_SCRIPT_URL = `https://cdn.jsdelivr.net/npm/@vladmandic/human@${HUMAN_VERSION}/dist/human.js`
const HUMAN_MODEL_BASE_PATH = `https://cdn.jsdelivr.net/npm/@vladmandic/human@${HUMAN_VERSION}/models/`

// Templates come from SFace (128 numbers). Templates made before the switch (Human's own
// 1024-number descriptor) cannot be compared with them and are skipped until re-enrolled.
export const FACE_TEMPLATE_DIMENSION = SFACE_DIMENSION

let humanPromise
const faceDetectionLocks = new WeakMap()

function getHumanConstructor() {
  const humanGlobal = window.Human
  if (typeof humanGlobal === 'function') return humanGlobal
  if (typeof humanGlobal?.Human === 'function') return humanGlobal.Human
  if (typeof humanGlobal?.default === 'function') return humanGlobal.default
  return null
}

function loadHumanScript() {
  const loadedConstructor = getHumanConstructor()
  if (loadedConstructor) return Promise.resolve(loadedConstructor)

  return new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[data-human-face-model]')
    if (existingScript) {
      if (existingScript.dataset.humanFaceLoaded === 'true') {
        reject(new Error('The face model script loaded, but its constructor is unavailable. Refresh the page and try again.'))
        return
      }
      existingScript.addEventListener('load', () => {
        const Human = getHumanConstructor()
        if (Human) resolve(Human)
        else reject(new Error('The face model script loaded, but its constructor is unavailable.'))
      }, { once: true })
      existingScript.addEventListener('error', () => {
        existingScript.remove()
        reject(new Error('Could not download the local face model library.'))
      }, { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = HUMAN_SCRIPT_URL
    script.async = true
    script.crossOrigin = 'anonymous'
    script.referrerPolicy = 'no-referrer'
    script.dataset.humanFaceModel = 'true'
    script.onload = () => {
      const Human = getHumanConstructor()
      if (!Human) {
        reject(new Error('The face model script loaded, but its constructor is unavailable. Check the tablet internet connection and reload the page.'))
        script.remove()
        return
      }
      script.dataset.humanFaceLoaded = 'true'
      resolve(Human)
    }
    script.onerror = () => {
      script.remove()
      reject(new Error('Could not download the local face model library.'))
    }
    document.head.appendChild(script)
  })
}

export function loadLocalFaceRecognizer() {
  if (!humanPromise) {
    humanPromise = loadHumanScript().then(async (Human) => {
      const human = new Human({
        modelBasePath: HUMAN_MODEL_BASE_PATH,
        // Only what attendance needs: find the face and its landmarks / head turn (mesh). The
        // template itself comes from SFace (sfaceEmbedding.js), so Human's description is off.
        face: {
          enabled: true,
          detector: { enabled: true },
          mesh: { enabled: true },
          description: { enabled: false },
          iris: { enabled: false },
          emotion: { enabled: false },
          antispoof: { enabled: false },
          liveness: { enabled: false },
          attention: { enabled: false }
        },
        body: { enabled: false },
        hand: { enabled: false },
        object: { enabled: false },
        gesture: { enabled: false },
        segmentation: { enabled: false },
        // No image adjustments: skips an extra GPU pass on every frame.
        filter: { enabled: false }
      })
      // Both models download at the same time.
      await Promise.all([human.load(), loadSface()])
      // The first detection compiles the GPU programs (slow); do it now instead of on the first scan.
      await human.warmup().catch(() => {})
      return human
    }).catch((error) => {
      humanPromise = null
      throw error
    })
  }
  return humanPromise
}

export async function readFaceEmbedding(human, imageSource) {
  const { result, embedding } = await detectWithHuman(human, imageSource)
  getSingleDetectedFace(result)
  return getFaceEmbedding(embedding)
}

export async function readFaceCaptureSample(human, imageSource) {
  const { result, embedding } = await detectWithHuman(human, imageSource)
  const face = getSingleDetectedFace(result)
  const yaw = face.rotation?.angle?.yaw
  if (!Number.isFinite(yaw)) {
    throw new Error('The face model could not measure head direction. Look toward the camera and try again.')
  }
  return {
    embedding: getFaceEmbedding(embedding),
    yaw
  }
}

export async function readFaceBoundingBox(human, imageSource) {
  const result = await detectWithHuman(human, imageSource, PRESENCE_DETECT)
  if (result.face.length !== 1) return null

  const coordinates = Array.from(result.face[0].boxRaw ?? [], (value) => Number(value))
  if (coordinates.length !== 4 || coordinates.some((value) => !Number.isFinite(value))) {
    return null
  }

  const [x, y, width, height] = coordinates
  const left = Math.max(0, x)
  const top = Math.max(0, y)
  const right = Math.min(1, x + width)
  const bottom = Math.min(1, y + height)
  if (right <= left || bottom <= top) return null

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top
  }
}

// One camera frame: how many faces, and for a single face its box (0..1), head turn and template.
// Used by the hands-free kiosk so one detection gives both the overlay and the match.
export async function readFaceFrame(human, imageSource) {
  const { result, embedding } = await detectWithHuman(human, imageSource)
  const faces = result.face ?? []
  if (faces.length !== 1) return { count: faces.length, box: null, embedding: null, yaw: null }
  const face = faces[0]
  const [x, y, width, height] = Array.from(face.boxRaw ?? [], Number)
  const box = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
    ? { x: Math.max(0, x), y: Math.max(0, y), width: Math.min(1, x + width) - Math.max(0, x), height: Math.min(1, y + height) - Math.max(0, y) }
    : null
  const yaw = face.rotation?.angle?.yaw
  return { count: 1, box, embedding, yaw: Number.isFinite(yaw) ? yaw : null, score: face.faceScore ?? face.score ?? null }
}

export function combineFaceEmbeddings(embeddings) {
  if (!embeddings.length) throw new Error('Capture the employee face before enrolling.')
  const dimension = embeddings[0].length
  if (!dimension || embeddings.some((embedding) => embedding.length !== dimension)) {
    throw new Error('The face captures did not produce matching templates. Please capture them again.')
  }

  const average = Array.from({ length: dimension }, (_, index) =>
    embeddings.reduce((sum, embedding) => sum + embedding[index], 0) / embeddings.length
  )
  return normalizeEmbedding(average)
}

// Cosine similarity of two face templates (1 = same direction). Templates are stored normalized
// (length 1), but both sides are normalized here anyway so older or raw templates compare fairly.
// Not human.match.similarity: its default scale expects Human's raw descriptors, and on
// normalized ones it always returns 1, so every employee looked identical.
export function faceSimilarity(left, right) {
  let dot = 0
  let leftSquared = 0
  let rightSquared = 0
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index]
    leftSquared += left[index] * left[index]
    rightSquared += right[index] * right[index]
  }
  if (!leftSquared || !rightSquared) return 0
  return dot / Math.sqrt(leftSquared * rightSquared)
}

// Every employee with their best similarity to this face, most similar first.
// (human is kept in the signature for the callers; matching no longer needs it.)
export function rankFaceMatches(human, embedding, templates) {
  const similarityByEmployee = new Map()
  templates
    .filter((template) => template.embedding?.length === embedding.length)
    .forEach((template) => {
      const similarity = faceSimilarity(embedding, template.embedding)
      const currentSimilarity = similarityByEmployee.get(template.employee_code)
      if (currentSimilarity === undefined || similarity > currentSimilarity) {
        similarityByEmployee.set(template.employee_code, similarity)
      }
    })

  return Array.from(similarityByEmployee, ([employeeCode, similarity]) => ({
    employeeCode,
    similarity
  })).sort((left, right) => right.similarity - left.similarity)
}

// Cosine scale for SFace, tuned on sample photos (different shoots, expressions and angles):
// different people mostly score -0.05 to 0.3 (rarely above 0.4), the same person 0.35 to 0.85.
// The margin keeps two look-alikes from being confused. In a branch-sized simulation this
// recognised ~91% of photos taken on a different day and never picked the wrong person; the
// tablet also needs the same answer on 3 frames in a row.
export const FACE_MATCH_MIN_SIMILARITY = 0.45
export const FACE_MATCH_MIN_MARGIN = 0.08

export function findFaceMatch(human, embedding, templates) {
  const matches = rankFaceMatches(human, embedding, templates)
  const best = matches[0]
  const runnerUp = matches[1]
  if (
    !best
    || !Number.isFinite(best.similarity)
    || best.similarity < FACE_MATCH_MIN_SIMILARITY
    || (runnerUp && best.similarity - runnerUp.similarity < FACE_MATCH_MIN_MARGIN)
  ) {
    return null
  }
  // margin: how far ahead of the next most similar employee (1 when only one employee matched)
  return { ...best, margin: runnerUp ? best.similarity - runnerUp.similarity : 1 }
}

// One live camera frame is noisier than the average of several (blur, blinks, small turns), so
// each frame only has to point at the same person with this looser bar. The strict rule above
// (findFaceMatch) still decides on the averaged face before anything is recorded, so a wrong
// person is kept out just as before; this only stops good matches from restarting over one
// weak frame.
export const FACE_FRAME_MIN_SIMILARITY = 0.38
export const FACE_FRAME_MIN_MARGIN = 0.03

export function findFrameCandidate(human, embedding, templates) {
  const matches = rankFaceMatches(human, embedding, templates)
  const best = matches[0]
  const runnerUp = matches[1]
  if (
    !best
    || !Number.isFinite(best.similarity)
    || best.similarity < FACE_FRAME_MIN_SIMILARITY
    || (runnerUp && best.similarity - runnerUp.similarity < FACE_FRAME_MIN_MARGIN)
  ) {
    return null
  }
  return { ...best, margin: runnerUp ? best.similarity - runnerUp.similarity : 1 }
}

function normalizeEmbedding(embedding) {
  if (embedding.some((value) => !Number.isFinite(value))) {
    throw new Error('The face model returned an invalid template.')
  }
  const magnitude = Math.sqrt(embedding.reduce((sum, value) => sum + value * value, 0))
  if (magnitude === 0) throw new Error('The face model returned an empty template.')
  return embedding.map((value) => value / magnitude)
}

function getSingleDetectedFace(result) {
  if (result.face.length !== 1) {
    throw new Error(result.face.length === 0
      ? 'No face was detected. Center the employee in the camera and try again.'
      : 'More than one face was detected. Make sure only the employee is in view.')
  }
  return result.face[0]
}

function getFaceEmbedding(embedding) {
  if (!embedding?.length) {
    throw new Error('The face model could not create a usable face template.')
  }
  return normalizeEmbedding(embedding)
}

// Human keeps the config passed to detect(), so every call states which parts it wants.
const FULL_DETECT = { face: { mesh: { enabled: true }, description: { enabled: false } } }
const PRESENCE_DETECT = { face: { mesh: { enabled: false }, description: { enabled: false } } }

// Fast check (face finder only, no mesh or template): is there a face, and where. Used for the
// live box and to decide when the full (heavier) read is worth running.
export async function readFacePresence(human, imageSource) {
  const result = await detectWithHuman(human, imageSource, PRESENCE_DETECT)
  const faces = result.face ?? []
  if (faces.length !== 1) return { count: faces.length, box: null, embedding: null, yaw: null }
  const [x, y, width, height] = Array.from(faces[0].boxRaw ?? [], Number)
  const box = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
    ? { x: Math.max(0, x), y: Math.max(0, y), width: Math.min(1, x + width) - Math.max(0, x), height: Math.min(1, y + height) - Math.max(0, y) }
    : null
  return { count: 1, box, embedding: null, yaw: null }
}

// A still copy of the frame: the landmarks and the pixels used for the template must come from
// the same moment (a live video moves on while the model runs).
let frameCanvas
function snapshot(source) {
  const width = source.videoWidth || source.naturalWidth || source.width
  const height = source.videoHeight || source.naturalHeight || source.height
  if (!width || !height) return source
  frameCanvas ??= document.createElement('canvas')
  if (frameCanvas.width !== width) frameCanvas.width = width
  if (frameCanvas.height !== height) frameCanvas.height = height
  frameCanvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, width, height)
  return frameCanvas
}

// Full read: { result, embedding } — embedding is the SFace template when exactly one face is seen.
// The presence config returns Human's result only.
async function detectWithHuman(human, imageSource, config = FULL_DETECT) {
  while (faceDetectionLocks.has(human)) {
    await faceDetectionLocks.get(human)
  }

  let releaseLock
  const lock = new Promise((resolve) => {
    releaseLock = resolve
  })
  faceDetectionLocks.set(human, lock)

  try {
    if (config !== FULL_DETECT) return await human.detect(imageSource, config)
    const frame = snapshot(imageSource)
    const result = await human.detect(frame, config)
    const embedding = result.face?.length === 1 ? await sfaceEmbedding(frame, result.face[0].mesh) : null
    return { result, embedding }
  } finally {
    releaseLock()
    if (faceDetectionLocks.get(human) === lock) faceDetectionLocks.delete(human)
  }
}
