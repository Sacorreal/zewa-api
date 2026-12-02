import { plainToInstance } from 'class-transformer';
import type { ValidatedCsvRow } from '../../shared/csv';
import { PropertyRelation } from '../properties/entities/property-occupant.entity';
import {
  type Property,
  PropertyOccupancy,
} from '../properties/entities/property.entity';
import { propertyKey } from '../properties/property-key';
import { UnitLocationCsv } from '../properties/unit-location/unit-location-csv';
import { DEFAULT_UNIT_LOCATION_SCHEME } from '../tenants/unit-location-scheme';
import {
  type CensusImportContext,
  planCensusImport,
} from './census-import.plan';
import { CensusRowDto } from './dto/occupant.dto';

const property = (
  id: string,
  section: string,
  unit: string,
  occupancy: PropertyOccupancy | null = null,
) => ({ id, section, unit, occupancy }) as Property;

const P101 = property('p-101', '1', '101');
const P102 = property('p-102', '1', '102', PropertyOccupancy.Vacant);

const context = (
  overrides: Partial<CensusImportContext> = {},
): CensusImportContext => ({
  properties: new Map([P101, P102].map((p) => [propertyKey(p), p])),
  location: new UnitLocationCsv(DEFAULT_UNIT_LOCATION_SCHEME),
  platformEmails: new Set(),
  propertiesWithLessees: new Set(),
  ...overrides,
});

let nextLine = 2;
const row = (
  values: Record<string, string>,
): ValidatedCsvRow<CensusRowDto> => ({
  line: nextLine++,
  value: plainToInstance(CensusRowDto, {
    section: '1',
    unit: '101',
    firstName: 'Ana',
    lastName: 'Pérez',
    email: 'ana@correo.co',
    relation: 'PROPIETARIO',
    ...values,
  }),
});

const messages = (errors: { line?: number; message: string }[]) =>
  errors.map(({ line, message }) => `${line}: ${message}`);

describe('planCensusImport', () => {
  beforeEach(() => {
    nextLine = 2;
  });

  it('sin ocupación y con arrendatarios deja el inmueble arrendado', () => {
    const { plan, errors } = planCensusImport(
      [row({}), row({ relation: 'arrendatario', email: 'luis@correo.co' })],
      context(),
    );

    expect(errors).toEqual([]);
    expect(plan.occupancy.get('p-101')).toBe(PropertyOccupancy.Leased);
    expect(plan.entries).toEqual([
      expect.objectContaining({
        propertyId: 'p-101',
        relation: PropertyRelation.Owner,
        email: 'ana@correo.co',
      }),
      expect.objectContaining({ relation: PropertyRelation.Lessee }),
    ]);
  });

  it('sin ocupación ni arrendatarios conserva la registrada o queda habitado por el propietario', () => {
    const { plan } = planCensusImport(
      [row({}), row({ unit: '102' })],
      context(),
    );
    expect(plan.occupancy.get('p-101')).toBe(PropertyOccupancy.OwnerOccupied);
    expect(plan.occupancy.get('p-102')).toBe(PropertyOccupancy.Vacant);
  });

  it('valida existencia del inmueble, duplicados y usuarios de plataforma', () => {
    const { errors } = planCensusImport(
      [
        row({ unit: '999' }),
        row({}),
        row({ email: 'ANA@correo.co ' }),
        row({ email: 'root@zewa.co' }),
      ],
      context({ platformEmails: new Set(['root@zewa.co']) }),
    );
    expect(messages(errors)).toEqual([
      '2: Torre 1 - Apartamento 999 no está en la estructura del conjunto.',
      '4: La misma persona y relación ya aparece en la fila 3 para este inmueble.',
      '5: El correo pertenece a un usuario de la plataforma; usa otro correo.',
    ]);
  });

  it('la ocupación debe coincidir entre filas del mismo inmueble', () => {
    const { errors } = planCensusImport(
      [
        row({ occupancy: 'PROPIETARIO' }),
        row({ email: 'b@correo.co', occupancy: 'desocupado' }),
      ],
      context(),
    );
    expect(messages(errors)).toEqual([
      '3: La ocupación no coincide con la de la fila 2 para el mismo inmueble.',
    ]);
  });

  it('no admite arrendatarios si la ocupación indicada no es arrendado', () => {
    const { errors } = planCensusImport(
      [
        row({ occupancy: 'propietario' }),
        row({
          relation: 'ARRENDATARIO',
          email: 'b@correo.co',
          occupancy: 'propietario',
        }),
      ],
      context(),
    );
    expect(messages(errors)).toEqual([
      '3: Hay arrendatarios, pero la ocupación del inmueble es «habitado por el propietario».',
    ]);
  });

  it('no deja como desocupado un inmueble que ya tiene arrendatarios', () => {
    const { errors } = planCensusImport(
      [row({ occupancy: 'DESOCUPADO' })],
      context({ propertiesWithLessees: new Set(['p-101']) }),
    );
    expect(messages(errors)).toEqual([
      '2: El inmueble ya tiene arrendatarios registrados; no puede quedar «desocupado».',
    ]);
  });
});
