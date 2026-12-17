/**
 * Premiere Pro canonical time constants and conversion utilities.
 * Premiere internally stores sequence/clip time in 254,016,000,000 ticks per second.
 */
export const TICKS_PER_SECOND = 254016000000n;
const MICROSECONDS_PER_SECOND = 1_000_000;
const TICKS_PER_MICROSECOND = 254016n; // 254016000000 / 1_000_000

/**
 * Converts floating-point seconds into an exact Premiere Pro tick string.
 */
export function secondsToTicksString(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError(`Seconds must be a finite non-negative number, got: ${seconds}`);
  }
  const micros = BigInt(Math.round(seconds * MICROSECONDS_PER_SECOND));
  return (micros * TICKS_PER_MICROSECOND).toString();
}

/**
 * Converts a Premiere Pro tick string into floating-point seconds.
 */
export function ticksStringToSeconds(ticks: string | number | bigint): number {
  const bigTicks = typeof ticks === 'bigint' ? ticks : BigInt(String(ticks).trim());
  if (bigTicks < 0n) {
    throw new RangeError(`Ticks must be non-negative, got: ${ticks}`);
  }
  const wholeSeconds = bigTicks / TICKS_PER_SECOND;
  const remainder = bigTicks % TICKS_PER_SECOND;
  return Number(wholeSeconds) + Number(remainder) / Number(TICKS_PER_SECOND);
}

/**
 * Formats seconds as SMPTE non-drop-frame timecode (HH:MM:SS:FF).
 */
export function secondsToTimecode(seconds: number, fps = 30): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError(`Seconds must be a finite non-negative number, got: ${seconds}`);
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`FPS must be positive, got: ${fps}`);
  }
  const totalFrames = Math.round(seconds * fps);
  const roundedFps = Math.round(fps);
  const frames = totalFrames % roundedFps;
  const totalSeconds = Math.floor(totalFrames / roundedFps);
  const secs = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const mins = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

/**
 * Parses SMPTE timecode (HH:MM:SS:FF or HH:MM:SS;FF) into seconds.
 */
export function timecodeToSeconds(timecode: string, fps = 30): number {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new RangeError(`FPS must be positive, got: ${fps}`);
  }
  const match = timecode.trim().match(/^(\d{2}):(\d{2}):(\d{2})[:;](\d{2})$/);
  if (!match) {
    throw new Error(`Invalid timecode format "${timecode}". Expected HH:MM:SS:FF.`);
  }
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  const frames = Number(match[4]);
  const baseSeconds = hours * 3600 + mins * 60 + secs;
  return baseSeconds + frames / fps;
}
