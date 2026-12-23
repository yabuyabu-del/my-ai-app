/**
 * Encode an AudioBuffer into a standard 16-bit PCM WAV Blob (mono, 16kHz),
 * applying gentle voice peak normalization so quiet speech becomes crisp and clear.
 */
function encodeWavMono16k(buffer: AudioBuffer): {
  blob: Blob;
  durationSec: number;
  rawPeak: number;
  quality: "good" | "quiet" | "silent";
} {
  const targetRate = 16000;
  const numChannels = buffer.numberOfChannels;
  const durationSec = buffer.duration;
  const srcLen = buffer.length;
  const dstLen = Math.max(1, Math.round(durationSec * targetRate));

  // Mix down to mono float32
  const mono = new Float32Array(srcLen);
  for (let ch = 0; ch < numChannels; ch++) {
    const chData = buffer.getChannelData(ch);
    for (let i = 0; i < srcLen; i++) {
      mono[i] += chData[i] / numChannels;
    }
  }

  // Linear resample to 16kHz and measure peak amplitude
  const resampled = new Float32Array(dstLen);
  const ratio = srcLen / dstLen;
  let rawPeak = 0;
  for (let i = 0; i < dstLen; i++) {
    const srcIdx = i * ratio;
    const lo = Math.floor(srcIdx);
    const hi = Math.min(lo + 1, srcLen - 1);
    const frac = srcIdx - lo;
    const val = mono[lo] * (1 - frac) + mono[hi] * frac;
    resampled[i] = val;
    const abs = Math.abs(val);
    if (abs > rawPeak) rawPeak = abs;
  }

  const quality: "good" | "quiet" | "silent" =
    rawPeak < 0.008 ? "silent" : rawPeak < 0.14 ? "quiet" : "good";

  // Gentle peak normalization for audible speech (avoid amplifying pure silence)
  let gain = 1;
  if (rawPeak >= 0.01 && rawPeak < 0.8) {
    gain = Math.min(10, 0.85 / rawPeak);
  }

  const samples = new Int16Array(dstLen);
  for (let i = 0; i < dstLen; i++) {
    const scaled = Math.max(-1, Math.min(1, resampled[i] * gain));
    samples[i] = scaled < 0 ? scaled * 0x8000 : scaled * 0x7fff;
  }

  const byteLength = 44 + samples.length * 2;
  const ab = new ArrayBuffer(byteLength);
  const view = new DataView(ab);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, byteLength - 8, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    view.setInt16(offset, samples[i], true);
  }

  return {
    blob: new Blob([ab], { type: "audio/wav" }),
    durationSec,
    rawPeak,
    quality,
  };
}

export interface ConvertedAudio {
  blob: Blob;
  base64: string;
  mimeType: string;
  objectUrl: string;
  durationSec: number;
  hasSound: boolean;
  quality: "good" | "quiet" | "silent";
  sizeKb: number;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read audio data."));
    reader.readAsDataURL(blob);
  });
}

/**
 * Convert a recorded Blob into a normalized 16kHz mono WAV when supported by Web Audio API.
 * Falls back cleanly to the original Blob if decoding is unavailable.
 */
export async function prepareRecordedAudio(
  rawBlob: Blob,
  fallbackMime: string
): Promise<ConvertedAudio> {
  try {
    const arr = await rawBlob.arrayBuffer();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(arr.slice(0));
        const { blob, durationSec, quality } = encodeWavMono16k(decoded);
        const base64 = await blobToDataUrl(blob);
        return {
          blob,
          base64,
          mimeType: "audio/wav",
          objectUrl: URL.createObjectURL(blob),
          durationSec,
          hasSound: quality !== "silent",
          quality,
          sizeKb: Math.max(1, Math.round(blob.size / 1024)),
        };
      } finally {
        ctx.close().catch(() => {});
      }
    }
  } catch {
    // Fall back to original blob
  }

  const base64 = await blobToDataUrl(rawBlob);
  return {
    blob: rawBlob,
    base64,
    mimeType: fallbackMime || rawBlob.type || "audio/webm",
    objectUrl: URL.createObjectURL(rawBlob),
    durationSec: 0,
    hasSound: rawBlob.size > 1500,
    quality: rawBlob.size > 1500 ? "good" : "silent",
    sizeKb: Math.max(1, Math.round(rawBlob.size / 1024)),
  };
}

/**
 * Downsample Float32 PCM mic frames from `inputSampleRate` to 16kHz mono Int16 LE
 * and encode as base64 for Gemini Live API streaming transcription.
 */
export function float32ToPcm16kBase64(input: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  let samples: Float32Array;
  if (Math.abs(inputSampleRate - targetRate) < 100) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    const outLen = Math.max(1, Math.round(input.length / ratio));
    samples = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
        count++;
      }
      samples[i] = count > 0 ? sum / count : input[Math.min(start, input.length - 1)];
    }
  }

  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const bytes = new Uint8Array(pcm.buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

