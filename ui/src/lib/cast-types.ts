/** Mirrors `GET /api/cast` (src/api/cast.ts). */
export type Language = "hi" | "en";
export interface CastRow { who: string; voices: { en?: string; hi?: string }; style: string }
export interface CastVoice { id: string; name: string; says: string; language: Language }
export interface CastView { series: Array<{ id: string; rows: CastRow[]; problems: { en?: string; hi?: string } }>; voices: CastVoice[] }
