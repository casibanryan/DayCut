import { defineStore } from 'pinia';
import { markRaw, toRaw } from 'vue';
import type { Player } from '../engine/player';
import {
  clamp, clipAt, emptyDoc, layout, makeClip, moveClip, splitAudio, splitClip, structuredCloneSafe, totalDuration, uid, withTextsAttached,
} from '../engine/timeline';
import type { AudioItem, Clip, MediaRef, ProjectDoc, TextItem } from '../engine/types';

export type Selection = { type: 'clip' | 'audio' | 'text'; id: string } | null;
export type Panel = null | 'speed' | 'volume' | 'look' | 'adjust' | 'text' | 'canvas' | 'transition' | 'audio' | 'voice';

const LIMIT = 60;

export const useEditor = defineStore('editor', {
  state: () => ({
    id: '',
    doc: emptyDoc() as ProjectDoc,
    time: 0,
    playing: false,
    selection: null as Selection,
    panel: null as Panel,
    undoStack: [] as string[],
    redoStack: [] as string[],
    pending: null as string | null,
    player: null as Player | null,
  }),
  getters: {
    placed: (s) => layout(s.doc.clips),
    duration: (s) => totalDuration(s.doc),
    clip(s): Clip | null {
      return s.selection?.type === 'clip' ? (s.doc.clips.find((c) => c.id === s.selection!.id) ?? null) : null;
    },
    audio(s): AudioItem | null {
      return s.selection?.type === 'audio' ? (s.doc.audio.find((c) => c.id === s.selection!.id) ?? null) : null;
    },
    text(s): TextItem | null {
      return s.selection?.type === 'text' ? (s.doc.texts.find((c) => c.id === s.selection!.id) ?? null) : null;
    },
    clipMedia(): MediaRef | undefined {
      return this.clip ? this.doc.media[this.clip.mediaId] : undefined;
    },
  },
  actions: {
    open(id: string, doc: ProjectDoc) {
      this.$reset();
      this.id = id;
      this.doc = doc;
    },
    attach(player: Player) {
      this.player = markRaw(player);
      player.onTime = (t) => (this.time = t);
      player.onStop = () => (this.playing = false);
    },
    rawDoc(): ProjectDoc {
      return toRaw(this.doc);
    },
    seek(t: number) {
      this.time = clamp(t, 0, this.duration);
      this.player?.seek(this.time);
    },
    toggle() {
      if (this.playing) this.player?.pause();
      else if (this.duration > 0) {
        this.playing = true;
        void this.player?.play();
      }
    },
    select(sel: Selection) {
      const same = sel?.type === this.selection?.type && sel?.id === this.selection?.id;
      this.selection = sel;
      if (!same) this.panel = null;
    },

    /** Drags and sliders: begin once, change freely, then end, for a single undo step. */
    begin() {
      if (this.playing) this.player?.pause();
      this.pending ??= JSON.stringify(this.doc);
    },
    end() {
      if (this.pending === null) return;
      if (this.pending !== JSON.stringify(this.doc)) {
        this.undoStack.push(this.pending);
        if (this.undoStack.length > LIMIT) this.undoStack.shift();
        this.redoStack = [];
      }
      this.pending = null;
      this.afterChange();
    },
    edit(change: () => void) {
      this.begin();
      change();
      this.end();
    },
    /** For edits that shift clips in time. */
    editClips(change: () => void) {
      this.edit(() => withTextsAttached(this.doc, change));
    },
    afterChange() {
      if (!this.clip && !this.audio && !this.text && this.selection) this.select(null);
      this.seek(this.time);
    },
    undo() {
      this.swap(this.undoStack, this.redoStack);
    },
    redo() {
      this.swap(this.redoStack, this.undoStack);
    },
    swap(from: string[], to: string[]) {
      this.end();
      const s = from.pop();
      if (!s) return;
      this.player?.pause();
      to.push(JSON.stringify(this.doc));
      this.doc = JSON.parse(s) as ProjectDoc;
      this.afterChange();
    },

    addMedia(refs: MediaRef[]) {
      if (!refs.length) return;
      let first = '';
      let index = this.doc.clips.length;
      const p = clipAt(this.placed, this.time);
      // New clips go to the nearest cut, or to the end when nothing is there yet.
      if (p) index = this.time - p.start < (p.end - p.start) / 2 ? p.index : p.index + 1;
      this.editClips(() => {
        for (const m of refs) this.doc.media[m.id] = m;
        const clips = refs.map(makeClip);
        first = clips[0]!.id;
        this.doc.clips.splice(index, 0, ...clips);
      });
      this.seek(this.placed.find((x) => x.clip.id === first)?.start ?? 0);
    },
    replaceMedia(m: MediaRef) {
      const c = this.clip;
      if (!c) return;
      this.editClips(() => {
        const length = c.out - c.in;
        this.doc.media[m.id] = m;
        c.mediaId = m.id;
        c.in = 0;
        c.out = m.kind === 'image' ? length : Math.min(length, m.duration);
      });
    },
    addAudio(m: MediaRef, at?: number) {
      // With the playhead at the end nothing would be heard, so music starts at the beginning.
      const start = at ?? (this.time < this.duration - 0.5 ? this.time : 0);
      const item: AudioItem = { id: uid(), mediaId: m.id, start, in: 0, out: m.duration, volume: 1, fadeIn: 0, fadeOut: 0 };
      this.edit(() => {
        this.doc.media[m.id] = m;
        this.doc.audio.push(item);
      });
      this.select({ type: 'audio', id: item.id });
    },
    addText() {
      const item: TextItem = { id: uid(), text: 'Your text', start: this.time, duration: 3, x: 0.5, y: 0.5, size: 0.09, color: '#ffffff', style: 'plain', font: 'bold', anim: 'none' };
      // At the very end there is nothing left to put text on, so step back.
      item.start = Math.max(0, Math.min(item.start, this.duration - 1));
      this.edit(() => this.doc.texts.push(item));
      this.select({ type: 'text', id: item.id });
      if (this.time !== item.start) this.seek(item.start);
      this.panel = 'text';
    },
    split(): boolean {
      let id: string | undefined;
      const a = this.audio;
      this.edit(() => {
        id = a ? splitAudio(this.doc, a.id, this.time)?.id : splitClip(this.doc, this.time)?.id;
      });
      if (id) this.select({ type: a ? 'audio' : 'clip', id });
      return !!id;
    },
    duplicate() {
      const { clip, audio, text } = this;
      if (clip)
        this.editClips(() => {
          const copy = { ...structuredCloneSafe(clip), id: uid(), transition: null };
          this.doc.clips.splice(this.doc.clips.indexOf(clip) + 1, 0, copy);
        });
      if (audio) this.edit(() => this.doc.audio.push({ ...audio, id: uid(), start: audio.start + audio.out - audio.in }));
      if (text) this.edit(() => this.doc.texts.push({ ...text, id: uid(), y: clamp(text.y + 0.1, 0, 1) }));
    },
    remove() {
      const id = this.selection?.id;
      if (!id) return;
      if (this.clip)
        this.editClips(() => {
          this.doc.clips = this.doc.clips.filter((c) => c.id !== id);
          if (this.doc.clips[0]) this.doc.clips[0].transition = null;
        });
      else
        this.edit(() => {
          this.doc.audio = this.doc.audio.filter((c) => c.id !== id);
          this.doc.texts = this.doc.texts.filter((c) => c.id !== id);
        });
    },
    move(id: string, to: number) {
      this.editClips(() => moveClip(this.doc, id, to));
      const p = this.placed.find((x) => x.clip.id === id);
      if (p) this.seek(p.start);
    },
  },
});
