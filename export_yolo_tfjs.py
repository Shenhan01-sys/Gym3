"""
Export YOLO11n-pose to TensorFlow.js format
"""
from ultralytics import YOLO

# Load YOLO11n-pose model (from .pt file)
model = YOLO('public/models/yolo11n-pose.pt')

# Export to TensorFlow.js format
# imgsz=640 ensures input size matches browser expectations
model.export(format='tfjs', imgsz=640)

print("✅ Model exported to TensorFlow.js format!")
print("📁 Output folder: yolo11n-pose_web_model/")
