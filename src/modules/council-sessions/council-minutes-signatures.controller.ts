import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../shared/http/request-meta.decorator';
import { RateLimit } from '../../shared/security/rate-limit';
import { Public } from '../auth/decorators/auth.decorators';
import { CouncilMinutesSigning } from './council-minutes-signing';
import {
  AnswerMinutesSignatureDto,
  SignatureTokenDto,
} from './dto/council-session.dto';

/** Firma del acta desde el enlace del correo: el token es la credencial. */
@Public()
@RateLimit('invitations')
@Controller('council/minutes-signatures')
export class CouncilMinutesSignaturesController {
  constructor(private readonly signing: CouncilMinutesSigning) {}

  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() { token }: SignatureTokenDto) {
    return this.signing.preview(token);
  }

  @Post('answer')
  @HttpCode(HttpStatus.OK)
  answer(
    @Body() { token, answer, comment }: AnswerMinutesSignatureDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.signing.answerByToken(token, { answer, comment }, meta);
  }
}
