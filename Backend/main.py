import os
import shutil
import cv2
import torch
import numpy as np
from scipy.optimize import linear_sum_assignment
from sklearn.mixture import GaussianMixture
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


def extract_jersey_hsv(frame, box):
    """Crops upper torso, removes green pitch pixels, and returns median HSV color."""
    x1, y1, x2, y2 = map(int, box)
    h, w = y2 - y1, x2 - x1
    if h < 12 or w < 8:
        return np.array([0.0, 0.0, 0.0])

    # Torso region (20% to 55% height, 25% to 75% width)
    ty1, ty2 = max(0, y1 + int(0.20 * h)), min(frame.shape[0], y1 + int(0.55 * h))
    tx1, tx2 = max(0, x1 + int(0.25 * w)), min(frame.shape[1], x1 + int(0.75 * w))
    crop = frame[ty1:ty2, tx1:tx2]
    if crop.size == 0:
        return np.array([0.0, 0.0, 0.0])

    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    # Mask out green turf background (Hue 35-85)
    non_grass = (hsv[:, :, 0] < 35) | (hsv[:, :, 0] > 85)
    valid_pixels = hsv[non_grass]

    if len(valid_pixels) < 10:
        valid_pixels = hsv.reshape(-1, 3)

    return np.median(valid_pixels, axis=0)


