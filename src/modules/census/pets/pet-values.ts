import type { PetDto } from '../dto/pet.dto';
import type { PropertyPet } from '../entities/property-pet.entity';
import type { UnitRecordValues } from '../unit-records/unit-records';

/** Lo omitido queda en `null`; sin cantidad, una mascota. */
export function toPetValues(dto: PetDto): UnitRecordValues<PropertyPet> {
  return {
    kind: dto.kind,
    breed: dto.breed ?? null,
    name: dto.name ?? null,
    quantity: dto.quantity ?? 1,
  };
}
