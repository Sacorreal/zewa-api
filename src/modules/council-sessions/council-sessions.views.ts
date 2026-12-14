export interface CouncilMinutesNumberingView {
  year: number;
  /** Último consecutivo asignado o reservado (0 si el año no ha empezado). */
  lastNumber: number;
  nextNumber: number;
  /** Código que tendrá la próxima acta, p. ej. `ACTA-CA-2026-001`. */
  nextCode: string;
}
