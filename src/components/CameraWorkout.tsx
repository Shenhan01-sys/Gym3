import { useEffect, useRef, useState, useCallback } from 'react'
import { loadYOLO26nModel, detectPoseYOLO26n, type PoseResult, type Keypoint, KEYPOINT_INDICES } from '@/lib/yolo26nInference'
import { VirtualCoach, CoachState } from './VirtualCoach'
import { motion } from 'framer-motion'
import { Camera, CameraOff } from 'lucide-react'

export type ExerciseType = 'squats' | 'pushups' | 'planks' | 'generic'

interface CameraWorkoutProps {
    exerciseType: ExerciseType
    onWorkoutComplete: (data: { reps: number; accuracy: number; duration: number }) => void
}

// Helper: Calculate angle between 3 points
function calculateAngle(a: Keypoint, b: Keypoint, c: Keypoint): number {
    const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x)
    let angle = Math.abs(radians * 180.0 / Math.PI)
    if (angle > 180.0) {
        angle = 360 - angle
    }
    return angle
}

// YOLO skeleton connections (COCO format)
const SKELETON_CONNECTIONS = [
    [KEYPOINT_INDICES.NOSE, KEYPOINT_INDICES.LEFT_EYE],
    [KEYPOINT_INDICES.NOSE, KEYPOINT_INDICES.RIGHT_EYE],
    [KEYPOINT_INDICES.LEFT_EYE, KEYPOINT_INDICES.LEFT_EAR],
    [KEYPOINT_INDICES.RIGHT_EYE, KEYPOINT_INDICES.RIGHT_EAR],
    [KEYPOINT_INDICES.LEFT_SHOULDER, KEYPOINT_INDICES.RIGHT_SHOULDER],
    [KEYPOINT_INDICES.LEFT_SHOULDER, KEYPOINT_INDICES.LEFT_ELBOW],
    [KEYPOINT_INDICES.RIGHT_SHOULDER, KEYPOINT_INDICES.RIGHT_ELBOW],
    [KEYPOINT_INDICES.LEFT_ELBOW, KEYPOINT_INDICES.LEFT_WRIST],
    [KEYPOINT_INDICES.RIGHT_ELBOW, KEYPOINT_INDICES.RIGHT_WRIST],
    [KEYPOINT_INDICES.LEFT_SHOULDER, KEYPOINT_INDICES.LEFT_HIP],
    [KEYPOINT_INDICES.RIGHT_SHOULDER, KEYPOINT_INDICES.RIGHT_HIP],
    [KEYPOINT_INDICES.LEFT_HIP, KEYPOINT_INDICES.RIGHT_HIP],
    [KEYPOINT_INDICES.LEFT_HIP, KEYPOINT_INDICES.LEFT_KNEE],
    [KEYPOINT_INDICES.RIGHT_HIP, KEYPOINT_INDICES.RIGHT_KNEE],
    [KEYPOINT_INDICES.LEFT_KNEE, KEYPOINT_INDICES.LEFT_ANKLE],
    [KEYPOINT_INDICES.RIGHT_KNEE, KEYPOINT_INDICES.RIGHT_ANKLE]
]

