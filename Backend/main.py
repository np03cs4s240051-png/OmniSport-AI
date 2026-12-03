import os
import shutil
import cv2
import torch
import numpy as np
import supervision as sv
from scipy.optimize import linear_sum_assignment
from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from yolox.exp import get_exp
from yolox.utils import postprocess

app = FastAPI(title="OmniSport AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("uploads", exist_ok=True)
os.makedirs("outputs", exist_ok=True)
app.mount("/outputs", StaticFiles(directory="outputs"), name="outputs")

# Load YOLOX-S locally using Apache 2.0 weights
device = "cuda" if torch.cuda.is_available() else "cpu"
print(f"Loading YOLOX-S model on {device}...")

exp = get_exp(None, "yolox-s")
model = exp.get_model().to(device)
model.eval()

ckpt = torch.load("yolox_s.pth", map_location=device)
model.load_state_dict(ckpt["model"])
print("YOLOX-S loaded successfully!")


class SimpleByteTracker:
    """Self-contained IoU + persistent ID tracker."""
    def __init__(self, iou_thresh=0.25, max_lost=30):
        self.next_id = 1
        self.tracks = {}
        self.iou_thresh = iou_thresh
        self.max_lost = max_lost

    @staticmethod
    def _iou(boxA, boxB):
        xA = max(boxA[0], boxB[0])
        yA = max(boxA[1], boxB[1])
        xB = min(boxA[2], boxB[2])
        yB = min(boxA[3], boxB[3])
        inter = max(0, xB - xA) * max(0, yB - yA)
        areaA = max(0, boxA[2] - boxA[0]) * max(0, boxA[3] - boxA[1])
        areaB = max(0, boxB[2] - boxB[0]) * max(0, boxB[3] - boxB[1])
        union = areaA + areaB - inter
        return inter / union if union > 0 else 0.0

    def update(self, detections_xyxy):
        if len(detections_xyxy) == 0:
            for tid in list(self.tracks.keys()):
                self.tracks[tid]["lost"] += 1
                if self.tracks[tid]["lost"] > self.max_lost:
                    del self.tracks[tid]
            return []

        track_ids = list(self.tracks.keys())
        assigned_ids = [-1] * len(detections_xyxy)

        if len(track_ids) > 0:
            cost_matrix = np.ones((len(track_ids), len(detections_xyxy)), dtype=np.float32)
            for i, tid in enumerate(track_ids):
                for j, det in enumerate(detections_xyxy):
                    cost_matrix[i, j] = 1.0 - self._iou(self.tracks[tid]["box"], det)

            row_ind, col_ind = linear_sum_assignment(cost_matrix)
            matched_tracks = set()

            for r, c in zip(row_ind, col_ind):
                if (1.0 - cost_matrix[r, c]) >= self.iou_thresh:
                    tid = track_ids[r]
                    self.tracks[tid]["box"] = detections_xyxy[c]
                    self.tracks[tid]["lost"] = 0
                    assigned_ids[c] = tid
                    matched_tracks.add(tid)

            for tid in track_ids:
                if tid not in matched_tracks:
                    self.tracks[tid]["lost"] += 1
                    if self.tracks[tid]["lost"] > self.max_lost:
                        del self.tracks[tid]

        for j, tid in enumerate(assigned_ids):
            if tid == -1:
                new_id = self.next_id
                self.next_id += 1
                self.tracks[new_id] = {"box": detections_xyxy[j], "lost": 0}
                assigned_ids[j] = new_id

        return assigned_ids


@app.post("/analyze")
async def analyze_video(
    file: UploadFile = File(...),
    pitch_format: str = Form("5-a-side Futsal (40m × 20m)")
):
    input_path = f"uploads/{file.filename}"
    output_filename = f"tracked_{file.filename}"
    output_path = f"outputs/{output_filename}"

    with open(input_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    cap = cv2.VideoCapture(input_path)
    orig_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    orig_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = int(cap.get(cv2.CAP_PROP_FPS)) or 30

    target_w = 1280 if orig_w > 1280 else orig_w
    target_h = int(orig_h * (target_w / orig_w)) if orig_w > 1280 else orig_h

    tracker = SimpleByteTracker()
    box_annotator = sv.BoxAnnotator(thickness=2)
    label_annotator = sv.LabelAnnotator(text_scale=0.5, text_thickness=1)

    fourcc = cv2.VideoWriter_fourcc(*"avc1")
    out = cv2.VideoWriter(output_path, fourcc, fps, (target_w, target_h))
    if not out.isOpened():
        out = cv2.VideoWriter(output_path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (target_w, target_h))

    unique_players = set()
    frame_count = 0

    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
        frame_count += 1

        if (orig_w, orig_h) != (target_w, target_h):
            frame = cv2.resize(frame, (target_w, target_h))

        img = cv2.resize(frame, (640, 640))
        img_tensor = torch.from_numpy(img.transpose(2, 0, 1)).float().unsqueeze(0).to(device)

        with torch.no_grad():
            outputs = model(img_tensor)
            outputs = postprocess(outputs, num_classes=80, conf_thre=0.35, nms_thre=0.45)

        if outputs[0] is not None:
            output = outputs[0].cpu().numpy()
            scale_x, scale_y = target_w / 640, target_h / 640
            boxes = output[:, 0:4].copy()
            boxes[:, [0, 2]] *= scale_x
            boxes[:, [1, 3]] *= scale_y
            class_ids = output[:, 6].astype(int)

            player_mask = class_ids == 0
            ball_mask = class_ids == 32

            tracked_xyxy = []
            tracked_ids = []
            labels = []

            if np.any(player_mask):
                p_boxes = boxes[player_mask]
                pids = tracker.update(p_boxes)
                for box, pid in zip(p_boxes, pids):
                    tracked_xyxy.append(box.tolist())
                    tracked_ids.append(pid)
                    unique_players.add(int(pid))
                    labels.append(f"Player #{pid}")

            if np.any(ball_mask):
                for b_box in boxes[ball_mask]:
                    tracked_xyxy.append(b_box.tolist())
                    tracked_ids.append(0)
                    labels.append("Ball")

            if len(tracked_xyxy) > 0:
                detections = sv.Detections(
                    xyxy=np.array(tracked_xyxy, dtype=np.float32),
                    class_id=np.array(tracked_ids, dtype=int),
                    tracker_id=np.array(tracked_ids, dtype=int)
                )
                frame = box_annotator.annotate(scene=frame, detections=detections)
                frame = label_annotator.annotate(scene=frame, detections=detections, labels=labels)

        out.write(frame)

    cap.release()
    out.release()
    print(f"Finished processing {frame_count} frames!")

    return {
        "status": "success",
        "pitch_format": pitch_format,
        "video_url": f"http://localhost:8000/outputs/{output_filename}",
        "frames_processed": frame_count,
        "players_detected": len(unique_players),
        "fps": fps
    }
