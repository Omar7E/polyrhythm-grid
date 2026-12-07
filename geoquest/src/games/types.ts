import type { GameSettings, ModeInfo } from '../../shared/modes';

export interface GameResult {
  score: number;
  accuracy: number;
  durationMs: number;
  right: string[];
  wrong: string[];
  /** Headline numbers for the results screen. */
  lines: { label: string; value: string }[];
  /** Per-item review: country, whether it was right, and a note. */
  review?: { code: string; ok: boolean; note?: string }[];
  extra?: Record<string, number>;
}
export interface GameProps {
  mode: ModeInfo;
  settings: GameSettings;
  seed: number;
  onDone: (r: GameResult) => void;
}
