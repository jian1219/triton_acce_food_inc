import { useCallback, useEffect, useRef, useState } from 'react'
import { combineFaceEmbeddings, loadLocalFaceRecognizer, readFaceFrame, readFacePresence } from '../../../lib/localFaceRecognition'

// Camera + on-device face model for the attendance tablet (front camera) and the Face Enroll phone
// app, which can switch to the back camera with setFacing('environment').
export function useFaceCamera({ facingMode = 'user' } = {}) {
  const videoRef = useRef(null)
  const facingRef = useRef(facingMode)
  const [facing, setFacingState] = useState(facingMode)
  const streamRef = useRef(null)
  const humanRef = useRef(null)
  // off | starting (asking for the camera) | model (camera on, face model still loading) | ready | error
  // | paused (app in the background, e.g. the tablet switched to the POS)
  const [state, setState] = useState({ status: 'off', error: '' })

  // Start downloading the face model at once, in parallel with the camera permission.
  useEffect(() => { loadLocalFaceRecognizer().catch(() => {}) }, [])

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setState({ status: 'off', error: '' })
  }, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState({ status: 'error', error: 'This browser cannot use the camera. Open the app in Chrome over HTTPS.' })
      return
    }
    setState({ status: 'starting', error: '' })
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // 4:3 at a modest size: enough for the face model, light to process, and less is cut off
        // when shown in the tall (portrait) camera panel.
        video: { facingMode: facingRef.current, width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
      }
      setState({ status: 'model', error: '' }) // show the picture while the model finishes
      humanRef.current = await loadLocalFaceRecognizer()
      setState({ status: 'ready', error: '' })
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      const denied = error?.name === 'NotAllowedError'
      setState({
        status: 'error',
        error: denied
          ? 'Camera permission was blocked. Allow the camera for this site in the browser settings, then tap Start camera.'
          : error instanceof Error ? error.message : 'The camera could not start.',
      })
    }
  }, [])

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), [])

  const statusRef = useRef(state.status)
  useEffect(() => { statusRef.current = state.status }, [state.status])

  // Shared tablet (POS): free the camera when the app goes to the background and turn it back on
  // the moment the app is opened again. The face model stays loaded, so it is ready right away.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((track) => track.stop())
          streamRef.current = null
          if (videoRef.current) videoRef.current.srcObject = null
          setState({ status: 'paused', error: '' })
        }
      } else if (['paused', 'off', 'error'].includes(statusRef.current)) {
        start()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [start])

  // Watchdog for all-day use: if the camera stops, freezes or failed to start, try again on its own.
  useEffect(() => {
    let lastTime = -1
    let frozenChecks = 0
    const timer = window.setInterval(() => {
      const status = statusRef.current
      if (document.hidden || status === 'starting' || status === 'model') return
      if (status === 'off' || status === 'error' || status === 'paused') {
        start()
        return
      }
      const video = videoRef.current
      const track = streamRef.current?.getVideoTracks()[0]
      const ended = !track || track.readyState === 'ended' || track.muted
      // A frozen picture: the video time stops moving while the camera claims to be on.
      frozenChecks = video && video.currentTime === lastTime ? frozenChecks + 1 : 0
      lastTime = video?.currentTime ?? -1
      if (ended || frozenChecks >= 2) {
        frozenChecks = 0
        streamRef.current?.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        start()
      } else if (video?.paused) {
        video.play().catch(() => {})
      }
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [start])

  const read = useCallback(async () => {
    const video = videoRef.current
    if (!humanRef.current || !video || video.readyState < 2) return null
    return readFaceFrame(humanRef.current, video)
  }, [])

  const readPresence = useCallback(async () => {
    const video = videoRef.current
    if (!humanRef.current || !video || video.readyState < 2) return null
    return readFacePresence(humanRef.current, video)
  }, [])

  // Switch between the front ('user') and back ('environment') camera.
  const setFacing = useCallback((mode) => {
    if (facingRef.current === mode) return
    facingRef.current = mode
    setFacingState(mode)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    start()
  }, [start])

  return { videoRef, humanRef, status: state.status, error: state.error, start, stop, read, readPresence, facing, setFacing }
}

const CENTER_MAX_YAW = 0.18
const SIDE_MIN_YAW = 0.2
const SIDE_MAX_YAW = 0.7
const STEP_TIMEOUT_MS = 12_000

export const ENROLL_STEPS = [
  { id: 'center1', label: 'Look straight at the camera', pose: 'center' },
  { id: 'left', label: 'Turn your head slightly to one side', pose: 'side' },
  { id: 'center2', label: 'Look straight again', pose: 'center' },
  { id: 'right', label: 'Now turn slightly to the other side', pose: 'other-side' },
  { id: 'center3', label: 'Look straight one last time', pose: 'center' },
]

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms))

// Guided capture: five steady poses (center, side, center, other side, center) averaged into one
// template. onProgress({ step, hint }) drives the on-screen guide. signal.aborted stops it.
export async function captureEnrollment(read, onProgress, signal) {
  const embeddings = []
  let firstSideYaw = null

  for (let index = 0; index < ENROLL_STEPS.length; index += 1) {
    const step = ENROLL_STEPS[index]
    const valid = (yaw) => {
      if (yaw === null) return false
      if (step.pose === 'center') return Math.abs(yaw) <= CENTER_MAX_YAW
      const side = Math.abs(yaw) >= SIDE_MIN_YAW && Math.abs(yaw) <= SIDE_MAX_YAW
      if (step.pose === 'side') return side
      return side && Math.sign(yaw) !== Math.sign(firstSideYaw)
    }
    const deadline = Date.now() + STEP_TIMEOUT_MS
    let steady = 0
    let previousYaw = null
    onProgress({ step: index, hint: step.label })

    for (;;) {
      if (signal?.aborted) throw new Error('Enrollment was cancelled.')
      if (Date.now() > deadline) {
        throw new Error('Could not confirm that position. Keep the whole face in the oval, move hair away from the eyes, and try again.')
      }
      const frame = await read()
      if (!frame || frame.count === 0) {
        steady = 0
        onProgress({ step: index, hint: 'No face found — step into the oval', box: null })
      } else if (frame.count > 1) {
        steady = 0
        onProgress({ step: index, hint: 'Only one person in front of the camera, please' })
      } else if (!frame.embedding) {
        steady = 0
        onProgress({ step: index, box: frame.box })
      } else if (valid(frame.yaw) && (previousYaw === null || Math.abs(frame.yaw - previousYaw) <= 0.12)) {
        steady += 1
        previousYaw = frame.yaw
        onProgress({ step: index, hint: steady >= 2 ? 'Got it' : 'Hold still…', box: frame.box })
        if (steady >= 2) {
          embeddings.push(frame.embedding)
          if (step.pose === 'side') firstSideYaw = frame.yaw
          break
        }
      } else {
        steady = 0
        previousYaw = null
        onProgress({ step: index, hint: step.label, box: frame.box })
      }
      await wait(220)
    }
    await wait(350)
  }

  return combineFaceEmbeddings(embeddings)
}
