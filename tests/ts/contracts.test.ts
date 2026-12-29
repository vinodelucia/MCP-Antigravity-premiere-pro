import { describe, expect, it } from 'vitest';
import {
  BridgeRequestSchema,
  HandshakePayloadSchema,
  LumetriSettingsSchema,
  MutationResultSchema,
  TICKS_PER_SECOND,
  secondsToTicksString,
  secondsToTimecode,
  ticksStringToSeconds,
  timecodeToSeconds
} from '../../src/backend/contracts/index.js';

describe('contracts/time', () => {
  it('converts seconds to exact Premiere ticks and back', () => {
    expect(secondsToTicksString(1)).toBe(TICKS_PER_SECOND.toString());
    expect(ticksStringToSeconds(TICKS_PER_SECOND.toString())).toBeCloseTo(1, 9);
    expect(secondsToTicksString(12.5)).toBe((TICKS_PER_SECOND * 12n + TICKS_PER_SECOND / 2n).toString());
    expect(ticksStringToSeconds(secondsToTicksString(42.125))).toBeCloseTo(42.125, 6);
  });

  it('rejects negative seconds or ticks', () => {
    expect(() => secondsToTicksString(-0.1)).toThrow(RangeError);
    expect(() => ticksStringToSeconds('-1')).toThrow(RangeError);
  });

  it('formats and parses SMPTE timecodes', () => {
    expect(secondsToTimecode(0, 30)).toBe('00:00:00:00');
    expect(secondsToTimecode(3661.5, 30)).toBe('01:01:01:15');
    expect(timecodeToSeconds('01:01:01:15', 30)).toBeCloseTo(3661.5, 6);
    expect(() => timecodeToSeconds('bad', 30)).toThrow();
  });
});

describe('contracts/schemas', () => {
  it('validates handshake payload and bridge requests', () => {
    const hello = HandshakePayloadSchema.parse({
      type: 'hello',
      backend: 'uxp',
      extensionVersion: '4.0.0',
      premiereVersion: '27.0.0',
      token: 'secret',
      capabilities: ['project.read', 'sequence.read']
    });
    expect(hello.backend).toBe('uxp');

    const req = BridgeRequestSchema.parse({
      jsonrpc: '2.0',
      id: 'req-1',
      method: 'sequence.inspect'
    });
    expect(req.params).toEqual({});
  });

  it('validates Lumetri bounds and MutationResult envelope', () => {
    expect(() => LumetriSettingsSchema.parse({ exposure: 10 })).toThrow();
    const res = MutationResultSchema.parse({
      status: 'verified',
      backend: 'cep',
      snapshotName: 'Main__BACKUP_20261222',
      warnings: [],
      verification: { checked: true, summary: 'Clip trimmed' },
      data: { ok: true }
    });
    expect(res.status).toBe('verified');
  });
});
