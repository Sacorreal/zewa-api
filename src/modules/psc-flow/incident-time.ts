/** Cómo se conoce la hora del hecho. */
export enum IncidentTimeKind {
  Exact = 'EXACT',
  Range = 'RANGE',
  Unknown = 'UNKNOWN',
}

export interface IncidentTime {
  kind: IncidentTimeKind;
  /** `HH:MM` (24 h): la hora exacta o el inicio de la franja. */
  from: string | null;
  /** `HH:MM` (24 h): fin de la franja. */
  to: string | null;
}

export const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Mensaje del primer problema, o `null` si la hora es coherente. */
export function incidentTimeError({
  kind,
  from,
  to,
}: IncidentTime): string | null {
  const valid = (value: string | null) =>
    value !== null && CLOCK_TIME_PATTERN.test(value);
  switch (kind) {
    case IncidentTimeKind.Exact:
      if (!valid(from)) return 'Indica la hora del hecho.';
      return to === null ? null : 'Una hora exacta no lleva hora de fin.';
    case IncidentTimeKind.Range:
      if (!valid(from) || !valid(to)) {
        return 'Indica la hora de inicio y de fin de la franja.';
      }
      return from === to
        ? 'La franja debe tener horas de inicio y fin distintas.'
        : null;
    case IncidentTimeKind.Unknown:
      return from === null && to === null
        ? null
        : 'Una hora no determinada no lleva horas.';
  }
}

/** «3:00 p. m.», «1:00 a. m.», «12:30 p. m.». */
export function formatClockTime(value: string): string {
  const [hours, minutes] = value.split(':').map(Number);
  const suffix = hours < 12 ? 'a. m.' : 'p. m.';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/** Artículo de la hora: «la 1:00» frente a «las 3:00». */
const withArticle = (value: string): string => {
  const hour12 = Number(value.split(':')[0]) % 12 || 12;
  return `${hour12 === 1 ? 'la' : 'las'} ${formatClockTime(value)}`;
};

/**
 * [HORA HECHO] redactada: «a las 3:00 p. m.», «entre la 1:00 a. m. y las
 * 3:00 a. m.» o «en hora no determinada».
 */
export function describeIncidentTime({ kind, from, to }: IncidentTime): string {
  if (kind === IncidentTimeKind.Exact && from) return `a ${withArticle(from)}`;
  if (kind === IncidentTimeKind.Range && from && to) {
    return `entre ${withArticle(from)} y ${withArticle(to)}`;
  }
  return 'en hora no determinada';
}
