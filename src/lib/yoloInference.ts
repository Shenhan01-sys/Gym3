import * as ort from 'onnxruntime-web'

// YOLO11 model configuration
const MODEL_PATH = '/models/yolo11n-pose.onnx'
const INPUT_SIZE = 640
const CONF_THRESHOLD = 0.5

// COCO Keypoint indices (17 keypoints)
export const KEYPOINT_INDICES = {
    NOSE: 0,
    LEFT_EYE: 1,
    RIGHT_EYE: 2,
    LEFT_EAR: 3,
    RIGHT_EAR: 4,
    LEFT_SHOULDER: 5,
    RIGHT_SHOULDER: 6,
    LEFT_ELBOW: 7,
    RIGHT_ELBOW: 8,
    LEFT_WRIST: 9,
    RIGHT_WRIST: 10,
    LEFT_HIP: 11,
    RIGHT_HIP: 12,
    LEFT_KNEE: 13,
    RIGHT_KNEE: 14,
    LEFT_ANKLE: 15,
    RIGHT_ANKLE: 16
}

export interface Keypoint {
    x: number
    y: number
    confidence: number
}

export interface PoseResult {
    keypoints: Keypoint[]
    score: number
}

let session: ort.InferenceSession | null = null

/**
 * Load YOLO11n-pose ONNX model
 */
export async function loadYOLOModel(): Promise<void> {
    try {
        console.log('🔄 Loading YOLO11n-pose model...')

        // Configure ONNX Runtime for browser with explicit WASM paths
        // @ts-ignore - onnxruntime-web types don't support object format but it works at runtime
        ort.env.wasm.wasmPaths = {
            'ort-wasm-simd-threaded.wasm': '/onnx-wasm/ort-wasm-simd-threaded.wasm',
            'ort-wasm-simd.wasm': '/onnx-wasm/ort-wasm-simd.wasm',
            'ort-wasm.wasm': '/onnx-wasm/ort-wasm.wasm',
            'ort-wasm-threaded.wasm': '/onnx-wasm/ort-wasm-threaded.wasm'
        } as any
        ort.env.wasm.numThreads = 4

        session = await ort.InferenceSession.create(MODEL_PATH, {
            executionProviders: ['wasm'],
            graphOptimizationLevel: 'all'
        })

        console.log('✅ YOLO model loaded successfully!')
    } catch (error) {
        console.error('❌ Failed to load YOLO model:', error)
        throw error
    }
}

/**
 * Preprocess video frame for YOLO input
 */
function preprocessFrame(video: HTMLVideoElement): Float32Array {
    const canvas = document.createElement('canvas')
    canvas.width = INPUT_SIZE
    canvas.height = INPUT_SIZE
    const ctx = canvas.getContext('2d')!

    // Draw and resize video frame
    ctx.drawImage(video, 0, 0, INPUT_SIZE, INPUT_SIZE)

    const imageData = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE)
    const pixels = imageData.data

    // Convert to CHW format (Channel-Height-Width) and normalize [0, 1]
    const input = new Float32Array(3 * INPUT_SIZE * INPUT_SIZE)
    for (let i = 0; i < pixels.length; i += 4) {
        const pixelIndex = i / 4
        const y = Math.floor(pixelIndex / INPUT_SIZE)
        const x = pixelIndex % INPUT_SIZE

        // R, G, B channels normalized to [0, 1]
        input[y * INPUT_SIZE + x] = pixels[i] / 255               // R channel
        input[INPUT_SIZE * INPUT_SIZE + y * INPUT_SIZE + x] = pixels[i + 1] / 255  // G channel
        input[2 * INPUT_SIZE * INPUT_SIZE + y * INPUT_SIZE + x] = pixels[i + 2] / 255  // B channel
    }

    return input
}

/**
 * Post-process YOLO output to extract keypoints
 */
function postprocessOutput(output: ort.Tensor, originalWidth: number, originalHeight: number): PoseResult | null {
    const data = output.data as Float32Array
    const shape = output.dims // [batch, 56, 8400] for yolo11n-pose

    // Find detection with highest score
    let maxScore = 0
    let maxIndex = 0

    for (let i = 0; i < shape[2]; i++) {
        const score = data[4 * shape[2] + i] // confidence score at index 4
        if (score > maxScore && score > CONF_THRESHOLD) {
            maxScore = score
            maxIndex = i
        }
    }

    if (maxScore === 0) return null

    // Extract keypoints (17 keypoints × 3 values: x, y, confidence)
    const keypoints: Keypoint[] = []
    const scaleX = originalWidth / INPUT_SIZE
    const scaleY = originalHeight / INPUT_SIZE

    for (let k = 0; k < 17; k++) {
        const baseIndex = (5 + k * 3) * shape[2] + maxIndex
        const x = data[baseIndex] * scaleX
        const y = data[baseIndex + shape[2]] * scaleY
        const confidence = data[baseIndex + 2 * shape[2]]

        keypoints.push({ x, y, confidence })
    }

    return {
        keypoints,
        score: maxScore
    }
}

/**
 * Run YOLO inference on video frame
 */
export async function detectPoseYOLO(video: HTMLVideoElement): Promise<PoseResult | null> {
    if (!session) {
        throw new Error('Model not loaded. Call loadYOLOModel() first.')
    }

    try {
        // Preprocess frame
        const inputTensor = new ort.Tensor('float32', preprocessFrame(video), [1, 3, INPUT_SIZE, INPUT_SIZE])

        // Run inference
        const results = await session.run({ images: inputTensor })

        // Get output tensor (adjust key based on your ONNX model's output name)
        const output = results[Object.keys(results)[0]]

        // Post-process
        return postprocessOutput(output, video.videoWidth, video.videoHeight)
    } catch (error) {
        console.error('Inference error:', error)
        return null
    }
}
