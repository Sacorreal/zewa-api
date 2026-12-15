import {
  type CsvColumn,
  type CsvRow,
  type CsvRowError,
  normalizeKey,
  validateCsvRows,
} from '../../../shared/csv';
import { PropertyRelation } from '../../properties/entities/property-occupant.entity';
import type { UnitLocationCsv } from '../../properties/unit-location/unit-location-csv';
import { CensusUnitRowDto, RegisterOccupantDto } from '../dto/occupant.dto';
import { PetDto } from '../dto/pet.dto';
import { VehicleDto } from '../dto/vehicle.dto';
import {
  RELATION_DETAIL_FIELDS,
  type RelationDetailField,
} from '../occupant-relation-rules';

/**
 * Plantilla del censo: una fila por registro. `tipo_registro` dice qué es
 * (persona, vehículo o mascota) y cada fila llena solo las columnas de su
 * tipo, más la ubicación de la unidad y, opcionales, su ocupación e
 * inmobiliaria.
 */
export enum CensusRecordType {
  Owner = 'OWNER',
  Lessee = 'LESSEE',
  Resident = 'RESIDENT',
  Vehicle = 'VEHICLE',
  Pet = 'PET',
}

const RECORD_TYPE_ALIASES: Record<string, CensusRecordType> = {
  propietario: CensusRecordType.Owner,
  propietaria: CensusRecordType.Owner,
  owner: CensusRecordType.Owner,
  arrendatario: CensusRecordType.Lessee,
  arrendataria: CensusRecordType.Lessee,
  inquilino: CensusRecordType.Lessee,
  inquilina: CensusRecordType.Lessee,
  lessee: CensusRecordType.Lessee,
  residente: CensusRecordType.Resident,
  habitante: CensusRecordType.Resident,
  resident: CensusRecordType.Resident,
  vehiculo: CensusRecordType.Vehicle,
  vehicle: CensusRecordType.Vehicle,
  mascota: CensusRecordType.Pet,
  pet: CensusRecordType.Pet,
};

const RECORD_TYPE_COLUMN = 'tipo_registro';

/** Columnas de la unidad, válidas en cualquier fila. */
const UNIT_COLUMNS = {
  occupancy: 'ocupacion',
  managedByAgency: 'inmobiliaria',
  agencyName: 'nombre_inmobiliaria',
} as const;

const PERSON_COLUMNS = {
  firstName: 'nombres',
  lastName: 'apellidos',
  documentType: 'tipo_documento',
  documentNumber: 'numero_documento',
  email: 'correo',
  phone: 'celular',
  landlinePhone: 'telefono_1',
  alternatePhone: 'telefono_2',
  birthDate: 'fecha_nacimiento',
} as const;

const RELATION_DETAIL_COLUMNS: Record<RelationDetailField, string> = {
  arrivalOn: 'fecha_llegada',
  kinship: 'parentesco',
};

const VEHICLE_COLUMNS = {
  kind: 'clase_vehiculo',
  brand: 'marca',
  model: 'modelo',
  color: 'color',
  plate: 'placa',
} as const;

const PET_COLUMNS = {
  kind: 'tipo_mascota',
  breed: 'raza',
  name: 'nombre_mascota',
  quantity: 'cantidad',
} as const;

