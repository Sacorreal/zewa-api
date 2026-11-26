import type { DataSource } from 'typeorm';
import { CsvValidationException } from '../../shared/csv';
import type { AuditService } from '../audit/audit.service';
import { PropertiesImportService } from './properties-import.service';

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
  const insert = {
    insert: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orUpdate: jest.fn().mockReturnThis(),
    execute: jest.fn(),
  };
  const repository = {
    findBy: jest.fn(),
    createQueryBuilder: jest.fn(() => insert),
  };
  const manager = { getRepository: () => repository };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const audit = { record: jest.fn() };
  const service = new PropertiesImportService(
    dataSource as unknown as DataSource,
    audit as unknown as AuditService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findBy.mockResolvedValue([{ tower: '1', unit: '101' }]);
  });

  it('crea los nuevos y actualiza los existentes (normaliza torre, apartamento y coeficiente)', async () => {
    const result = await service.import(
      'tenant-1',
      Buffer.from(
        'torre;apartamento;coeficiente\n1;101;0,5\ntorre a;102;1.25%\n',
      ),
      ACTOR,
    );

    expect(result).toEqual({ created: 1, updated: 1 });
    expect(insert.values).toHaveBeenCalledWith([
      { tenantId: 'tenant-1', tower: '1', unit: '101', coefficient: 0.5 },
      {
        tenantId: 'tenant-1',
        tower: 'TORRE A',
        unit: '102',
        coefficient: 1.25,
      },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'PROPERTIES_IMPORTED',
        newValues: { created: 1, updated: 1 },
      }),
      manager,
    );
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
      '4:apartamento:El apartamento es obligatorio.',
      '4:coeficiente:El coeficiente debe ser un número con máximo 6 decimales.',
      '5:coeficiente:El coeficiente es un porcentaje y no puede superar 100.',
      '3:apartamento:El inmueble 1 - 101 ya aparece en la fila 2.',
    ]);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
