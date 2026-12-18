// What every discovery source reports to the page while it works.
import type { SourceEvent, SourceId } from '../../shared/types';

export type Emit = (e: SourceEvent) => void;

export const sourceEvent = (id: SourceId, state: SourceEvent['state'], text: string, detail = ''): SourceEvent => ({
  type: 'source',
  id,
  state,
  text,
  detail,
});

/** 12345 → «12.345». */
export const fmt = (n: number) => n.toLocaleString('es-ES');

/** «ok» on the first try, «2.º intento» after that. */
export const tries = (i: number) => (i === 0 ? 'ok' : `${i + 1}.º intento`);
