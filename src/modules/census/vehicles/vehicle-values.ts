import type { VehicleDto } from '../dto/vehicle.dto';
import type { PropertyVehicle } from '../entities/property-vehicle.entity';
import type { UnitRecordValues } from '../unit-records/unit-records';

/** Lo omitido queda en `null` (la edición reemplaza todos los datos). */
export function toVehicleValues(
  dto: VehicleDto,
): UnitRecordValues<PropertyVehicle> {
  return {
    kind: dto.kind,
    brand: dto.brand ?? null,
    model: dto.model ?? null,
    color: dto.color ?? null,
    plate: dto.plate ?? null,
  };
}
