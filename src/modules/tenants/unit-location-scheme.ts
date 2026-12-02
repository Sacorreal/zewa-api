import { applyDecorators } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';
import { type CsvColumn, normalizeKey } from '../../shared/csv';
import { Trim } from '../../shared/http/transforms';

/**
 * Cómo nombra el conjunto la ubicación de sus unidades privadas: una
 * agrupación opcional («Torre», «Bloque», «Manzana») y la unidad
 * («Apartamento», «Casa», «Local»). Sin agrupación, la unidad se identifica
 * solo por su número.
 */
export interface UnitLocationScheme {
  /** `null`: el conjunto no agrupa sus unidades (un solo nivel). */
  sectionLabel: string | null;
  unitLabel: string;
}

/** Ubicación de una unidad: `section` es `null` en conjuntos de un solo nivel. */
export interface UnitLocation {
  section: string | null;
  unit: string;
}

export const UNIT_LOCATION_LABEL_LENGTH = { min: 2, max: 30 } as const;

export const DEFAULT_UNIT_LOCATION_SCHEME: UnitLocationScheme = {
  sectionLabel: 'Torre',
  unitLabel: 'Apartamento',
};

const LABEL_PATTERN = /^[\p{L}\p{N}]+(?: [\p{L}\p{N}]+)*$/u;

export const hasSections = ({ sectionLabel }: UnitLocationScheme): boolean =>
  sectionLabel !== null;

/** «Manzana 3 - Casa 12» o, sin agrupación, «Casa 12». */
export function formatUnitLocation(
  { sectionLabel, unitLabel }: UnitLocationScheme,
  { section, unit }: UnitLocation,
): string {
  const unitPart = `${unitLabel} ${unit}`;
  return sectionLabel && section !== null
    ? `${sectionLabel} ${section} - ${unitPart}`
    : unitPart;
}

/** Columnas de un CSV que ubican la unidad (encabezados según los nombres del conjunto). */
export interface UnitLocationColumns {
  section: string | null;
  unit: string;
}

export function unitLocationColumnKeys(
  scheme: UnitLocationScheme,
): UnitLocationColumns {
  return {
    section: scheme.sectionLabel ? normalizeKey(scheme.sectionLabel) : null,
    unit: normalizeKey(scheme.unitLabel),
  };
}

/** Columnas de ubicación de las plantillas (estructura, coeficientes y censo). */
export function unitLocationCsvColumns(
  scheme: UnitLocationScheme,
  purpose: string,
): CsvColumn[] {
  const keys = unitLocationColumnKeys(scheme);
  const unitColumn: CsvColumn = {
    key: keys.unit,
    required: true,
    description: `${scheme.unitLabel} ${purpose}.`,
  };
  return keys.section && scheme.sectionLabel
    ? [
        {
          key: keys.section,
          required: true,
          description: `${scheme.sectionLabel} ${purpose}.`,
        },
        unitColumn,
      ]
    : [unitColumn];
}

/** Cambios parciales del esquema: `undefined` conserva el valor de `base`. */
export interface UnitLocationSchemeChanges {
  unitSectionLabel?: string | null;
  unitLabel?: string;
}

export const mergeUnitLocationScheme = (
  base: UnitLocationScheme,
  { unitSectionLabel, unitLabel }: UnitLocationSchemeChanges,
): UnitLocationScheme => ({
  sectionLabel:
    unitSectionLabel === undefined ? base.sectionLabel : unitSectionLabel,
  unitLabel: unitLabel ?? base.unitLabel,
});

/** Problema del esquema que los decoradores no ven (relación entre los dos nombres). */
export function unitLocationSchemeError(
  scheme: UnitLocationScheme,
): string | null {
  const { section, unit } = unitLocationColumnKeys(scheme);
  return section === unit
    ? 'La agrupación y la unidad deben tener nombres distintos.'
    : null;
}

/** Nombre de un nivel de ubicación (agrupación o unidad), en texto libre. */
export const UnitLocationLabel = (level: 'agrupación' | 'unidad') =>
  applyDecorators(
    Trim(),
    IsString({ message: `El nombre de la ${level} es obligatorio.` }),
    Length(UNIT_LOCATION_LABEL_LENGTH.min, UNIT_LOCATION_LABEL_LENGTH.max, {
      message: `El nombre de la ${level} debe tener entre ${UNIT_LOCATION_LABEL_LENGTH.min} y ${UNIT_LOCATION_LABEL_LENGTH.max} caracteres.`,
    }),
    Matches(LABEL_PATTERN, {
      message: `El nombre de la ${level} solo admite letras, números y espacios.`,
    }),
  );