/** Columnas de la plantilla después de la ubicación (orden del formato del conjunto). */
const RECORD_CSV_COLUMNS: readonly CsvColumn[] = [
  {
    key: RECORD_TYPE_COLUMN,
    required: true,
    aliases: ['relacion'],
    description: 'PROPIETARIO, ARRENDATARIO, RESIDENTE, VEHICULO o MASCOTA.',
  },
  {
    key: UNIT_COLUMNS.occupancy,
    required: false,
    description:
      'Unidad: PROPIETARIO, ARRENDATARIO o DESOCUPADO (quién la habita).',
  },
  {
    key: UNIT_COLUMNS.managedByAgency,
    required: false,
    description: 'Unidad: SI o NO, si la administra una inmobiliaria.',
  },
  {
    key: UNIT_COLUMNS.agencyName,
    required: false,
    description: 'Unidad: nombre de la inmobiliaria.',
  },
  {
    key: PERSON_COLUMNS.firstName,
    required: false,
    description: 'Persona: nombres (obligatorio).',
  },
  {
    key: PERSON_COLUMNS.lastName,
    required: false,
    description: 'Persona: apellidos (obligatorio).',
  },
  {
    key: PERSON_COLUMNS.documentType,
    required: false,
    description:
      'Persona: CC, CE, TI, PA, PPT o NIT (obligatorio si hay número).',
  },
  {
    key: PERSON_COLUMNS.documentNumber,
    required: false,
    description: 'Persona: número del documento, sin puntos.',
  },
  {
    key: PERSON_COLUMNS.email,
    required: false,
    description:
      'Persona: correo electrónico (obligatorio); con él confirmará su relación.',
  },
  {
    key: PERSON_COLUMNS.phone,
    required: false,
    aliases: ['telefono'],
    description: 'Persona: celular.',
  },
  {
    key: PERSON_COLUMNS.landlinePhone,
    required: false,
    description: 'Persona: teléfono 1.',
  },
  {
    key: PERSON_COLUMNS.alternatePhone,
    required: false,
    description: 'Persona: teléfono 2.',
  },
  {
    key: PERSON_COLUMNS.birthDate,
    required: false,
    description: 'Persona: fecha de nacimiento (AAAA-MM-DD o DD/MM/AAAA).',
  },
  {
    key: RELATION_DETAIL_COLUMNS.arrivalOn,
    required: false,
    description:
      'Arrendatario o residente: fecha de llegada (AAAA-MM-DD o DD/MM/AAAA).',
  },
  {
    key: RELATION_DETAIL_COLUMNS.kinship,
    required: false,
    description:
      'Residente: parentesco con el titular (CONYUGE, HIJO, PADRE, HERMANO, NIETO, OTRO_FAMILIAR o NO_FAMILIAR).',
  },
  {
    key: VEHICLE_COLUMNS.kind,
    required: false,
    description:
      'Vehículo: CARRO, MOTO, CAMIONETA, BICICLETA u OTRO (obligatorio).',
  },
  {
    key: VEHICLE_COLUMNS.brand,
    required: false,
    description: 'Vehículo: marca.',
  },
  {
    key: VEHICLE_COLUMNS.model,
    required: false,
    description: 'Vehículo: modelo (línea o año).',
  },
  {
    key: VEHICLE_COLUMNS.color,
    required: false,
    description: 'Vehículo: color.',
  },
  {
    key: VEHICLE_COLUMNS.plate,
    required: false,
    description:
      'Vehículo: placa (obligatoria para carros, motos y camionetas).',
  },
  {
    key: PET_COLUMNS.kind,
    required: false,
    description: 'Mascota: PERRO, GATO, AVE, PEZ u OTRO (obligatorio).',
  },
  {
    key: PET_COLUMNS.breed,
    required: false,
    description: 'Mascota: raza o especie.',
  },
  {
    key: PET_COLUMNS.name,
    required: false,
    description: 'Mascota: nombre.',
  },
  {
    key: PET_COLUMNS.quantity,
    required: false,
    description: 'Mascota: cantidad (1 si se deja vacía).',
  },
];

export const censusCsvColumns = (location: UnitLocationCsv): CsvColumn[] => [
  ...location.columns('de la unidad, como está en la estructura del conjunto'),
  ...RECORD_CSV_COLUMNS,
];

/** Registro de una fila válida: persona, vehículo o mascota. */
export type CensusRecord =
  | { type: 'PERSON'; value: RegisterOccupantDto }
  | { type: 'VEHICLE'; value: VehicleDto }
  | { type: 'PET'; value: PetDto };

export interface CensusCsvRow {
  line: number;
  unit: CensusUnitRowDto;
  record: CensusRecord;
}

interface RecordShape {
  record: CensusRecord['type'];
  /** Propiedad del DTO del registro → columna. */
  columns: Record<string, string>;
}

const personShape = (relation: PropertyRelation): RecordShape => ({
  record: 'PERSON',
  columns: {
    relation: RECORD_TYPE_COLUMN,
    ...PERSON_COLUMNS,
    ...Object.fromEntries(
      RELATION_DETAIL_FIELDS[relation].map((field) => [
        field,
        RELATION_DETAIL_COLUMNS[field],
      ]),
    ),
  },
});

