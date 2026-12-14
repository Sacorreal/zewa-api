import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Put,
  UploadedFile,
} from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import type { ValidatedPng } from '../../utils/image/png-upload';
import { auditActorOf } from '../audit/audit-actor';
import { AuthScope } from '../auth/auth-scope';
import type { AuthPrincipal, TenantContext } from '../auth/auth.types';
import {
  CurrentPrincipal,
  CurrentTenant,
  RequireScope,
} from '../auth/decorators/auth.decorators';
import { MemberSignatures } from './member-signatures.service';
import { SignatureFilePipe, SignatureUpload } from './signature-file';

/** Firma de la persona de la sesión: cada quien gestiona solo la suya. */
@RequireScope(AuthScope.Tenant)
@Controller('tenant/me/signature')
export class MemberSignaturesController {
  constructor(private readonly signatures: MemberSignatures) {}

  @Get()
  view(@CurrentTenant() context: TenantContext) {
    return this.signatures.view(context);
  }

  @Put()
  @SignatureUpload()
  replace(
    @CurrentTenant() context: TenantContext,
    @UploadedFile(SignatureFilePipe) image: ValidatedPng,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.signatures.replace(
      context,
      image,
      auditActorOf(principal, meta),
    );
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentTenant() context: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @ReqMeta() meta: RequestMeta,
  ): Promise<void> {
    return this.signatures.remove(context, auditActorOf(principal, meta));
  }
}
