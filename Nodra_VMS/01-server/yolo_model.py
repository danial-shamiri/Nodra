import numpy as np
import onnxruntime as ort

SIZE = 416
LABELS = (
    "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck",
    "boat", "traffic light", "fire hydrant", "stop sign", "parking meter", "bench",
    "bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra",
    "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
    "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove",
    "skateboard", "surfboard", "tennis racket", "bottle", "wine glass", "cup",
    "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange",
    "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
    "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse",
    "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink",
    "refrigerator", "book", "clock", "vase", "scissors", "teddy bear",
    "hair drier", "toothbrush",
)
PALETTE = {
    "black": (25, 25, 25), "gray": (120, 120, 120), "white": (225, 225, 225),
    "red": (180, 45, 45), "orange": (230, 120, 40), "yellow": (230, 205, 55),
    "green": (65, 135, 60), "blue": (55, 100, 175), "purple": (130, 75, 145),
    "pink": (225, 145, 170), "brown": (105, 70, 45), "beige": (195, 175, 140),
}
COLORS = np.asarray(list(PALETTE.values()), dtype=np.float32)
RELATED_OBJECTS = {"backpack", "umbrella", "handbag", "tie", "suitcase"}
CLASS_PRIORITY = np.array([
    0 if label == "person" else 1 if label in RELATED_OBJECTS else 2
    for label in LABELS
])


def estimate_color(image, box):
    left, top, right, bottom = box
    inset_x, inset_y = (right - left) // 4, (bottom - top) // 4
    pixels = image[top + inset_y:bottom - inset_y:3, left + inset_x:right - inset_x:3]
    rgb = np.rint(np.median(pixels.reshape(-1, 3), axis=0)[::-1]).astype(int)
    index = np.argmin(np.sum((COLORS - rgb) ** 2, axis=1))
    return list(PALETTE)[index], "#{:02x}{:02x}{:02x}".format(*rgb)


def clothing_colors(image, box):
    left, top, right, bottom = box
    width, height = right - left, bottom - top
    if width < 18 or height < max(52, width * 1.25):
        return {}
    x1, x2 = round(left + 0.30 * width), round(left + 0.70 * width)
    colors = {}
    for region, start, end in (("upper", 0.23, 0.49), ("lower", 0.56, 0.80)):
        y1, y2 = round(top + start * height), round(top + end * height)
        if 0 <= x1 < x2 <= image.shape[1] and 0 <= y1 < y2 <= image.shape[0]:
            color, hex_code = estimate_color(image, (x1, y1, x2, y2))
            colors[region] = {"color": color, "color_hex": hex_code}
    return colors


class Detector:
    def __init__(self, path):
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.session = ort.InferenceSession(
            str(path), sess_options=options, providers=["CPUExecutionProvider"]
        )
        input_layer, = self.session.get_inputs()
        if input_layer.shape != [1, 3, SIZE, SIZE] or input_layer.type != "tensor(float)":
            raise ValueError("Invalid YOLOX-Nano input")
        self.input_name = input_layer.name
        self.grids = []
        self.strides = []
        for stride in (8, 16, 32):
            axis = np.arange(SIZE // stride, dtype=np.float32)
            grid = np.stack(np.meshgrid(axis, axis), axis=-1).reshape(-1, 2)
            self.grids.append(grid)
            self.strides.append(np.full((len(grid), 1), stride, dtype=np.float32))
        self.grids = np.concatenate(self.grids)
        self.strides = np.concatenate(self.strides)
        output_layer, = self.session.get_outputs()
        if output_layer.shape != [1, len(self.grids), 5 + len(LABELS)]:
            raise ValueError("Invalid YOLOX-Nano output")

    def detect(self, frame):
        image = np.frombuffer(frame, dtype=np.uint8).reshape(SIZE, SIZE, 3)
        tensor = np.ascontiguousarray(image.transpose(2, 0, 1)[None], dtype=np.float32)
        predictions = self.session.run(None, {self.input_name: tensor})[0][0]
        classes = predictions[:, 5:].argmax(axis=1)
        scores = predictions[:, 4] * predictions[np.arange(len(predictions)), classes + 5]
        indices = np.flatnonzero(scores >= 0.35)
        centers = (predictions[indices, :2] + self.grids[indices]) * self.strides[indices]
        sizes = np.exp(np.clip(predictions[indices, 2:4], -20, 20)) * self.strides[indices]
        raw_boxes = np.concatenate((centers - sizes / 2, centers + sizes / 2), axis=1)
        boxes = np.clip(raw_boxes, 0, SIZE)
        scores, classes = scores[indices], classes[indices]
        objects = []
        order = np.lexsort((-scores, CLASS_PRIORITY[classes]))
        areas = np.prod(boxes[:, 2:] - boxes[:, :2], axis=1)
        while order.size and len(objects) < 12:
            index, order = order[0], order[1:]
            box = boxes[index]
            left, top = np.floor(box[:2]).astype(int)
            right, bottom = np.ceil(box[2:]).astype(int)
            if left >= right or top >= bottom:
                continue
            color, hex_code = estimate_color(image, (left, top, right, bottom))
            name = LABELS[classes[index]]
            details = {
                "confidence": round(float(scores[index]), 3),
                "box": [round(float(value) / SIZE, 4) for value in box],
                "color_hex": hex_code,
            }
            if name == "person":
                details["clothing"] = clothing_colors(image, raw_boxes[index])
            objects.append({
                "name": name,
                "color": color,
                "details": details,
            })
            overlap = np.minimum(box[2:], boxes[order, 2:]) - np.maximum(box[:2], boxes[order, :2])
            intersection = np.prod(np.maximum(overlap, 0), axis=1)
            union = areas[index] + areas[order] - intersection
            order = order[(classes[order] != classes[index]) | (intersection <= 0.45 * union)]
        return objects
