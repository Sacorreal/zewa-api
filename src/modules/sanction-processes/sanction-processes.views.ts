import type {
  SanctionProcessStatus,
  SanctionProcessType,
} from './entities/sanction-process.entity';

export interface SanctionProcessView {
  id: string;
  code: string;
  type: SanctionProcessType;
  year: number;
  number: number;
  status: SanctionProcessStatus;
  property: { id: string; section: string | null; unit: string };
  createdAt: Date;
}

/** Estado del consecutivo de un tipo en el año en curso. */
export interface SanctionNumberingView {
  type: SanctionProcessType;
  year: number;
  /** Último consecutivo asignado o reservado (0 si el año no ha empezado). */
  lastNumber: number;
  nextNumber: number;
}
