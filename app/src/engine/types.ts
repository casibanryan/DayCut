/** The edit plan. This is all that is ever sent to the backend; media files stay on the phone. */

export interface MediaRef {
  id: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  duration: number; // seconds, 0 for images
  width: number;
  height: number;
  hasAudio: boolean;
  /** Set on free music. The licence asks for this to be shown with the video. Without a title, the source is the whole text. */
  credit?: { title: string; source: string };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Adjust {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  fade: number;
}

export type TransitionType = 'dissolve' | 'black' | 'white' | 'slide' | 'zoom';

export interface Clip {
  id: string;
  mediaId: string;
  /** Used part of the source, in source seconds. */
  in: number;
  out: number;
  speed: number;
  volume: number;
  /** Fractions of the source after rotation and flipping. */
  crop: Rect;
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  fit: 'fit' | 'fill';
  zoom: number;
  offsetX: number;
  offsetY: number;
  filter: string | null;
  filterAmount: number;
  adjust: Adjust;
  /** How this clip appears after the previous one. */
  transition: { type: TransitionType; duration: number } | null;
}

export interface AudioItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

export type TextStyle = 'plain' | 'outline' | 'box';

export interface TextItem {
  id: string;
  text: string;
  start: number;
  duration: number;
  /** Centre of the text, as a fraction of the frame. */
  x: number;
  y: number;
  /** Letter height as a fraction of the frame's short side. */
  size: number;
  color: string;
  style: TextStyle;
  font: string;
  anim: 'none' | 'fade' | 'pop' | 'rise';
}

export type Ratio = 'original' | '9:16' | '16:9' | '1:1' | '4:5' | '4:3' | '3:4';

export interface ProjectDoc {
  v: 1;
  ratio: Ratio;
  background: { type: 'blur' } | { type: 'color'; color: string };
  media: Record<string, MediaRef>;
  clips: Clip[];
  audio: AudioItem[];
  texts: TextItem[];
}

export interface FilterPreset {
  id: string;
  label: string;
  adjust: Adjust;
}

export interface ExportPreset {
  id: string;
  label: string;
  shortSide: number;
  note: string;
}
