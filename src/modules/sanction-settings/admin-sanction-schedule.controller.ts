import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { auditActorOf } from '../audit/audit-actor';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal } from '../auth/auth.types';
import {
  CurrentPrincipal,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { UpdateSanctionScheduleDto } from './dto/sanction-settings.dto';
import { SanctionScheduleService } from './sanction-schedule.service';

/** Cronograma sancionatorio de un cliente, gestionado por el SUPERADMIN. */
@RequireScope(AuthScope.Global)
@Controller('admin/clients/:id/sanction-schedule')
export class AdminSanctionScheduleController {
  constructor(private readonly schedules: SanctionScheduleService) {}

  @Get()
  get(@Param('id', ParseUUIDPipe) tenantId: string) {
    return this.schedules.viewForClient(tenantId);
  }

  @Put()
  update(
    @Param('id', ParseUUIDPipe) tenantId: string,
    @Body() dto: UpdateSanctionScheduleDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.schedules.update(tenantId, dto, auditActorOf(principal, meta));
  }
}
