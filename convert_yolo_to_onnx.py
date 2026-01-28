"""
YOLO11 Model Converter - PyTorch to ONNX
==========================================

This script converts the YOLO11n-pose model from PyTorch (.pt) to ONNX format
for use in the browser with onnxruntime-web.

Prerequisites:
--------------
pip install ultralytics

Usage:
------
python convert_yolo_to_onnx.py

The script will:
1. Load yolo11n-pose.pt
2. Export to yolo11n-pose.onnx
3. Save in public/models/
"""

from ultralytics import YOLO

# Load the YOLO11n-pose model
model = YOLO('public/models/yolo11n-pose.pt')

# Export to ONNX format
# Parameters optimized for browser use
model.export(
    format='onnx',           # Export format
    imgsz=640,               # Input size (640x640)
    simplify=True,           # Simplify ONNX graph
    dynamic=False,           # Static input shape for faster inference
    opset=12                 # ONNX opset version (compatible with onnxruntime-web)
)

print("✅ Conversion complete!")
print("📁 Model saved to: yolo11n-pose.onnx")
print("📦 Move it to: public/models/yolo11n-pose.onnx")
