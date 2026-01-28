import * as tf from '@tensorflow/tfjs';
import '@tensorflow/tfjs-backend-webgl';

// COCO Keypoint indices for YOLO pose models (17 keypoints)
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
};

// Keypoint connections for skeleton drawing (COCO format)
export const POSE_CONNECTIONS = [
    [0, 1], [0, 2], [1, 3], [2, 4], // Head
    [5, 6], [5, 7], [7, 9], [6, 8], [8, 10], // Arms
    [5, 11], [6, 12], [11, 12], // Torso
    [11, 13], [13, 15], [12, 14], [14, 16] // Legs
];

export interface Keypoint {
    x: number;
    y: number;
    score: number;
    name?: string;
}

export interface PoseResult {
    keypoints: Keypoint[];
    score: number;
}

let model: tf.GraphModel | null = null;

/**
 * Load YOLO26n pose detection model (TensorFlow.js format)
 */
export async function loadYOLO26nModel(): Promise<void> {
    try {
        console.log('[YOLO26n] Loading TensorFlow.js model...');

        // Set backend to WebGL for better performance
        await tf.setBackend('webgl');
        await tf.ready();

        console.log('[YOLO26n] TensorFlow.js backend:', tf.getBackend());

        // Load the model from public/models/yolo26n_web_model/
        const modelPath = '/models/yolo26n_web_model/model.json';
        model = await tf.loadGraphModel(modelPath);

        console.log('[YOLO26n] Model loaded successfully');
        console.log('[YOLO26n] Model inputs:', model.inputs.map(i => ({ name: i.name, shape: i.shape })));
        console.log('[YOLO26n] Model outputs:', model.outputs.map(o => ({ name: o.name, shape: o.shape })));

        // Warmup inference
        const dummyInput = tf.zeros([1, 640, 640, 3]);
        const warmupResult = model.predict(dummyInput);
        if (Array.isArray(warmupResult)) {
            warmupResult.forEach(tensor => tensor.dispose());
        } else {
            (warmupResult as tf.Tensor).dispose();
        }
        dummyInput.dispose();

        console.log('[YOLO26n] Model warmup complete');
    } catch (error) {
        console.error('[YOLO26n] Failed to load model:', error);
        throw error;
    }
}

/**
 * Preprocess video frame for YOLO26n inference
 */
function preprocessFrame(videoElement: HTMLVideoElement): tf.Tensor {
    return tf.tidy(() => {
        // Capture frame from video
        const imageTensor = tf.browser.fromPixels(videoElement);

        // Resize to 640x640 (YOLO26n input size)
        const resized = tf.image.resizeBilinear(imageTensor, [640, 640]);

        // Normalize to [0, 1]
        const normalized = resized.div(255.0);

        // Add batch dimension [1, 640, 640, 3]
        const batched = normalized.expandDims(0);

        return batched;
    });
}

/**
 * Post-process YOLO26n output to extract pose keypoints
 */
function postprocessOutput(
    output: tf.Tensor,
    videoWidth: number,
    videoHeight: number,
    confidenceThreshold: number = 0.5
): PoseResult | null {
    // YOLO pose output format: [1, 56, 8400]
    // 56 = 4 (bbox) + 1 (obj conf) + 51 (17 keypoints * 3 [x, y, conf])
    // 8400 = number of anchor points

    // Extract data synchronously (arraySync blocks but is necessary)
    const outputData = output.arraySync() as number[][][];
    const predictions = outputData[0]; // Shape: [56, 8400]

    let bestScore = 0;
    let bestPrediction: number[] | null = null;

    // Find the detection with highest confidence
    for (let i = 0; i < predictions[0].length; i++) {
        const objectness = predictions[4][i]; // Object confidence score

        if (objectness > confidenceThreshold && objectness > bestScore) {
            bestScore = objectness;
            bestPrediction = predictions.map(row => row[i]);
        }
    }

    if (!bestPrediction) {
        return null;
    }

    // Extract keypoints (starting from index 5)
    const keypoints: Keypoint[] = [];
    const scaleX = videoWidth / 640;
    const scaleY = videoHeight / 640;

    for (let i = 0; i < 17; i++) {
        const baseIdx = 5 + (i * 3);
        const x = bestPrediction[baseIdx] * scaleX;
        const y = bestPrediction[baseIdx + 1] * scaleY;
        const score = bestPrediction[baseIdx + 2];

        keypoints.push({ x, y, score });
    }

    return {
        keypoints,
        score: bestScore
    };
}

/**
 * Detect pose from video frame using YOLO26n
 */
export async function detectPoseYOLO26n(
    videoElement: HTMLVideoElement,
    confidenceThreshold: number = 0.5
): Promise<PoseResult | null> {
    if (!model) {
        console.warn('[YOLO26n] Model not loaded. Call loadYOLO26nModel() first.');
        return null;
    }

    try {
        // Preprocess frame
        const inputTensor = preprocessFrame(videoElement);

        // Run inference
        const output = model.predict(inputTensor) as tf.Tensor;

        // Post-process to get keypoints
        const result = postprocessOutput(
            output,
            videoElement.videoWidth,
            videoElement.videoHeight,
            confidenceThreshold
        );

        // Cleanup tensors
        inputTensor.dispose();
        output.dispose();

        return result;
    } catch (error) {
        console.error('[YOLO26n] Pose detection error:', error);
        return null;
    }
}

/**
 * Dispose the model and free memory
 */
export function disposeYOLO26nModel(): void {
    if (model) {
        model.dispose();
        model = null;
        console.log('[YOLO26n] Model disposed');
    }
}
