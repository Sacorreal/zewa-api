import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { RateLimit } from '../../shared/security/rate-limit';
import { Public } from '../auth/decorators/auth.decorators';
import { CouncilSessionAttendance } from './council-session-attendance';
import {
  AnswerSessionInvitationDto,
  SessionInvitationTokenDto,
} from './dto/council-session.dto';

/** Respuesta de un miembro a la convocatoria, desde el enlace del correo. */
@Public()
@RateLimit('invitations')
@Controller('council/session-invitations')
export class CouncilSessionInvitationsController {
  constructor(private readonly attendance: CouncilSessionAttendance) {}

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() { token }: SessionInvitationTokenDto) {
    return this.attendance.preview(token);
  }

  @Post('respond')
  @HttpCode(HttpStatus.OK)
  respond(
    @Body() { token, response, comment }: AnswerSessionInvitationDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.attendance.respondByToken(token, { response, comment }, meta);
  }
}
