// A short list of typical names (api, mail, blog…) checked over DNS, plus the
// domain itself. Finds names that only a wildcard certificate covers.
import type { NameSet } from '../../shared/names';
import type { SourceEvent } from '../../shared/types';
import { addresses, COMMON_NAMES, doh } from '../dns';
import { sourceEvent, type Emit } from './event';

const ev = (state: SourceEvent['state'], text: string, detail?: string) => sourceEvent('dns', state, text, detail);

const PROGRESS_EVERY = 12;

export async function fromCommonNames(domain: string, into: NameSet, emit: Emit): Promise<SourceEvent> {
  // A domain that answers for any name (wildcard DNS) would fill the list with false hits.
  const probe = await doh(`zz-${crypto.randomUUID().slice(0, 8)}.${domain}`);
  if (addresses(probe).length)
    return ev('off', 'El dominio responde a cualquier nombre (DNS comodín): se omite', 'omitido');

  // The domain itself is always listed when it resolves, even if no certificate source answered.
  const apex = await doh(domain);
  if (apex.status === 0 && addresses(apex).length) into.add(domain, null, 'dns');

  const total = COMMON_NAMES.length;
  let done = 0;
  let found = 0;
  await Promise.all(
    COMMON_NAMES.map(async (label) => {
      const name = `${label}.${domain}`;
      const r = await doh(name);
      if (r.status === 0 && addresses(r).length) {
        found++;
        into.add(name, null, 'dns');
      }
      done++;
      if (done % PROGRESS_EVERY === 0 && done < total) emit(ev('wait', 'Probando por DNS', `${done} / ${total}`));
    }),
  );
  return ev('ok', found ? `${found} de ${total} existen` : `Ninguno de ${total} existe`, 'ok');
}
