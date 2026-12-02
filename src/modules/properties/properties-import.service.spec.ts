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

function validationErrors(error: unknown): string[] {
  if (!(error instanceof CsvValidationException)) throw error;
  return error.errors.map(
    ({ line, column, message }) => `${line}:${column}:${message}`,
  );
}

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
      { id: 'p-101', section: '1', unit: '101', coefficient: null },
      { id: 'p-102', section: 'TORRE A', unit: '102', coefficient: 0.3 },
    ]);
  });

  it('actualiza el coeficiente de las unidades de la estructura (normaliza torre, apartamento y coeficiente)', async () => {
    const result = await service.import(
      'tenant-1',
      Buffer.from(
        'torre;apartamento;coeficiente\n1;101;0,5\ntorre a;102;1.25%\n',
      ),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 2 });
    expect(repository.save).toHaveBeenCalledWith([
      { id: 'p-101', section: '1', unit: '101', coefficient: 0.5 },
      { id: 'p-102', section: 'TORRE A', unit: '102', coefficient: 1.25 },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PROPERTIES_IMPORTED',
        newValues: { created: 0, updated: 2 },
      }),
      manager,
    );
  });

  it('el coeficiente es opcional: la celda vacía conserva el valor actual', async () => {
    const result = await service.import(
      'tenant-1',
      Buffer.from('torre;apartamento;coeficiente\n1;101;0,5\ntorre a;102;\n'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 1 });
    expect(repository.save).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'p-101', coefficient: 0.5 }),
    ]);
  });

  it('sin la columna de coeficiente no cambia nada', async () => {
    const result = await service.import(
      'tenant-1',
      Buffer.from('torre;apartamento\ntorre a;102\n'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 0 });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('no crea inmuebles: rechaza unidades fuera de la estructura', async () => {
    const error: unknown = await service
      .import(
        'tenant-1',
        Buffer.from('torre;apartamento;coeficiente\n1;101;0,5\n9;901;1\n'),
        ACTOR,
      )
      .catch((e: unknown) => e);

    expect(validationErrors(error)).toEqual([
      '3:apartamento:Torre 9 - Apartamento 901 no está en la estructura del conjunto.',
    ]);
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('con errores no guarda nada y reporta cada fila', async () => {
    const content = Buffer.from(
      [
        'torre;apartamento;coeficiente',
        '1;101;0,5',
        '1;101;0,7',
        '1;;abc',
        '2;201;150',
      ].join('\n'),
    );

    const error: unknown = await service
      .import('tenant-1', content, ACTOR)
      .catch((e: unknown) => e);

    expect(validationErrors(error)).toEqual([
      '4:coeficiente:El coeficiente debe ser un número con máximo 6 decimales.',
      '4:apartamento:La unidad es obligatoria.',
      '5:coeficiente:El coeficiente es un porcentaje y no puede superar 100.',
      '3:apartamento:Torre 1 - Apartamento 101 ya aparece en la fila 2.',
    ]);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('exige la agrupación cuando el conjunto agrupa sus unidades', async () => {
    const error: unknown = await service
      .import(
        'tenant-1',
        Buffer.from('torre;apartamento;coeficiente\n;101;0,5\n'),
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
      { id: 'c-12', section: null, unit: '12', coefficient: null },
    ]);

    const result = await service.import(
      'tenant-1',
      Buffer.from('casa;coeficiente\n12;0,8\n'),
      ACTOR,
    );

    expect(result).toEqual({ created: 0, updated: 1 });
    expect(repository.save).toHaveBeenCalledWith([
      { id: 'c-12', section: null, unit: '12', coefficient: 0.8 },
    ]);

    const error: unknown = await service
      .import('tenant-1', Buffer.from('casa;coeficiente\n99;1\n'), ACTOR)
      .catch((e: unknown) => e);
    expect(validationErrors(error)).toEqual([
      '2:casa:Casa 99 no está en la estructura del conjunto.',
    ]);
  });
});
