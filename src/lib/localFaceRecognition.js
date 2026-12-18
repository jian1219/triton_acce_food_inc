const HUMAN_VERSION = '3.3.6'
const HUMAN_SCRIPT_URL = `https://cdn.jsdelivr.net/npm/@vladmandic/human@${HUMAN_VERSION}/dist/human.js`
const HUMAN_MODEL_BASE_PATH = `https://cdn.jsdelivr.net/npm/@vladmandic/human@${HUMAN_VERSION}/models/`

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
        // Only what attendance needs: find the face, its head turn (mesh) and its template
        // (description). Iris, emotion and the rest are off: less to download, faster each frame.
        face: {
          enabled: true,
          detector: { enabled: true },
          mesh: { enabled: true },
          description: { enabled: true },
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
      await human.load()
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
  const result = await detectWithHuman(human, imageSource)
  return getFaceEmbedding(getSingleDetectedFace(result))
}

export async function readFaceCaptureSample(human, imageSource) {
  const result = await detectWithHuman(human, imageSource)
  const face = getSingleDetectedFace(result)
  const yaw = face.rotation?.angle?.yaw
  if (!Number.isFinite(yaw)) {
    throw new Error('The face model could not measure head direction. Look toward the camera and try again.')
  }
  return {
    embedding: getFaceEmbedding(face),
    yaw
  }
}

export async function readFaceBoundingBox(human, imageSource) {
  const result = await detectWithHuman(human, imageSource)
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
  const result = await detectWithHuman(human, imageSource)
  const faces = result.face ?? []
  if (faces.length !== 1) return { count: faces.length, box: null, embedding: null, yaw: null }
  const face = faces[0]
  const [x, y, width, height] = Array.from(face.boxRaw ?? [], Number)
  const box = [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0
    ? { x: Math.max(0, x), y: Math.max(0, y), width: Math.min(1, x + width) - Math.max(0, x), height: Math.min(1, y + height) - Math.max(0, y) }
    : null
  let embedding = null
  try {
    embedding = face.embedding?.length ? normalizeEmbedding(Array.from(face.embedding, Number)) : null
  } catch {
    embedding = null
  }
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

// Cosine scale, tuned on sample photos with Human's faceres model: different people mostly score
// 0.25-0.56, the same person 0.6-0.85. The margin keeps two look-alikes from being confused.
export const FACE_MATCH_MIN_SIMILARITY = 0.62
export const FACE_MATCH_MIN_MARGIN = 0.06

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

function getFaceEmbedding(face) {
  if (!face.embedding?.length) {
    throw new Error('The face model could not create a usable face template.')
  }
  return normalizeEmbedding(Array.from(face.embedding, Number))
}

// Human keeps the config passed to detect(), so every call states which parts it wants.
const FULL_DETECT = { face: { mesh: { enabled: true }, description: { enabled: true } } }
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
    return await human.detect(imageSource, config)
  } finally {
    releaseLock()
    if (faceDetectionLocks.get(human) === lock) faceDetectionLocks.delete(human)
  }
}