const SHAPES: Record<CensusRecordType, RecordShape> = {
  [CensusRecordType.Owner]: personShape(PropertyRelation.Owner),
  [CensusRecordType.Lessee]: personShape(PropertyRelation.Lessee),
  [CensusRecordType.Resident]: personShape(PropertyRelation.Resident),
  [CensusRecordType.Vehicle]: { record: 'VEHICLE', columns: VEHICLE_COLUMNS },
  [CensusRecordType.Pet]: { record: 'PET', columns: PET_COLUMNS },
};

const RECORD_DTOS = {
  PERSON: RegisterOccupantDto,
  VEHICLE: VehicleDto,
  PET: PetDto,
} as const;

const TYPE_LABELS: Record<CensusRecordType, string> = {
  [CensusRecordType.Owner]: 'un propietario',
  [CensusRecordType.Lessee]: 'un arrendatario',
  [CensusRecordType.Resident]: 'un residente',
  [CensusRecordType.Vehicle]: 'un vehículo',
  [CensusRecordType.Pet]: 'una mascota',
};

/**
 * Valida cada fila con los DTO del alta manual: la parte de la unidad con
 * `CensusUnitRowDto` y la del registro con el DTO de su tipo. Una celda
 * llena en una columna que no aplica al tipo es un error (no se ignora en
 * silencio).
 */
export function readCensusRows(
  rows: readonly CsvRow[],
  location: UnitLocationCsv,
): { rows: CensusCsvRow[]; errors: CsvRowError[] } {
  const errors: CsvRowError[] = [];
  const unitColumns = { ...location.mapping, ...UNIT_COLUMNS };
  const commonColumns = new Set<string>([
    RECORD_TYPE_COLUMN,
    ...Object.values(unitColumns),
  ]);

  const typed = new Map<number, RecordShape>();
  const byShape = new Map<RecordShape, CsvRow[]>();
  for (const row of rows) {
    const type = recordTypeOf(row.values[RECORD_TYPE_COLUMN]);
    if (!type) {
      errors.push({
        line: row.line,
        column: RECORD_TYPE_COLUMN,
        message:
          'Indica el tipo de registro: PROPIETARIO, ARRENDATARIO, RESIDENTE, VEHICULO o MASCOTA.',
      });
      continue;
    }
    const shape = SHAPES[type];
    const misplaced = Object.keys(row.values).filter(
      (column) =>
        !commonColumns.has(column) &&
        !Object.values(shape.columns).includes(column),
    );
    if (misplaced.length > 0) {
      errors.push(
        ...misplaced.map((column) => ({
          line: row.line,
          column,
          message: `Esta columna no aplica a ${TYPE_LABELS[type]}; déjala vacía.`,
        })),
      );
      continue;
    }
    typed.set(row.line, shape);
    byShape.set(shape, [...(byShape.get(shape) ?? []), row]);
  }

  const units = validateCsvRows(
    rows.filter(({ line }) => typed.has(line)),
    { dto: CensusUnitRowDto, columns: unitColumns },
  );
  const located = location.normalize(units.valid, { unique: false });
  errors.push(...units.errors, ...located.errors);
  const unitByLine = new Map(
    located.valid.map(({ line, value }) => [line, value]),
  );

  const records = new Map<number, CensusRecord>();
  for (const [shape, shapeRows] of byShape) {
    const { valid, errors: recordErrors } = validateCsvRows<
      string,
      RegisterOccupantDto | VehicleDto | PetDto
    >(shapeRows, { dto: RECORD_DTOS[shape.record], columns: shape.columns });
    errors.push(...recordErrors);
    for (const { line, value } of valid) {
      records.set(line, { type: shape.record, value } as CensusRecord);
    }
  }

  const valid = rows.flatMap(({ line }) => {
    const unit = unitByLine.get(line);
    const record = records.get(line);
    return unit && record ? [{ line, unit, record }] : [];
  });
  return { rows: valid, errors };
}

function recordTypeOf(value: string | undefined): CensusRecordType | null {
  if (!value) return null;
  const key = normalizeKey(value);
  return (
    RECORD_TYPE_ALIASES[key] ??
    Object.values(CensusRecordType).find(
      (type) => type.toLowerCase() === key,
    ) ??
    null
  );
}
