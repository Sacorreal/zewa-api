import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ReqMeta,
  type RequestMeta,
} from '../../../shared/http/request-meta.decorator';
import { RateLimit } from '../../../shared/security/rate-limit';
import { PASSWORD_RESET_REQUESTED } from '../auth.messages';
import { Public } from '../decorators/auth.decorators';
import {
  AdministratorPasswordResetRequestDto,
  ConfirmPasswordResetDto,
  PasswordResetTokenDto,
  ResidentPasswordResetRequestDto,
} from './dto/password-reset.dto';
import { PasswordResetService } from './password-reset.service';

interface PasswordResetRequestAccepted {
  message: string;
}

const REQUEST_ACCEPTED: PasswordResetRequestAccepted = {
  message: PASSWORD_RESET_REQUESTED,
};

/** Recuperación de contraseña de los usuarios del conjunto: pública y con límite por IP. */
@Public()
@Controller('auth/password-reset')
export class PasswordResetController {
  constructor(private readonly passwordReset: PasswordResetService) {}

  @RateLimit('passwordResetRequest')
  @Post('request/administrator')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestForAdministrator(
    @Body() { nit }: AdministratorPasswordResetRequestDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PasswordResetRequestAccepted> {
    await this.passwordReset.requestForAdministrator(nit, meta);
    return REQUEST_ACCEPTED;
  }

  @RateLimit('passwordResetRequest')
  @Post('request/resident')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestForResident(
    @Body() { email }: ResidentPasswordResetRequestDto,
    @ReqMeta() meta: RequestMeta,
  ): Promise<PasswordResetRequestAccepted> {
    await this.passwordReset.requestForResident(email, meta);
    return REQUEST_ACCEPTED;
  }

  @RateLimit('passwordReset')
  @Post('validate')
  @HttpCode(HttpStatus.OK)
  validate(@Body() { token }: PasswordResetTokenDto) {
    return this.passwordReset.validate(token);
  }

  @RateLimit('passwordReset')
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  confirm(
    @Body() { token, password }: ConfirmPasswordResetDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.passwordReset.confirm(token, password, meta);
  }
}
