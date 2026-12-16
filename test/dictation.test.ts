import { expect, it } from 'vitest';
import { insertAtCaret } from '../src/web/lib/dictation/helpers.js';
import { audioLevelFromPcmBytes } from '../src/web/lib/dictation/level.js';
import {
  type SpeechRecognitionConstructor,
  startLocalRecognition,
} from '../src/web/lib/dictation/speech.js';
import {
  dictationReducer,
  initialDictation,
  resolveLanguage,
} from '../src/web/lib/dictation/state.js';

it('resolves Auto from app locale and honors explicit language overrides', () => {
  expect(resolveLanguage('auto', 'es')).toEqual({
    lang: 'es',
    speech: 'es-ES',
    whisper: 'spanish',
  });
  expect(resolveLanguage('auto', 'en').whisper).toBe('english');
  expect(resolveLanguage('en', 'es').speech).toBe('en-US');
  expect(resolveLanguage('es', 'en').whisper).toBe('spanish');
});
it('handles preparation, bounded progress, listening, transcription, errors and cancel', () => {
  let state = dictationReducer(initialDictation, {
    type: 'phase',
    phase: 'consent',
    engine: 'whisper',
  });
  state = dictationReducer(state, { type: 'phase', phase: 'preparing' });
  expect(state.engine).toBe('whisper');
  expect(dictationReducer(state, { type: 'progress', value: 110 }).progress).toBe(100);
  expect(dictationReducer(state, { type: 'progress', value: Number.NaN }).progress).toBeNull();
  state = dictationReducer(state, { type: 'phase', phase: 'listening' });
  expect(dictationReducer(state, { type: 'progress', value: 50 })).toEqual(state);
  state = dictationReducer(state, { type: 'phase', phase: 'transcribing' });
  state = dictationReducer(state, { type: 'phase', phase: 'error' });
  expect(dictationReducer(state, { type: 'cancel' })).toEqual(initialDictation);
});
it('keeps interim speech preview only while listening', () => {
  let state = dictationReducer(initialDictation, { type: 'phase', phase: 'listening' });
  state = dictationReducer(state, { type: 'interim', value: 'hola parcial' });
  expect(state.interim).toBe('hola parcial');
  expect(dictationReducer(state, { type: 'phase', phase: 'transcribing' }).interim).toBe('');
  expect(dictationReducer(state, { type: 'cancel' })).toEqual(initialDictation);
});

it('measures silence lower than voice-like PCM energy', () => {
  expect(audioLevelFromPcmBytes([])).toBe(0);
  expect(audioLevelFromPcmBytes(new Uint8Array(128).fill(128))).toBe(0);
  const loud = new Uint8Array(128);
  for (let index = 0; index < loud.length; index += 1) loud[index] = index % 2 ? 255 : 0;
  expect(audioLevelFromPcmBytes(loud)).toBe(1);
});

it('builds an authoritative speech snapshot with corrections and multiple interims', () => {
  class LocalRecognition {
    static available = async () => 'available';
    static install = async () => true;
    processLocally = false;
    continuous = false;
    interimResults = false;
    lang = '';
    onresult: ((event: unknown) => void) | null = null;
    onerror = null;
    onend = null;
    start() {}
    stop() {}
    abort() {}
  }
  const snapshots: { finals: string[]; interim: string }[] = [];
  const recognition = startLocalRecognition(
    LocalRecognition as unknown as SpeechRecognitionConstructor,
    'en-US',
    {
      onResult: (snapshot) => snapshots.push(snapshot),
      onError: () => undefined,
      onEnd: () => undefined,
    },
  );
  recognition.onresult?.({
    resultIndex: 0,
    results: [
      { isFinal: true, 0: { transcript: 'First fragment' } },
      { isFinal: false, 0: { transcript: 'partial' } },
      { isFinal: false, 0: { transcript: 'correction' } },
    ],
  });
  expect(snapshots.at(-1)).toEqual({
    finals: ['First fragment'],
    interim: 'partial correction',
  });
  recognition.onresult?.({
    resultIndex: 1,
    results: [
      { isFinal: true, 0: { transcript: 'First fragment' } },
      { isFinal: false, 0: { transcript: '' } },
    ],
  });
  expect(snapshots.at(-1)).toEqual({ finals: ['First fragment'], interim: '' });
});

it('inserts editable transcripts at the selection without sending or losing surrounding text', () => {
  expect(insertAtCaret('Hola mundo', 'buenos días', 4)).toEqual({
    value: 'Hola buenos días mundo',
    caret: 16,
  });
  expect(insertAtCaret('Hello old world', 'new', 6, 9).value).toBe('Hello new world');
  expect(insertAtCaret('Hello', '', 5).value).toBe('Hello');
  expect(insertAtCaret('', 'hola', 0)).toEqual({ value: 'hola', caret: 4 });
});
