import type { PropertyUnit } from '../properties/property-key';
import type { SanctionProcessType } from './entities/sanction-process.entity';

export interface SanctionProcessCodeParts {
  tenantCode: string;
  type: SanctionProcessType;
  property: PropertyUnit;
  year: number;
  number: number;
}

const COLOMBIA_YEAR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Bogota',
  year: 'numeric',
});

/** Agrupación y unidad en un solo bloque (`2` + `1301` → `21301`; sin agrupación, solo la unidad). */
export const propertySegment = ({ section, unit }: PropertyUnit): string =>
  `${section ?? ''}${unit}`.replace(/[^\p{L}\p{N}]/gu, '').toUpperCase();

/** `[NDP]-[TIPO]-[AGRUPACIÓN+UNIDAD]-[AÑO]-[CONSECUTIVO]`, p. ej. `NDP-PSC-21301-2026-1`. */
export const formatSanctionProcessCode = ({
  tenantCode,
  type,
  property,
  year,
  number,
}: SanctionProcessCodeParts): string =>
  [tenantCode, type, propertySegment(property), year, number].join('-');

/** Año calendario en Colombia: el consecutivo reinicia cada 1.º de enero. */
export const sanctionYear = (now: Date = new Date()): number =>
  Number(COLOMBIA_YEAR.format(now));
