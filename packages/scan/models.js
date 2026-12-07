/**
 * Modelle der Inhaltsprüfung (Plan 4.6). Nur offene, frei lizenzierte Modelle mit fester Version und Prüfsumme.
 * Die Dateien liegen nicht im Repo: fetch-models.js lädt sie und prüft die Prüfsumme. Ein neues Modell oder eine
 * neue Version ist eine bewusste Änderung an dieser Datei (per Pull Request).
 */
export const MODELS = Object.freeze({
  face: {
    file: 'face_detection_yunet_2023mar.onnx',
    url: 'https://media.githubusercontent.com/media/opencv/opencv_zoo/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
    sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    bytes: 232589,
    name: 'YuNet (OpenCV Zoo)',
    license: 'MIT',
    source: 'https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet'
  },
  objects: {
    file: 'yolox_s.onnx',
    url: 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx',
    sha256: 'c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063',
    bytes: 35858002,
    name: 'YOLOX-S (COCO)',
    license: 'Apache-2.0',
    source: 'https://github.com/Megvii-BaseDetection/YOLOX'
  },
  plate: {
    file: 'yolo-v9-t-640-license-plates-end2end.onnx',
    url: 'https://github.com/ankandrew/open-image-models/releases/download/assets/yolo-v9-t-640-license-plates-end2end.onnx',
    sha256: 'c3c1026ca7d0585dd88084d68182dd897113712fa734ae1557ca70174440c076',
    bytes: 7835770,
    name: 'open-image-models Kennzeichen (YOLOv9-t 640)',
    license: 'MIT (Repo; Gewichte im Release des Repos ohne eigene Lizenzangabe)',
    source: 'https://github.com/ankandrew/open-image-models'
  },
  nsfw: {
    file: 'nsfw_image_detection_quantized.onnx',
    url: 'https://huggingface.co/onnx-community/nsfw_image_detection-ONNX/resolve/1ceb3c7fe1e9f3f2507e6df577437f23a9149fd5/onnx/model_quantized.onnx',
    sha256: 'd9afb1e057104e6cc8616d174f0f6a8b8b0389c839eea7d5efa4bdf1a77efd27',
    bytes: 87333629,
    name: 'Falconsai nsfw_image_detection (ONNX, int8)',
    license: 'Apache-2.0',
    source: 'https://huggingface.co/Falconsai/nsfw_image_detection'
  }
});
