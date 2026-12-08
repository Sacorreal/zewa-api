import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Injectable,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../../shared/http/request-meta.decorator';
import { Trim } from '../../../shared/http/transforms';
import { type AuditActor, auditActorOf } from '../../audit/audit-actor';
import { AuthScope } from '../../auth/auth-scope';
import type { AuthPrincipal } from '../../auth/auth.types';
import {
  CurrentPrincipal,
  RequireScope,
} from '../../auth/decorators/auth.decorators';
import { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import { type CaseActionResult, resultOf } from '../actions/case-action-rules';
import { CaseUnitOfWork } from '../case-unit-of-work';
import { SanctionCaseLifecycle } from '../sanction-case-lifecycle';

export class OverrideCaseStatusDto {
  @IsIn(Object.values(SanctionProcessStatus))
  status: SanctionProcessStatus;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el motivo del cambio.' })
  @MaxLength(500)
  reason: string;
}

@Injectable()
export class SanctionCaseDevService {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
  ) {}

  override(
    tenantId: string,
    processId: string,
    { status, reason }: OverrideCaseStatusDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.lifecycle.override(
          work.manager,
          context.process,
          status,
          actor,
          reason,
        );
        return resultOf(context);
      },
    );
  }
}

/**
 * Solo desarrollo: el SUPERADMIN lleva un expediente a cualquier estado para
 * probar el flujo. Queda en el historial y en la auditoría.
 */
@RequireScope(AuthScope.Global)
@Controller('admin/clients/:clientId/sanction-processes/:processId')
export class SanctionCaseDevController {
  constructor(private readonly dev: SanctionCaseDevService) {}

  @Put('status')
  @HttpCode(HttpStatus.OK)
  override(
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Param('processId', ParseUUIDPipe) processId: string,
    @Body() dto: OverrideCaseStatusDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.dev.override(
      clientId,
      processId,
      dto,
      auditActorOf(principal, meta),
    );
  }
}
