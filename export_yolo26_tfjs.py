"""
Export YOLO26n to TensorFlow.js format
This uses YOLO26n which is newer and more efficient than YOLO11n
"""
from ultralytics import YOLO

# Load YOLO26n model (newer, lighter, faster)
print("Loading YOLO26n model...")
model = YOLO('public/models/yolo26n.pt')

# Export to TensorFlow.js format
print("Exporting to TensorFlow.js format...")
model.export(format='tfjs', imgsz=640)

print("✅ Export complete!")
print("📁 Output folder: yolo26n_web_model/")
