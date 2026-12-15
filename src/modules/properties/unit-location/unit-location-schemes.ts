import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { locationSchemeOf, Tenant } from '../../tenants/entities/tenant.entity';
import type { UnitLocationScheme } from '../../tenants/unit-location-scheme';
import { type StructureLayout, structureLayoutOf } from '../structure-unit';
import { UnitLocationCsv } from './unit-location-csv';

/** Esquema de ubicación de las unidades de un conjunto, leído de su tenant. */
@Injectable()
export class UnitLocationSchemes {
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
  ) {}

  async of(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<UnitLocationScheme> {
    const repository = manager?.getRepository(Tenant) ?? this.tenants;
    const tenant = await repository.findOneOrFail({
      select: { id: true, unitSectionLabel: true, unitLabel: true },
      where: { id: tenantId },
    });
    return locationSchemeOf(tenant);
  }

  /** Esquema y parqueaderos por unidad: lo que define el CSV de la estructura. */
  async layoutOf(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<StructureLayout> {
    const repository = manager?.getRepository(Tenant) ?? this.tenants;
    const tenant = await repository.findOneOrFail({
      select: {
        id: true,
        unitSectionLabel: true,
        unitLabel: true,
        parkingsPerUnit: true,
      },
      where: { id: tenantId },
    });
    return structureLayoutOf(tenant);
  }

  async csvOf(tenantId: string): Promise<UnitLocationCsv> {
    return new UnitLocationCsv(await this.of(tenantId));
  }
}
