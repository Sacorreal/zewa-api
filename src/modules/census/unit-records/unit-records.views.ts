import type { PropertyReferenceView } from '../../properties/properties.views';
import type { PetKind } from '../entities/property-pet.entity';
import type { VehicleKind } from '../entities/property-vehicle.entity';

/** Respuestas de vehículos y mascotas del censo: nunca se exponen entidades. */
export interface VehicleView {
  id: string;
  kind: VehicleKind;
  brand: string | null;
  model: string | null;
  color: string | null;
  plate: string | null;
  property: PropertyReferenceView;
}

export interface PetView {
  id: string;
  kind: PetKind;
  breed: string | null;
  name: string | null;
  quantity: number;
  property: PropertyReferenceView;
}
