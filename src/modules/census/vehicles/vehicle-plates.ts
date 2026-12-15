import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { UnitLocationSchemes } from '../../properties/unit-location/unit-location-schemes';
import { formatUnitLocation } from '../../tenants/unit-location-scheme';
import { PropertyVehicle } from '../entities/property-vehicle.entity';

/**
 * Unicidad de la placa en el conjunto (respaldada por
 * `UQ_property_vehicles_tenant_plate`); el error nombra la unidad dueña.
 */
@Injectable()
export class VehiclePlates {
  constructor(private readonly schemes: UnitLocationSchemes) {}

  async assertAvailable(
    manager: EntityManager,
    tenantId: string,
    plate: string | null,
    exceptId: string | null,
  ): Promise<void> {
    if (!plate) return;
    const owner = await manager
      .getRepository(PropertyVehicle)
      .findOne({ where: { tenantId, plate }, relations: { property: true } });
    if (!owner?.property || owner.id === exceptId) return;
    const scheme = await this.schemes.of(tenantId, manager);
    throw new ConflictException(
      `La placa ${plate} ya está registrada en ${formatUnitLocation(scheme, owner.property)}.`,
    );
  }

  /** Placas del conjunto → inmueble al que pertenecen. */
  async registered(
    manager: EntityManager,
    tenantId: string,
  ): Promise<Map<string, string>> {
    const vehicles = await manager.getRepository(PropertyVehicle).find({
      select: { plate: true, propertyId: true },
      where: { tenantId },
    });
    return new Map(
      vehicles.flatMap(({ plate, propertyId }) =>
        plate ? [[plate, propertyId] as const] : [],
      ),
    );
  }
}
