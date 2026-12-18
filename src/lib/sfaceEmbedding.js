// Face templates with SFace (OpenCV Zoo, Apache-2.0; a MobileFaceNet trained with the SFace loss,
// 99.4% on LFW), run in the browser with ONNX Runtime Web. Human still finds the face and its
// landmarks; this file lines the face up the standard way (5 points onto a 112x112 crop) and turns
// it into a 128-number template. Much better at telling similar-looking people apart than Human's
// own descriptor.

const ORT_VERSION = '1.31.1'
const ORT_WASM_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`
export const SFACE_MODEL_URL = '/models/face_recognition_sface_2021dec.onnx'
export const SFACE_DIMENSION = 128

// Where the 5 points sit in the 112x112 crop SFace (and ArcFace) was trained on:
// eye on the image's left, other eye, nose tip, left mouth corner, right mouth corner.
const TEMPLATE_POINTS = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
]
const SIZE = 112

// Face-mesh (468-point) indexes used to find the 5 points.
const EYE_A = [33, 133, 159, 145] // the eye that appears on the image's left
const EYE_B = [362, 263, 386, 374]
const NOSE_TIP = 1
const MOUTH_A = 61
const MOUTH_B = 291

let sessionPromise
let ort

export function loadSface() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      ort = await import('onnxruntime-web/wasm')
      ort.env.wasm.wasmPaths = ORT_WASM_BASE
      // Threads need cross-origin isolation, which this site does not have.
      ort.env.wasm.numThreads = 1
      ort.env.logLevel = 'error'
      const session = await ort.InferenceSession.create(SFACE_MODEL_URL, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 })
      // First run sets everything up; do it now instead of on the first scan.
      const warm = new ort.Tensor('float32', new Float32Array(3 * SIZE * SIZE), [1, 3, SIZE, SIZE])
      await session.run({ [session.inputNames[0]]: warm })
      return session
    })().catch((error) => {
      sessionPromise = null
      throw new Error(`Could not load the face recognition model. Check the internet connection and reload. (${error?.message ?? error})`)
    })
  }
  return sessionPromise
}

const mean = (points) => [
  points.reduce((sum, p) => sum + p[0], 0) / points.length,
  points.reduce((sum, p) => sum + p[1], 0) / points.length,
]

// The 5 landmarks in source-image pixels, from Human's face mesh. null when the mesh is missing.
export function fivePointsFromMesh(mesh) {
  if (!Array.isArray(mesh) || mesh.length < 468) return null
  const at = (index) => [Number(mesh[index][0]), Number(mesh[index][1])]
  const points = [
    mean(EYE_A.map(at)),
    mean(EYE_B.map(at)),
    at(NOSE_TIP),
    at(MOUTH_A),
    at(MOUTH_B),
  ]
  return points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) ? points : null
}

// Best rotation + scale + shift that moves the 5 points onto the template (least squares).
// Returns [a, b, c, d, e, f] for canvas setTransform: x' = a*x + c*y + e, y' = b*x + d*y + f.
export function similarityTransform(source, target = TEMPLATE_POINTS) {
  const [sx, sy] = mean(source)
  const [tx, ty] = mean(target)
  let dot = 0
  let cross = 0
  let spread = 0
  for (let index = 0; index < source.length; index += 1) {
    const x = source[index][0] - sx
    const y = source[index][1] - sy
    const u = target[index][0] - tx
    const v = target[index][1] - ty
    dot += x * u + y * v
    cross += x * v - y * u
    spread += x * x + y * y
  }
  if (!spread) return null
  const p = dot / spread // scale * cos(angle)
  const q = cross / spread // scale * sin(angle)
  return [p, q, -q, p, tx - (p * sx - q * sy), ty - (q * sx + p * sy)]
}

let cropCanvas
function alignedCrop(source, points) {
  const transform = similarityTransform(points)
  if (!transform) return null
  cropCanvas ??= document.createElement('canvas')
  cropCanvas.width = SIZE
  cropCanvas.height = SIZE
  const context = cropCanvas.getContext('2d', { willReadFrequently: true })
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.fillStyle = '#000'
  context.fillRect(0, 0, SIZE, SIZE)
  context.setTransform(...transform)
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0)
  context.setTransform(1, 0, 0, 1, 0, 0)
  return context.getImageData(0, 0, SIZE, SIZE).data
}

// For checking the alignment by eye (tests): the last aligned crop as a data URL.
export const lastAlignedCrop = () => cropCanvas?.toDataURL('image/png') ?? null

// The face in `source` (a canvas or image at the size Human saw) as a normalized 128-number template.
export async function sfaceEmbedding(source, mesh) {
  const points = fivePointsFromMesh(mesh)
  if (!points) return null
  const session = await loadSface()
  const pixels = alignedCrop(source, points)
  if (!pixels) return null
  // SFace input: 1x3x112x112, RGB, 0..255 (OpenCV's blobFromImage with swapRB, no scaling).
  const plane = SIZE * SIZE
  const input = new Float32Array(3 * plane)
  for (let index = 0; index < plane; index += 1) {
    input[index] = pixels[index * 4]
    input[plane + index] = pixels[index * 4 + 1]
    input[2 * plane + index] = pixels[index * 4 + 2]
  }
  const output = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
  const values = Array.from(output[session.outputNames[0]].data, Number)
  const magnitude = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0))
  if (!magnitude || values.some((value) => !Number.isFinite(value))) return null
  return values.map((value) => value / magnitude)
}
