import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import { Trim } from '../../../shared/http/transforms';
import { COUNCIL_MINUTES_MAX_LENGTH } from '../../defense-analysis/entities/defense-decision.entity';
import { DefenseDecisionType } from '../../defense-analysis/defense-stage';
import { CASE_FILE_LIMITS } from '../entities/sanction-case-file.entity';
import { SANCTION_ATTACHMENT_LIMITS } from '../entities/sanction-attachment.entity';
import { JudicialRulingOutcome } from '../entities/sanction-judicial-ruling.entity';
import {
  PHYSICAL_NOTICE_LIMITS,
  PhysicalNoticeMethod,
} from '../entities/sanction-physical-notice.entity';
import { SUBMISSION_STATEMENT_MAX_LENGTH } from '../entities/sanction-submission.entity';

const CONCEPT_MAX_LENGTH = 10_000;
const NOTES_MAX_LENGTH = 2_000;

/** Acta y sesión del Consejo: obligatorias en toda decisión. */
export class CouncilSessionDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número del acta del Consejo.' })
  @MaxLength(COUNCIL_MINUTES_MAX_LENGTH)
  minutesNumber: string;

  @IsCalendarDate()
  sessionDate: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(NOTES_MAX_LENGTH)
  notes?: string;
}

export class NoDefenseResolutionDto extends CouncilSessionDto {}

class ConceptDecisionDto extends CouncilSessionDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el concepto del Consejo.' })
  @MaxLength(CONCEPT_MAX_LENGTH)
  concept: string;

  /** Análisis del agente en que se apoya el concepto (opcional). */
  @IsOptional()
  @IsUUID()
  analysisId?: string;
}

export class DefenseDecisionDto extends ConceptDecisionDto {
  @IsIn([DefenseDecisionType.Impose, DefenseDecisionType.NotImpose], {
    message: 'La decisión debe ser imponer o no imponer la sanción.',
  })
  decision: DefenseDecisionType.Impose | DefenseDecisionType.NotImpose;
}

export class AppealDecisionDto extends ConceptDecisionDto {
  @IsIn([DefenseDecisionType.DismissAppeal, DefenseDecisionType.GrantAppeal], {
    message: 'La decisión debe ser argumentos insuficientes o hecho probado.',
  })
  decision: DefenseDecisionType.DismissAppeal | DefenseDecisionType.GrantAppeal;
}

export class JudicialInquiryDto {
  @IsBoolean({ message: 'Indica si el propietario acudió al juez civil.' })
  filed: boolean;
}

export class JudicialRulingDto {
  @IsIn(Object.values(JudicialRulingOutcome), {
    message: 'El fallo debe confirmar o anular la sanción.',
  })
  outcome: JudicialRulingOutcome;

  /** Soporte del fallo (archivo `JUDICIAL` ya cargado). */
  @IsUUID()
  attachmentId: string;
}

export class MarkPaidDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número del soporte contable.' })
  @MaxLength(CASE_FILE_LIMITS.accountingVoucher)
  accountingVoucher: string;
}

export class PhysicalNoticeDto {
  @IsCalendarDate()
  notifiedOn: string;

  @IsIn(Object.values(PhysicalNoticeMethod), {
    message: 'Elige el método de la notificación física.',
  })
  method: PhysicalNoticeMethod;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(PHYSICAL_NOTICE_LIMITS.receivedBy)
  receivedBy?: string;

  /** Soporte firmado o foto del aviso (archivo `PHYSICAL_NOTICE` ya cargado). */
  @IsUUID()
  attachmentId: string;
}

/** Archivo que el navegador va a subir directo al storage. */
export class ReserveAttachmentDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(SANCTION_ATTACHMENT_LIMITS.fileName)
  fileName: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(SANCTION_ATTACHMENT_LIMITS.contentType)
  contentType: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  sizeBytes: number;
}

/** Escrito del propietario o del apoderado (descargos o reposición). */
export class SubmitStatementDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe tu justificación.' })
  @MaxLength(SUBMISSION_STATEMENT_MAX_LENGTH)
  statement: string;
}
