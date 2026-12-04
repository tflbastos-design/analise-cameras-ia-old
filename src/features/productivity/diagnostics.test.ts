import { describe, expect, it } from 'vitest';
import { detectorState } from './diagnostics';
describe('Diagnóstico de recebimento', () => {
  it('não confirma conexão sem amostra recebida', () => { expect(detectorState(null, '2026-12-04T16:00:00Z')).toBe('never'); });
  it('confirma sinal recente até 60 segundos e indica interrupção depois', () => {
    expect(detectorState('2026-12-04T15:59:00Z', '2026-12-04T16:00:00Z')).toBe('receiving');
    expect(detectorState('2026-12-04T15:58:59Z', '2026-12-04T16:00:00Z')).toBe('stale');
  });
  it('não confirma conexão com data inválida', () => { expect(detectorState('invalid', '2026-12-04T16:00:00Z')).toBe('never'); });
});
