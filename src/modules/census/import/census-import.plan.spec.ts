import type { CsvRow } from '../../../shared/csv';
import {
  HouseholdKinship,
  PropertyRelation,
} from '../../properties/entities/property-occupant.entity';
import {
  type Property,
  PropertyOccupancy,
} from '../../properties/entities/property.entity';
import { propertyKey } from '../../properties/property-key';
import { UnitLocationCsv } from '../../properties/unit-location/unit-location-csv';
import { DEFAULT_UNIT_LOCATION_SCHEME } from '../../tenants/unit-location-scheme';
import { PetKind } from '../entities/property-pet.entity';
import { VehicleKind } from '../entities/property-vehicle.entity';
import { readCensusRows } from './census-csv';
import {
  type CensusImportContext,
  planCensusImport,
} from './census-import.plan';

const property = (
  id: string,
  unit: string,
  occupancy: PropertyOccupancy | null = null,
) =>
  ({
    id,
    section: '1',
    unit,
    occupancy,
    managedByAgency: false,
    agencyName: null,
  }) as Property;

const P101 = property('p-101', '101');
const P102 = property('p-102', '102', PropertyOccupancy.Vacant);
const location = new UnitLocationCsv(DEFAULT_UNIT_LOCATION_SCHEME);

const context = (
  overrides: Partial<CensusImportContext> = {},
): CensusImportContext => ({
  properties: new Map([P101, P102].map((p) => [propertyKey(p), p])),
  location,
  platformEmails: new Set(),
  registeredRelations: new Map(),
  registeredPlates: new Map(),
  ...overrides,
});

const OWNER = {
  tipo_registro: 'PROPIETARIO',
  nombres: 'Ana',
  apellidos: 'Pérez',
  correo: 'ana@correo.co',
};

/** Filas del CSV (línea 2 en adelante) con la unidad 1-101 por defecto. */
const csv = (...rows: Record<string, string>[]): CsvRow[] =>
  rows.map((values, index) => ({
    line: index + 2,
    values: { torre: '1', apartamento: '101', ...values },
  }));

function plan(rows: CsvRow[], overrides: Partial<CensusImportContext> = {}) {
  const read = readCensusRows(rows, location);
  const planned = planCensusImport(read.rows, context(overrides));
  return {
    plan: planned.plan,
    messages: [...read.errors, ...planned.errors].map(
      ({ line, message }) => `${line}: ${message}`,
    ),
  };
}

