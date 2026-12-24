import type { Ratio, TextItem, TransitionType } from '../engine/types';

export const RATIOS: { value: Ratio; label: string; w: number; h: number }[] = [
  { value: '9:16', label: '9:16 TikTok, Reels, Shorts', w: 9, h: 16 },
  { value: '16:9', label: '16:9 YouTube', w: 16, h: 9 },
  { value: '1:1', label: '1:1 Square', w: 12, h: 12 },
  { value: '4:5', label: '4:5 Instagram post', w: 11, h: 14 },
  { value: '3:4', label: '3:4 Portrait photo', w: 11, h: 15 },
  { value: '4:3', label: '4:3 Classic', w: 15, h: 11 },
  { value: 'original', label: 'Same as first clip', w: 13, h: 13 },
];

export const COLORS = ['#ffffff', '#15191f', '#ffb627', '#ff7a6b', '#f472b0', '#b9a6ff', '#5aa9ff', '#58c4aa'];

export const TRANSITIONS: { value: TransitionType | 'none'; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'dissolve', label: 'Dissolve' },
  { value: 'black', label: 'Through black' },
  { value: 'white', label: 'Flash white' },
  { value: 'slide', label: 'Slide' },
  { value: 'zoom', label: 'Zoom' },
];

export const ANIMS: { value: TextItem['anim']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'pop', label: 'Pop' },
  { value: 'rise', label: 'Rise' },
];

export const TEXT_STYLES: { value: TextItem['style']; label: string }[] = [
  { value: 'plain', label: 'Shadow' },
  { value: 'outline', label: 'Outline' },
  { value: 'box', label: 'Box' },
];
