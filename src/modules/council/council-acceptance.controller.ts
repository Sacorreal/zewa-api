import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { RateLimit } from '../../shared/security/rate-limit';
import { Public } from '../auth/decorators/auth.decorators';
import { CouncilAcceptanceService } from './council-acceptance.service';
import { CouncilAcceptanceTokenDto } from './dto/council-member.dto';

/** Respuesta del propietario a su nombramiento, desde el enlace del correo. */
@Public()
@RateLimit('invitations')
@Controller('council/acceptance')
export class CouncilAcceptanceController {
  constructor(private readonly acceptance: CouncilAcceptanceService) {}

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() { token }: CouncilAcceptanceTokenDto) {
    return this.acceptance.preview(token);
  }

  @Post('accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @Body() { token }: CouncilAcceptanceTokenDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.acceptance.respond(token, 'accept', meta);
  }

  @Post('decline')
  @HttpCode(HttpStatus.OK)
  decline(
    @Body() { token }: CouncilAcceptanceTokenDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.acceptance.respond(token, 'decline', meta);
  }
}
