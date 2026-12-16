import { joinPcmChunks } from './helpers';
import { audioLevelFromPcmBytes } from './level';

export type AudioLevelListener = (level: number) => void;
export type AudioLevelSubscriber = (listener: AudioLevelListener) => () => void;

export interface PcmCapture {
  stop: () => Promise<Float32Array>;
  cancel: () => Promise<void>;
  subscribeLevel: AudioLevelSubscriber;
}

export interface AudioLevelMonitor {
  cancel: () => Promise<void>;
  subscribeLevel: AudioLevelSubscriber;
}

interface LevelMeter {
  close: () => void;
  subscribeLevel: AudioLevelSubscriber;
}

function createLevelMeter(context: AudioContext, source: MediaStreamAudioSourceNode): LevelMeter {
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  const output = context.createGain();
  output.gain.value = 0;
  source.connect(analyser);
  analyser.connect(output);
  output.connect(context.destination);
  const samples = new Uint8Array(analyser.fftSize);
  const listeners = new Set<AudioLevelListener>();
  let frame = 0;
  let closed = false;
  let smoothed = 0;
  const publish = () => {
    if (closed) return;
    analyser.getByteTimeDomainData(samples);
    const instant = audioLevelFromPcmBytes(samples);
    smoothed = instant > smoothed ? instant : smoothed * 0.78 + instant * 0.22;
    const level = smoothed < 0.015 ? 0 : smoothed;
    for (const listener of listeners) listener(level);
    frame = requestAnimationFrame(publish);
  };
  frame = requestAnimationFrame(publish);
  return {
    subscribeLevel(listener) {
      listeners.add(listener);
      listener(smoothed);
      return () => listeners.delete(listener);
    },
    close() {
      closed = true;
      cancelAnimationFrame(frame);
      listeners.clear();
      analyser.disconnect();
      output.disconnect();
    },
  };
}

function micStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
}

function resample(input: Float32Array, sourceRate: number, targetRate: number): Float32Array {
  if (sourceRate === targetRate) return input.slice();
  const ratio = sourceRate / targetRate;
  const output = new Float32Array(Math.round(input.length / ratio));
  for (let index = 0; index < output.length; index += 1) {
    const start = index * ratio;
    const end = Math.min(input.length, (index + 1) * ratio);
    let sum = 0;
    for (let sourceIndex = Math.floor(start); sourceIndex < end; sourceIndex += 1) {
      const overlap = Math.min(end, sourceIndex + 1) - Math.max(start, sourceIndex);
      sum += (input[sourceIndex] ?? 0) * overlap;
    }
    output[index] = end > start ? sum / (end - start) : 0;
  }
  return output;
}

export async function startAudioLevelMonitor(): Promise<AudioLevelMonitor> {
  const stream = await micStream();
  let context: AudioContext | null = null;
  try {
    context = new AudioContext();
    void context.resume().catch(() => undefined);
    const source = context.createMediaStreamSource(stream);
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(mute);
    mute.connect(context.destination);
    const meter = createLevelMeter(context, source);
    let stopped = false;
    const cleanup = async () => {
      if (stopped) return;
      stopped = true;
      meter.close();
      source.disconnect();
      mute.disconnect();
      for (const track of stream.getTracks()) track.stop();
      if (context?.state !== 'closed') await context?.close();
    };
    return {
      cancel: cleanup,
      subscribeLevel: meter.subscribeLevel,
    };
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    if (context && context.state !== 'closed') await context.close();
    throw error;
  }
}

export async function startPcmCapture(): Promise<PcmCapture> {
  const stream = await micStream();
  let context: AudioContext | null = null;
  try {
    context = new AudioContext({ sampleRate: 16_000 });
    void context.resume().catch(() => undefined);
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const mute = context.createGain();
    const meter = createLevelMeter(context, source);
    const chunks: Float32Array[] = [];
    let stopped = false;
    mute.gain.value = 0;
    processor.onaudioprocess = (event) => {
      const samples = event.inputBuffer.getChannelData(0);
      chunks.push(resample(samples, context?.sampleRate ?? 16_000, 16_000));
    };
    source.connect(processor);
    processor.connect(mute);
    mute.connect(context.destination);
    const cleanup = async () => {
      if (stopped) return;
      stopped = true;
      meter.close();
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      mute.disconnect();
      for (const track of stream.getTracks()) track.stop();
      if (context?.state !== 'closed') await context?.close();
    };
    return {
      stop: async () => {
        await cleanup();
        return joinPcmChunks(chunks);
      },
      cancel: async () => {
        chunks.length = 0;
        await cleanup();
      },
      subscribeLevel: meter.subscribeLevel,
    };
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    if (context && context.state !== 'closed') await context.close();
    throw error;
  }
}