describe('readCensusRows + planCensusImport', () => {
  it('sin ocupación y con arrendatarios deja el inmueble arrendado', () => {
    const result = plan(
      csv(OWNER, {
        tipo_registro: 'arrendatario',
        nombres: 'Luis',
        apellidos: 'Gómez',
        correo: 'luis@correo.co',
        fecha_llegada: '15/03/2024',
      }),
    );

    expect(result.messages).toEqual([]);
    expect(result.plan.households.get('p-101')).toEqual({
      occupancy: PropertyOccupancy.Leased,
    });
    expect(result.plan.entries).toEqual([
      expect.objectContaining({
        propertyId: 'p-101',
        relation: PropertyRelation.Owner,
        email: 'ana@correo.co',
      }),
      expect.objectContaining({
        relation: PropertyRelation.Lessee,
        details: { arrivalOn: '2024-03-15', kinship: null },
      }),
    ]);
  });

  it('registra residentes con parentesco, teléfonos y fecha de nacimiento', () => {
    const result = plan(
      csv(OWNER, {
        tipo_registro: 'Residente',
        nombres: 'Sofía',
        apellidos: 'Pérez',
        correo: 'sofia@correo.co',
        celular: '3001112233',
        telefono_1: '6011234567',
        fecha_nacimiento: '2010-05-20',
        parentesco: 'hija',
      }),
    );

    expect(result.messages).toEqual([]);
    expect(result.plan.households.get('p-101')).toEqual({
      occupancy: PropertyOccupancy.OwnerOccupied,
    });
    expect(result.plan.entries[1]).toMatchObject({
      relation: PropertyRelation.Resident,
      profile: {
        phone: '3001112233',
        landlinePhone: '6011234567',
        alternatePhone: null,
        birthDate: '2010-05-20',
      },
      details: { arrivalOn: null, kinship: HouseholdKinship.Child },
    });
  });

  it('vehículos y mascotas reemplazan los de su unidad; sin filas, no se tocan', () => {
    const result = plan(
      csv(
        {
          tipo_registro: 'VEHICULO',
          clase_vehiculo: 'carro',
          marca: 'Mazda',
          placa: 'abc-123',
        },
        { tipo_registro: 'vehículo', clase_vehiculo: 'Bicicleta' },
        {
          tipo_registro: 'MASCOTA',
          tipo_mascota: 'perro',
          nombre_mascota: 'Toby',
        },
        { tipo_registro: 'mascota', tipo_mascota: 'pez', cantidad: '3' },
      ),
    );

    expect(result.messages).toEqual([]);
    expect(result.plan.households.size).toBe(0);
    expect(result.plan.vehicles.get('p-101')).toEqual([
      {
        kind: VehicleKind.Car,
        brand: 'Mazda',
        model: null,
        color: null,
        plate: 'ABC123',
      },
      {
        kind: VehicleKind.Bicycle,
        brand: null,
        model: null,
        color: null,
        plate: null,
      },
    ]);
    expect(result.plan.pets.get('p-101')).toEqual([
      { kind: PetKind.Dog, breed: null, name: 'Toby', quantity: 1 },
      { kind: PetKind.Fish, breed: null, name: null, quantity: 3 },
    ]);
    expect(result.plan.vehicles.has('p-102')).toBe(false);
  });

  it('rechaza tipos desconocidos y columnas que no aplican al tipo', () => {
    const result = plan(
      csv(
        { tipo_registro: 'visitante' },
        { ...OWNER, parentesco: 'hijo' },
        { tipo_registro: 'MASCOTA', tipo_mascota: 'gato', placa: 'ABC123' },
      ),
    );
    expect(result.messages).toEqual([
      '2: Indica el tipo de registro: PROPIETARIO, ARRENDATARIO, RESIDENTE, VEHICULO o MASCOTA.',
      '3: Esta columna no aplica a un propietario; déjala vacía.',
      '4: Esta columna no aplica a una mascota; déjala vacía.',
    ]);
  });

  it('exige la placa a carros y no la repite en el archivo ni en otra unidad', () => {
    const result = plan(
      csv(
        { tipo_registro: 'VEHICULO', clase_vehiculo: 'moto' },
        { tipo_registro: 'VEHICULO', clase_vehiculo: 'carro', placa: 'XYZ987' },
        {
          tipo_registro: 'VEHICULO',
          clase_vehiculo: 'carro',
          placa: 'xyz 987',
        },
        { tipo_registro: 'VEHICULO', clase_vehiculo: 'carro', placa: 'QWE456' },
      ),
      { registeredPlates: new Map([['QWE456', 'p-102']]) },
    );
    expect(result.messages).toEqual([
      '2: Indica la placa: de 4 a 10 letras o números (obligatoria para carros, motos y camionetas).',
      '4: La placa XYZ987 ya aparece en la fila 3.',
      '5: La placa QWE456 ya está registrada en otra unidad del conjunto.',
    ]);
  });

  it('una placa puede pasar a otra unidad si el archivo reemplaza los vehículos de la anterior', () => {
    const result = plan(
      csv(
        { tipo_registro: 'VEHICULO', clase_vehiculo: 'carro', placa: 'QWE456' },
        {
          apartamento: '102',
          tipo_registro: 'VEHICULO',
          clase_vehiculo: 'bicicleta',
        },
      ),
      { registeredPlates: new Map([['QWE456', 'p-102']]) },
    );
    expect(result.messages).toEqual([]);
  });

  it('valida existencia del inmueble, duplicados y usuarios de plataforma', () => {
    const result = plan(
      csv(
        { ...OWNER, apartamento: '999' },
        OWNER,
        { ...OWNER, correo: 'ANA@correo.co ' },
        { ...OWNER, correo: 'root@zewa.co' },
      ),
      { platformEmails: new Set(['root@zewa.co']) },
    );
    expect(result.messages).toEqual([
      '2: Torre 1 - Apartamento 999 no está en la estructura del conjunto.',
      '4: La misma persona y relación ya aparece en la fila 3 para esta unidad.',
      '5: El correo pertenece a un usuario de la plataforma; usa otro correo.',
    ]);
  });

  it('ocupación e inmobiliaria deben coincidir entre filas de la misma unidad', () => {
    const result = plan(
      csv(
        { ...OWNER, ocupacion: 'PROPIETARIO', inmobiliaria: 'si' },
        {
          tipo_registro: 'MASCOTA',
          tipo_mascota: 'gato',
          ocupacion: 'desocupado',
        },
        { tipo_registro: 'MASCOTA', tipo_mascota: 'gato', inmobiliaria: 'NO' },
      ),
    );
    expect(result.messages).toEqual([
      '3: El valor no coincide con el de la fila 2 para la misma unidad.',
      '4: El valor no coincide con el de la fila 2 para la misma unidad.',
    ]);
  });

  it('el nombre de la inmobiliaria la marca; con NO es un error', () => {
    const marked = plan(
      csv({ ...OWNER, nombre_inmobiliaria: 'Inmobiliaria Andes' }),
    );
    expect(marked.plan.households.get('p-101')?.agency).toEqual({
      managedByAgency: true,
      agencyName: 'Inmobiliaria Andes',
    });

    const contradictory = plan(
      csv({ ...OWNER, inmobiliaria: 'no', nombre_inmobiliaria: 'Andes' }),
    );
    expect(contradictory.messages).toEqual([
      '2: El nombre de la inmobiliaria solo aplica si el inmueble lo administra una inmobiliaria.',
    ]);
  });

  it('no admite arrendatarios sin arrendar ni residentes en un inmueble desocupado', () => {
    const lessees = plan(
      csv(
        { ...OWNER, ocupacion: 'propietario' },
        {
          tipo_registro: 'ARRENDATARIO',
          nombres: 'Luis',
          apellidos: 'Gómez',
          correo: 'b@correo.co',
        },
      ),
    );
    expect(lessees.messages).toEqual([
      '3: Hay arrendatarios, pero la ocupación del inmueble es «habitado por el propietario».',
    ]);

    const residents = plan(
      csv({
        apartamento: '102',
        tipo_registro: 'RESIDENTE',
        nombres: 'Sofía',
        apellidos: 'Pérez',
        correo: 'sofia@correo.co',
      }),
    );
    expect(residents.messages).toEqual([
      '2: Hay residentes, pero la ocupación del inmueble es «desocupado».',
    ]);
  });

  it('no deja como desocupado un inmueble que ya tiene arrendatarios', () => {
    const result = plan(csv({ ...OWNER, ocupacion: 'DESOCUPADO' }), {
      registeredRelations: new Map([
        ['p-101', new Set([PropertyRelation.Lessee])],
      ]),
    });
    expect(result.messages).toEqual([
      '2: El inmueble ya tiene arrendatarios registrados; no puede quedar «desocupado».',
    ]);
  });
});
