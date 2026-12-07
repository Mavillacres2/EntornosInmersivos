/** Camera pixels stay in browser memory, including when transferred to the worker. */
export interface CapturedVisionVideo {
  image: ImageBitmap | null;
  videoWidth: number;
  videoHeight: number;
  readyState: number;
  currentTime: number;
  srcObject: object | null;
}

export type VisionVideo = HTMLVideoElement | CapturedVisionVideo;

export function visionImage(video: VisionVideo): HTMLVideoElement | ImageBitmap {
  if (!("image" in video)) return video;
  if (!video.image) throw new Error("El fotograma de detección no está disponible.");
  return video.image;
}