class KalmanAppearanceTracker:
    """Kalman Filter motion prediction + HSV appearance tracker to prevent ID fragmentation."""
    def __init__(self, max_lost=45, min_hits=10):
        self.next_id = 1
        self.tracks = {}
        self.max_lost = max_lost
        self.min_hits = min_hits

    def _create_kalman(self, box):
        kf = cv2.KalmanFilter(4, 2)
        kf.measurementMatrix = np.array([[1, 0, 0, 0], [0, 1, 0, 0]], np.float32)
        kf.transitionMatrix = np.array(
            [[1, 0, 1, 0], [0, 1, 0, 1], [0, 0, 1, 0], [0, 0, 0, 1]], np.float32
        )
        kf.processNoiseCov = np.eye(4, dtype=np.float32) * 0.03
        cx, cy = (box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0
        kf.statePost = np.array([[cx], [cy], [0], [0]], np.float32)
        return kf

    @staticmethod
    def _iou(boxA, boxB):
        xA, yA = max(boxA[0], boxB[0]), max(boxA[1], boxB[1])
        xB, yB = min(boxA[2], boxB[2]), min(boxA[3], boxB[3])
        inter = max(0, xB - xA) * max(0, yB - yA)
        areaA = max(0, boxA[2] - boxA[0]) * max(0, boxA[3] - boxA[1])
        areaB = max(0, boxB[2] - boxB[0]) * max(0, boxB[3] - boxB[1])
        union = areaA + areaB - inter
        return inter / union if union > 0 else 0.0

    def update(self, boxes, hsv_features):
        # Predict next positions using Kalman Filter
        for tid, tr in self.tracks.items():
            pred = tr["kf"].predict()
            px, py = float(pred[0].item()), float(pred[1].item())
            w = tr["box"][2] - tr["box"][0]
            h = tr["box"][3] - tr["box"][1]
            tr["pred_box"] = [px - w / 2, py - h / 2, px + w / 2, py + h / 2]

        if len(boxes) == 0:
            for tid in list(self.tracks.keys()):
                self.tracks[tid]["lost"] += 1
                if self.tracks[tid]["lost"] > self.max_lost:
                    del self.tracks[tid]
            return []

        track_ids = list(self.tracks.keys())
        assigned_ids = [-1] * len(boxes)

        if len(track_ids) > 0:
            cost_matrix = np.ones((len(track_ids), len(boxes)), dtype=np.float32)
            for i, tid in enumerate(track_ids):
                tr = self.tracks[tid]
                for j, (det_box, det_hsv) in enumerate(zip(boxes, hsv_features)):
                    iou_score = self._iou(tr["pred_box"], det_box)
                    # Normalized HSV color distance
                    color_dist = np.linalg.norm(tr["hsv"] - det_hsv) / 255.0
                    # Combined motion + appearance cost
                    cost_matrix[i, j] = 0.7 * (1.0 - iou_score) + 0.3 * color_dist

            row_ind, col_ind = linear_sum_assignment(cost_matrix)
            matched_tracks = set()

            for r, c in zip(row_ind, col_ind):
                if cost_matrix[r, c] < 0.72:
                    tid = track_ids[r]
                    box = boxes[c]
                    cx, cy = (box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0
                    self.tracks[tid]["kf"].correct(np.array([[np.float32(cx)], [np.float32(cy)]]))
                    self.tracks[tid]["box"] = box
                    self.tracks[tid]["hsv"] = 0.8 * self.tracks[tid]["hsv"] + 0.2 * hsv_features[c]
                    self.tracks[tid]["lost"] = 0
                    self.tracks[tid]["hits"] += 1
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
                self.tracks[new_id] = {
                    "kf": self._create_kalman(boxes[j]),
                    "box": boxes[j],
                    "pred_box": boxes[j],
                    "hsv": hsv_features[j],
                    "lost": 0,
                    "hits": 1,
                }
                assigned_ids[j] = new_id

        # Only return confirmed tracks (filters out brief false positives)
        results = []
        for j, tid in enumerate(assigned_ids):
            is_confirmed = self.tracks[tid]["hits"] >= self.min_hits
            results.append((tid, is_confirmed))
        return results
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

    tracker = KalmanAppearanceTracker(max_lost=45, min_hits=10)
    gmm = None
    hsv_buffer = []
    player_team_votes = {}
    confirmed_players = set()
    frame_count = 0

    fourcc = cv2.VideoWriter_fourcc(*"avc1")
    out = cv2.VideoWriter(output_path, fourcc, fps, (target_w, target_h))
    if not out.isOpened():
        out = cv2.VideoWriter(output_path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (target_w, target_h))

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
            outputs = postprocess(outputs, num_classes=80, conf_thre=0.40, nms_thre=0.45)

        if outputs[0] is not None:
            output = outputs[0].cpu().numpy()
            scale_x, scale_y = target_w / 640, target_h / 640
            boxes = output[:, 0:4].copy()
            boxes[:, [0, 2]] *= scale_x
            boxes[:, [1, 3]] *= scale_y
            class_ids = output[:, 6].astype(int)

            # Filter out tiny background crowd detections (< 28px height)
            heights = boxes[:, 3] - boxes[:, 1]
            player_mask = (class_ids == 0) & (heights >= 28)
            ball_mask = class_ids == 32

            if np.any(player_mask):
                p_boxes = boxes[player_mask]
                hsv_feats = [extract_jersey_hsv(frame, b) for b in p_boxes]

                # Collect initial HSV samples to fit Gaussian Mixture Model (GMM)
                if gmm is None:
                    hsv_buffer.extend(hsv_feats)
                    if len(hsv_buffer) >= 40:
                        gmm = GaussianMixture(n_components=2, covariance_type="full", random_state=42)
                        gmm.fit(np.array(hsv_buffer))

                track_results = tracker.update(p_boxes, hsv_feats)

                for box, hsv, (pid, is_confirmed) in zip(p_boxes, hsv_feats, track_results):
                    if not is_confirmed:
                        continue

                    confirmed_players.add(int(pid))
                    team_label = "Team ?"
                    box_color = (16, 185, 129)  # Emerald default

                    if gmm is not None:
                        cluster = int(gmm.predict([hsv])[0])
                        player_team_votes.setdefault(pid, []).append(cluster)
                        # Majority vote across frames keeps team assignment rock-solid
                        stable_team = max(set(player_team_votes[pid]), key=player_team_votes[pid].count)
                        if stable_team == 0:
                            team_label = f"Team A #{pid}"
                            box_color = (68, 68, 239)   # Red (BGR)
                        else:
                            team_label = f"Team B #{pid}"
                            box_color = (246, 130, 59)  # Blue (BGR)

                    x1, y1, x2, y2 = map(int, box)
                    cv2.rectangle(frame, (x1, y1), (x2, y2), box_color, 2)
                    cv2.putText(
                        frame, team_label, (x1, max(18, y1 - 6)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, box_color, 2
                    )

            if np.any(ball_mask):
                for b_box in boxes[ball_mask]:
                    bx1, by1, bx2, by2 = map(int, b_box)
                    cv2.rectangle(frame, (bx1, by1), (bx2, by2), (21, 204, 250), 2)
                    cv2.putText(
                        frame, "Ball", (bx1, max(18, by1 - 6)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (21, 204, 250), 2
                    )

        out.write(frame)

    cap.release()
    out.release()
    print(f"Finished! Confirmed players: {len(confirmed_players)} across {frame_count} frames.")

    return {
        "status": "success",
        "pitch_format": pitch_format,
        "video_url": f"http://localhost:8000/outputs/{output_filename}",
        "frames_processed": frame_count,
        "players_detected": len(confirmed_players),
        "fps": fps
    }
