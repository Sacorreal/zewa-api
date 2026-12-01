import type { DocumentType } from '../users/entities/membership.entity';
import type { PropertyOccupancy } from './entities/property.entity';
import type {
  OccupantStatus,
  PropertyRelation,
} from './entities/property-occupant.entity';
import type { PropertyStatus } from './property-status';

/** Respuestas de inmuebles y censo: nunca se exponen entidades. */
export interface PropertyView {
  id: string;
  tower: string;
  unit: string;
  coefficient: number | null;
  occupancy: PropertyOccupancy | null;
  status: PropertyStatus;
  owners: number;
  lessees: number;
}

export interface PropertyReferenceView {
  id: string;
  tower: string;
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
  phone: string | null;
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

/** Estructura del conjunto: torres con sus apartamentos, en orden natural. */
export interface TowerView {
  tower: string;
  units: { id: string; unit: string }[];
}

export interface ImportResultView {
  created: number;
  updated: number;
}
