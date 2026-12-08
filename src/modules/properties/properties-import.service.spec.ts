import type { DataSource } from 'typeorm';
import { CsvValidationException } from '../../shared/csv';
import type { AuditService } from '../audit/audit.service';
import {
  DEFAULT_UNIT_LOCATION_SCHEME,
  type UnitLocationScheme,
} from '../tenants/unit-location-scheme';
import { PropertiesImportService } from './properties-import.service';
import { UnitLocationCsv } from './unit-location/unit-location-csv';
import type { UnitLocationSchemes } from './unit-location/unit-location-schemes';

const ACTOR = {
  actorUserId: 'admin-1',
  meta: { ipAddress: null, userAgent: null },
};

const FEE_FORMAT_ERROR =
  'La expensa común debe ser un valor en pesos, sin decimales (p. ej. 350.000).';

function validationErrors(error: unknown): string[] {
  if (!(error instanceof CsvValidationException)) throw error;
  return error.errors.map(
    ({ line, column, message }) => `${line}:${column}:${message}`,
  );
}

const csv = (...lines: string[]) => Buffer.from(lines.join('\n'));

describe('PropertiesImportService', () => {
  const repository = { findBy: jest.fn(), save: jest.fn() };
  const manager = { getRepository: () => repository };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const audit = { record: jest.fn() };
  let scheme: UnitLocationScheme = DEFAULT_UNIT_LOCATION_SCHEME;
  const schemes = {
    csvOf: jest.fn(() => Promise.resolve(new UnitLocationCsv(scheme))),
  };
  const service = new PropertiesImportService(
    dataSource as unknown as DataSource,
    audit as unknown as AuditService,
    schemes as unknown as UnitLocationSchemes,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    scheme = DEFAULT_UNIT_LOCATION_SCHEME;
    repository.findBy.mockResolvedValue([
      { id: 'p-101', section: '1', unit: '101', monthlyFee: null },
      { id: 'p-102', section: 'TORRE A', unit: '102', monthlyFee: 300000 },
    ]);
  });

  it('actualiza la expensa común de las unidades de la estructura (normaliza torre, apartamento y pesos)', async () => {
    const result = await service.import(
      'tenant-1',
      csv(
        'torre;apartamento;expensa_comun',
        '1;101;$ 350.000',
        'torre a;102;420000',
      ),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 2 });
    expect(repository.save).toHaveBeenCalledWith([
      { id: 'p-101', section: '1', unit: '101', monthlyFee: 350000 },
      { id: 'p-102', section: 'TORRE A', unit: '102', monthlyFee: 420000 },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PROPERTIES_IMPORTED',
        newValues: { created: 0, updated: 2 },
      }),
      manager,
    );
  });

  it('la expensa común es opcional: la celda vacía conserva el valor actual', async () => {
    const result = await service.import(
      'tenant-1',
      csv('torre;apartamento;expensa_comun', '1;101;350,000', 'torre a;102;'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 1 });
    expect(repository.save).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'p-101', monthlyFee: 350000 }),
    ]);
  });

  it('no pide el coeficiente: sin la columna de expensa común no cambia nada', async () => {
    const result = await service.import(
      'tenant-1',
      csv('torre;apartamento', 'torre a;102'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 0 });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('no crea inmuebles: rechaza unidades fuera de la estructura', async () => {
    const error: unknown = await service
      .import(
        'tenant-1',
        csv('torre;apartamento;expensa_comun', '1;101;350000', '9;901;350000'),
        ACTOR,
      )
      .catch((e: unknown) => e);

    expect(validationErrors(error)).toEqual([
      '3:apartamento:Torre 9 - Apartamento 901 no está en la estructura del conjunto.',
    ]);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('con errores no guarda nada y reporta cada fila', async () => {
    const content = csv(
      'torre;apartamento;expensa_comun',
      '1;101;350000',
      '1;101;360000',
      '1;;abc',
      '2;201;350000,50',
      '2;202;0',
    );

    const error: unknown = await service
      .import('tenant-1', content, ACTOR)
      .catch((e: unknown) => e);

    expect(validationErrors(error)).toEqual([
      `4:expensa_comun:${FEE_FORMAT_ERROR}`,
      '4:apartamento:La unidad es obligatoria.',
      `5:expensa_comun:${FEE_FORMAT_ERROR}`,
      '6:expensa_comun:La expensa común debe ser mayor que 0.',
      '3:apartamento:Torre 1 - Apartamento 101 ya aparece en la fila 2.',
    ]);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('exige la agrupación cuando el conjunto agrupa sus unidades', async () => {
    const error: unknown = await service
      .import(
        'tenant-1',
        csv('torre;apartamento;expensa_comun', ';101;350000'),
        ACTOR,
      )
      .catch((e: unknown) => e);

    expect(validationErrors(error)).toEqual([
      '2:torre:Falta el valor de «Torre».',
    ]);
  });

  it('usa las columnas del esquema del conjunto (un solo nivel: casa)', async () => {
    scheme = { sectionLabel: null, unitLabel: 'Casa' };
    repository.findBy.mockResolvedValue([
      { id: 'c-12', section: null, unit: '12', monthlyFee: null },
    ]);

    const result = await service.import(
      'tenant-1',
      csv('casa;expensa_comun', '12;280000'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 1 });
    expect(repository.save).toHaveBeenCalledWith([
      { id: 'c-12', section: null, unit: '12', monthlyFee: 280000 },
    ]);

    const error: unknown = await service
      .import('tenant-1', csv('casa;expensa_comun', '99;280000'), ACTOR)
      .catch((e: unknown) => e);
    expect(validationErrors(error)).toEqual([
      '2:casa:Casa 99 no está en la estructura del conjunto.',
    ]);
  });
});
