import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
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
import { SetMinimumWageDto } from './dto/set-minimum-wage.dto';
import { MinimumWageYearPipe } from './minimum-wage-year.pipe';
import { MinimumWagesService } from './minimum-wages.service';

/** SMMLV por año en el contexto global de ZEWA: solo alcance `global` (SUPERADMIN). */
@RequireScope(AuthScope.Global)
@Controller('admin/context/minimum-wages')
export class MinimumWagesController {
  constructor(private readonly minimumWages: MinimumWagesService) {}

  @Get()
  list() {
    return this.minimumWages.list();
  }

  @Put(':year')
  set(
    @Param('year', MinimumWageYearPipe) year: number,
    @Body() { amount }: SetMinimumWageDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.minimumWages.set(year, amount, auditActorOf(principal, meta));
  }

  @Delete(':year')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Param('year', MinimumWageYearPipe) year: number,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.minimumWages.remove(year, auditActorOf(principal, meta));
  }
}
