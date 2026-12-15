import type { UnitLocationScheme } from '../tenants/unit-location-scheme';
import type { DocumentType } from '../users/entities/membership.entity';
import type { PropertyOccupancy } from './entities/property.entity';
import type {
  HouseholdKinship,
  OccupantStatus,
  PropertyRelation,
} from './entities/property-occupant.entity';
import type { PropertyStatus } from './property-status';

/** Respuestas de inmuebles y censo: nunca se exponen entidades. */
export interface ParkingView {
  number: string;
  /** Coeficiente en porcentaje; `null` si no se registró. */
  coefficient: number | null;
}

export interface PropertyView {
  id: string;
  section: string | null;
  unit: string;
  coefficient: number | null;
  /** Parqueaderos privados de la unidad, en el orden de la estructura. */
  parkings: ParkingView[];
  /** Expensa común mensual en pesos. */
  monthlyFee: number | null;
  occupancy: PropertyOccupancy | null;
  managedByAgency: boolean;
  agencyName: string | null;
  status: PropertyStatus;
  owners: number;
  lessees: number;
  residents: number;
}

export interface PropertyReferenceView {
  id: string;
  section: string | null;
  unit: string;
}

export interface OccupantView {
  id: string;
  relation: PropertyRelation;
  status: OccupantStatus;
  email: string;
  firstName: string | null;
  lastName: string | null;
  documentType: DocumentType | null;
  documentNumber: string | null;
  /** Celular. */
  phone: string | null;
  landlinePhone: string | null;
  alternatePhone: string | null;
  birthDate: string | null;
  /** Arrendatarios y residentes. */
  arrivalOn: string | null;
  /** Solo residentes. */
  kinship: HouseholdKinship | null;
  property: PropertyReferenceView;
}

export interface PropertyDetailView extends PropertyView {
  occupants: OccupantView[];
}

export interface PropertiesSummaryView {
  total: number;
  coefficientTotal: number;
  confirmed: number;
  pending: number;
  withoutOwners: number;
}

/** Agrupación (`null` sin agrupación) con sus unidades, en orden natural. */
export interface UnitSectionView {
  section: string | null;
  units: { id: string; unit: string }[];
}

/** Estructura del conjunto: su esquema de ubicación y las unidades agrupadas. */
export interface UnitStructureView {
  scheme: UnitLocationScheme;
  sections: UnitSectionView[];
}

export interface ImportResultView {
  created: number;
  updated: number;
}
