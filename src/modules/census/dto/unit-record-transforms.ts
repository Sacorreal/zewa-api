import { Transform } from 'class-transformer';
import { fromAliases } from '../../properties/dto/property-transforms';
import { PetKind } from '../entities/property-pet.entity';
import { VehicleKind } from '../entities/property-vehicle.entity';

/** Valores en español del formato del censo (normalizados con `normalizeKey`) o del enum. */
const VEHICLE_KIND_ALIASES: Record<string, VehicleKind> = {
  car: VehicleKind.Car,
  carro: VehicleKind.Car,
  automovil: VehicleKind.Car,
  auto: VehicleKind.Car,
  motorcycle: VehicleKind.Motorcycle,
  moto: VehicleKind.Motorcycle,
  motocicleta: VehicleKind.Motorcycle,
  pickup_van: VehicleKind.PickupVan,
  camioneta: VehicleKind.PickupVan,
  campero: VehicleKind.PickupVan,
  van: VehicleKind.PickupVan,
  bicycle: VehicleKind.Bicycle,
  bicicleta: VehicleKind.Bicycle,
  cicla: VehicleKind.Bicycle,
  other: VehicleKind.Other,
  otro: VehicleKind.Other,
};

const PET_KIND_ALIASES: Record<string, PetKind> = {
  dog: PetKind.Dog,
  perro: PetKind.Dog,
  perra: PetKind.Dog,
  canino: PetKind.Dog,
  cat: PetKind.Cat,
  gato: PetKind.Cat,
  gata: PetKind.Cat,
  felino: PetKind.Cat,
  bird: PetKind.Bird,
  ave: PetKind.Bird,
  pajaro: PetKind.Bird,
  fish: PetKind.Fish,
  pez: PetKind.Fish,
  peces: PetKind.Fish,
  other: PetKind.Other,
  otro: PetKind.Other,
};

export const ToVehicleKind = () => Transform(fromAliases(VEHICLE_KIND_ALIASES));
export const ToPetKind = () => Transform(fromAliases(PET_KIND_ALIASES));