export function CameraWorkout({ exerciseType, onWorkoutComplete }: CameraWorkoutProps) {
    const videoRef = useRef<HTMLVideoElement>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const animationFrameRef = useRef<number | null>(null)
    const streamRef = useRef<MediaStream | null>(null)

    const [isModelLoading, setIsModelLoading] = useState(true)
    const [hasPermission, setHasPermission] = useState(false)
    const [repCount, setRepCount] = useState(0)
    const [coachState, setCoachState] = useState<CoachState>('idle')
    const [currentStage, setCurrentStage] = useState<'up' | 'down'>('up')
    const [poseConfidence, setPoseConfidence] = useState(0)
    const [isInPosition, setIsInPosition] = useState(false)
    const [sessionStartTime] = useState(Date.now())
    const [accuracyScores, setAccuracyScores] = useState<number[]>([])

    // Initialize YOLO Model
    useEffect(() => {
        const initializeYOLO = async () => {
            try {
                setIsModelLoading(true)
                await loadYOLO26nModel()
                setIsModelLoading(false)
            } catch (error) {
                console.error('Failed to load YOLO model:', error)
                setIsModelLoading(false)
            }
        }

        initializeYOLO()
    }, [])

    // Draw skeleton on canvas
    const drawSkeleton = useCallback((ctx: CanvasRenderingContext2D, keypoints: Keypoint[], isGoodForm: boolean) => {
        const color = isGoodForm ? '#22C55E' : '#EF4444'
        const minConfidence = 0.3

        // Draw connections
        ctx.strokeStyle = color
        ctx.lineWidth = 4
        ctx.globalAlpha = 0.8

        SKELETON_CONNECTIONS.forEach(([startIdx, endIdx]) => {
            const start = keypoints[startIdx]
            const end = keypoints[endIdx]

            if (start.score > minConfidence && end.score > minConfidence) {
                ctx.beginPath()
                ctx.moveTo(start.x, start.y)
                ctx.lineTo(end.x, end.y)
                ctx.stroke()
            }
        })

        // Draw keypoints
        ctx.fillStyle = color
        ctx.globalAlpha = 1.0

        keypoints.forEach((kp) => {
            if (kp.score > minConfidence) {
                ctx.beginPath()
                ctx.arc(kp.x, kp.y, 6, 0, 2 * Math.PI)
                ctx.fill()
            }
        })
    }, [])

    // YOLO detection loop
    const detectPose = useCallback(async () => {
        const video = videoRef.current
        const canvas = canvasRef.current
        if (!video || !canvas) return

        const ctx = canvas.getContext('2d')
        if (!ctx) return

        try {
            // Run YOLO inference
            const result: PoseResult | null = await detectPoseYOLO26n(video)

            // Clear canvas
            ctx.clearRect(0, 0, canvas.width, canvas.height)

            // Draw video frame (mirrored)
            ctx.save()
            ctx.scale(-1, 1)
            ctx.translate(-canvas.width, 0)
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
            ctx.restore()

            if (result && result.keypoints.length > 0) {
                const keypoints = result.keypoints
                setPoseConfidence(result.score)

                let angle = 0
                let isGoodForm = false

                if (exerciseType === 'squats') {
                    const hip = keypoints[KEYPOINT_INDICES.LEFT_HIP]
                    const knee = keypoints[KEYPOINT_INDICES.LEFT_KNEE]
                    const ankle = keypoints[KEYPOINT_INDICES.LEFT_ANKLE]

                    if (hip && knee && ankle && hip.score > 0.5 && knee.score > 0.5 && ankle.score > 0.5) {
                        angle = calculateAngle(hip, knee, ankle)

                        if (angle < 100) {
                            if (currentStage === 'up') {
                                setCurrentStage('down')
                            }
                            isGoodForm = true
                        } else if (angle > 160) {
                            if (currentStage === 'down') {
                                setRepCount(prev => prev + 1)
                                setCoachState('counting')
                                setAccuracyScores(prev => [...prev.slice(-99), result.score])
                                setTimeout(() => setCoachState('idle'), 500)
                            }
                            setCurrentStage('up')
                            isGoodForm = angle > 160 && angle < 180
                        }
                    }
                } else if (exerciseType === 'pushups') {
                    const shoulder = keypoints[KEYPOINT_INDICES.LEFT_SHOULDER]
                    const elbow = keypoints[KEYPOINT_INDICES.LEFT_ELBOW]
                    const wrist = keypoints[KEYPOINT_INDICES.LEFT_WRIST]

                    if (shoulder && elbow && wrist && shoulder.score > 0.5 && elbow.score > 0.5 && wrist.score > 0.5) {
                        angle = calculateAngle(shoulder, elbow, wrist)

                        if (angle < 90) {
                            if (currentStage === 'up') {
                                setCurrentStage('down')
                            }
                            isGoodForm = true
                        } else if (angle > 160) {
                            if (currentStage === 'down') {
                                setRepCount(prev => prev + 1)
                                setCoachState('counting')
                                setAccuracyScores(prev => [...prev.slice(-99), result.score])
                                setTimeout(() => setCoachState('idle'), 500)
                            }
                            setCurrentStage('up')
                            isGoodForm = true
                        }
                    }
                } else if (exerciseType === 'planks') {
                    const shoulder = keypoints[KEYPOINT_INDICES.LEFT_SHOULDER]
                    const hip = keypoints[KEYPOINT_INDICES.LEFT_HIP]
                    const ankle = keypoints[KEYPOINT_INDICES.LEFT_ANKLE]

                    if (shoulder && hip && ankle && shoulder.score > 0.5 && hip.score > 0.5 && ankle.score > 0.5) {
                        angle = calculateAngle(shoulder, hip, ankle)
                        isGoodForm = angle > 160 && angle < 185
                    }
                } else if (exerciseType === 'generic') {
                    const leftWrist = keypoints[KEYPOINT_INDICES.LEFT_WRIST]
                    const rightWrist = keypoints[KEYPOINT_INDICES.RIGHT_WRIST]
                    const leftAnkle = keypoints[KEYPOINT_INDICES.LEFT_ANKLE]
                    const rightAnkle = keypoints[KEYPOINT_INDICES.RIGHT_ANKLE]

                    const avgWristY = ((leftWrist?.y || 0) + (rightWrist?.y || 0)) / 2
                    const avgAnkleY = ((leftAnkle?.y || 0) + (rightAnkle?.y || 0)) / 2

                    if (avgWristY < 0.4 || avgAnkleY < 0.5) {
                        if (currentStage === 'down') {
                            setRepCount(prev => prev + 1)
                            setCoachState('counting')
                            setAccuracyScores(prev => [...prev.slice(-99), result.score])
                            setTimeout(() => setCoachState('idle'), 500)
                        }
                        setCurrentStage('up')
                        isGoodForm = true
                    } else if (avgWristY > 0.6 || avgAnkleY > 0.7) {
                        setCurrentStage('down')
                        isGoodForm = true
                    }
                }

                setIsInPosition(isGoodForm && result.score > 0.5)
                drawSkeleton(ctx, keypoints, isGoodForm)
            }
        } catch (error) {
            console.error('Pose detection error:', error)
        }

        // Continue loop
        animationFrameRef.current = requestAnimationFrame(detectPose)
    }, [exerciseType, currentStage, drawSkeleton])

    // Start camera
    const startCamera = useCallback(async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { width: 640, height: 480 }
            })

            if (videoRef.current) {
                videoRef.current.srcObject = stream
                await videoRef.current.play()
                streamRef.current = stream
                setHasPermission(true)

                // Start detection loop
                detectPose()
            }
        } catch (error) {
            console.error('Camera permission denied:', error)
            alert('Camera access is required for workout verification.')
        }
    }, [detectPose])

    useEffect(() => {
        if (!isModelLoading) {
            startCamera()
        }

        return () => {
            if (animationFrameRef.current) {
                cancelAnimationFrame(animationFrameRef.current)
            }
            if (streamRef.current) {
                streamRef.current.getTracks().forEach(track => track.stop())
            }
        }
    }, [isModelLoading, startCamera])

    const handleComplete = () => {
        const duration = Math.floor((Date.now() - sessionStartTime) / 1000)
        const avgAccuracy = accuracyScores.length > 0
            ? accuracyScores.reduce((a, b) => a + b, 0) / accuracyScores.length
            : 0

        setCoachState('success')

        setTimeout(() => {
            onWorkoutComplete({
                reps: repCount,
                accuracy: avgAccuracy * 100,
                duration
            })
        }, 1500)
    }

    return (
        <div className="relative w-full h-full bg-slate-deep">
            {/* Video + Canvas Container */}
            <div className="relative w-full aspect-video max-w-2xl mx-auto">
                <video
                    ref={videoRef}
                    className="absolute top-0 left-0 w-full h-full object-cover rounded-lg hidden"
                    playsInline
                    muted
                />

                <canvas
                    ref={canvasRef}
                    width={640}
                    height={480}
                    className="w-full h-full object-cover rounded-lg"
                />

                {/* Loading State */}
                {isModelLoading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-lg">
                        <div className="text-center">
                            <div className="w-12 h12 border-4 border-base-blue border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                            <p className="text-white font-semibold">Loading YOLO26n AI...</p>
                            <p className="text-gray-400 text-sm mt-1">TensorFlow.js pose detection</p>
                        </div>
                    </div>
                )}

                {/* Permission Request */}
                {!hasPermission && !isModelLoading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/80 rounded-lg">
                        <div className="text-center p-6">
                            <CameraOff className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                            <h3 className="text-xl font-bold text-white mb-2">Camera Access Required</h3>
                            <p className="text-gray-300 mb-4">We need your camera to verify your workout form</p>
                            <button
                                onClick={startCamera}
                                className="flex items-center gap-2 px-6 py-3 bg-base-blue hover:bg-base-blue/80 text-white rounded-lg mx-auto transition-colors"
                            >
                                <Camera size={20} />
                                Enable Camera
                            </button>
                        </div>
                    </div>
                )}

                {/* Form Feedback Indicator */}
                {hasPermission && !isModelLoading && (
                    <motion.div
                        className={`absolute top-4 left-4 px-4 py-2 rounded-full font-semibold ${isInPosition
                            ? 'bg-success-green/90 text-white'
                            : 'bg-gray-500/90 text-white'
                            }`}
                        animate={{ scale: isInPosition ? [1, 1.05, 1] : 1 }}
                        transition={{ duration: 0.3 }}
                    >
                        {isInPosition ? '✓ Good Form' : 'Get in position'} ({Math.round(poseConfidence * 100)}%)
                    </motion.div>
                )}
            </div>

            {/* Stats Panel */}
            <div className="max-w-2xl mx-auto mt-6 gradient-card rounded-2xl p-6">
                <div className="grid grid-cols-3 gap-4 text-center">
                    <div>
                        <p className="text-gray-400 text-sm mb-1">Reps</p>
                        <p className="text-3xl font-bold text-white">{repCount}</p>
                    </div>
                    <div>
                        <p className="text-gray-400 text-sm mb-1">Exercise</p>
                        <p className="text-xl font-semibold text-base-blue capitalize">{exerciseType}</p>
                    </div>
                    <div>
                        <p className="text-gray-400 text-sm mb-1">Avg Accuracy</p>
                        <p className="text-3xl font-bold text-success-green">
                            {accuracyScores.length > 0
                                ? Math.round((accuracyScores.reduce((a, b) => a + b, 0) / accuracyScores.length) * 100)
                                : 0}%
                        </p>
                    </div>
                </div>

                <button
                    onClick={handleComplete}
                    disabled={repCount === 0}
                    className="w-full mt-6 py-4 bg-success-green hover:bg-success-green/80 disabled:bg-gray-600 disabled:cursor-not-allowed text-white font-bold rounded-lg transition-all duration-200 transform hover:scale-105 active:scale-95"
                >
                    Complete Workout
                </button>
            </div>

            {/* Virtual Coach */}
            <VirtualCoach state={coachState} repCount={repCount} />
        </div>
    )
}
