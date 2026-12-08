import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { RateLimit } from '../../../shared/security/rate-limit';
import { Public } from '../../auth/decorators/auth.decorators';
import {
  ReserveAttachmentDto,
  SubmitStatementDto,
} from '../dto/sanction-case.dto';
import { SanctionSubmissionKind } from '../entities/sanction-submission.entity';
import { CasePublicService } from './case-public.service';

/** Formularios públicos del expediente, en la ruta. */
enum PublicFormRoute {
  Defense = 'defense',
  Appeal = 'appeal',
}

const KIND_OF_FORM = {
  [PublicFormRoute.Defense]: SanctionSubmissionKind.Defense,
  [PublicFormRoute.Appeal]: SanctionSubmissionKind.Appeal,
} as const;

const FormParam = () => Param('form', new ParseEnumPipe(PublicFormRoute));

/**
 * Consulta pública del expediente y formularios de descargos y reposición
 * (sin login). El token firmado del enlace es la credencial.
 */
@Public()
@RateLimit('sanctionCasePublic')
@Controller('public/sanction-cases/:token')
export class CasePublicController {
  constructor(private readonly cases: CasePublicService) {}

  @Get()
  view(@Param('token') token: string) {
    return this.cases.view(token);
  }

  @Post(':form/attachments')
  reserveAttachment(
    @Param('token') token: string,
    @FormParam() form: PublicFormRoute,
    @Body() dto: ReserveAttachmentDto,
  ) {
    return this.cases.reserveAttachment(token, KIND_OF_FORM[form], dto);
  }

  @Post(':form/attachments/:attachmentId/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  confirmAttachment(
    @Param('token') token: string,
    @FormParam() form: PublicFormRoute,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.cases.confirmAttachment(
      token,
      KIND_OF_FORM[form],
      attachmentId,
    );
  }

  @Delete(':form/attachments/:attachmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelAttachment(
    @Param('token') token: string,
    @FormParam() form: PublicFormRoute,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
  ) {
    return this.cases.cancelAttachment(token, KIND_OF_FORM[form], attachmentId);
  }

  @Post(':form')
  submit(
    @Param('token') token: string,
    @FormParam() form: PublicFormRoute,
    @Body() dto: SubmitStatementDto,
  ) {
    return this.cases.submit(token, KIND_OF_FORM[form], dto);
  }
}
