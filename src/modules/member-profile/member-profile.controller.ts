import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { auditActorOf } from '../audit/audit-actor';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { UpdateMemberProfileDto } from './dto/update-member-profile.dto';
import { MemberProfileService } from './member-profile.service';

/** «Mi perfil»: cualquier persona del conjunto, sin capacidad especial. */
@RequireScope(AuthScope.Tenant)
@Controller('tenant/me/profile')
export class MemberProfileController {
  constructor(private readonly profiles: MemberProfileService) {}

  @Get()
  view(@CurrentTenant() context: TenantContext) {
    return this.profiles.view(context);
  }

  @Patch()
  update(
    @CurrentTenant() context: TenantContext,
    @Body() { phone }: UpdateMemberProfileDto,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.profiles.updatePhone(
      context,
      phone,
      auditActorOf(principal, meta),
    );
  }
}
