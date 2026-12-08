import { ConflictException, Injectable } from '@nestjs/common';
import { StorageService } from '../../shared/storage';
import { todayInColombia } from '../../utils/colombia-date';
import type { SanctionPdfTemplate } from '../sanction-documents/pdf-templates/pdf-template';
import { renderSanctionPdf } from '../sanction-documents/render-sanction-pdf';
import {
  MissingTemplateVariablesError,
  type TemplateValues,
} from '../sanction-documents/template-variables';
import { formatLongDate } from '../sanction-documents/template-formatters';
import type { SanctionProcess } from '../sanction-processes/entities/sanction-process.entity';
import { Tenant } from '../tenants/entities/tenant.entity';
import type { CaseWork } from './case-unit-of-work';
import { SanctionDocument } from './entities/sanction-document.entity';

const PDF_CONTENT_TYPE = 'application/pdf';

export interface IssueDocumentInput {
  process: SanctionProcess;
  template: SanctionPdfTemplate;
  /** Variables propias del acto; las del conjunto y la fecha se agregan aquí. */
  values: TemplateValues;
  issuedOn?: string;
}

/**
 * Expide los actos del expediente: genera el PDF con la plantilla (409 si
 * falta alguna variable, nunca con corchetes), lo guarda privado y registra
 * el documento inmutable con las variables usadas.
 */
@Injectable()
export class SanctionCaseDocuments {
  constructor(private readonly storage: StorageService) {}

  async issue(
    work: CaseWork,
    {
      process,
      template,
      values,
      issuedOn = todayInColombia(),
    }: IssueDocumentInput,
  ): Promise<SanctionDocument> {
    const tenant = await work.manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: process.tenantId });
    const logo = tenant.logoKey
      ? await this.storage.read(tenant.id, tenant.logoKey)
      : null;

    const rendered = await this.render(
      template,
      {
        tenantName: tenant.name,
        tenantCity: tenant.city,
        processCode: process.code,
        issuedOn: formatLongDate(issuedOn),
        ...values,
      },
      logo,
    );

    const fileName = `${process.code} - ${template.title}.pdf`;
    const stored = await this.storage.upload({
      tenantId: tenant.id,
      category: 'sanction-processes',
      fileName,
      body: rendered.content,
      contentType: PDF_CONTENT_TYPE,
      visibility: 'private',
    });
    work.trackUpload(stored.key);

    const repository = work.manager.getRepository(SanctionDocument);
    return repository.save(
      repository.create({
        tenantId: tenant.id,
        sanctionProcessId: process.id,
        kind: template.kind,
        title: template.title,
        storageKey: stored.key,
        fileName,
        issuedOn,
        variables: rendered.variables,
      }),
    );
  }

  private async render(
    template: SanctionPdfTemplate,
    values: TemplateValues,
    logo: Buffer | null,
  ) {
    try {
      return await renderSanctionPdf(template, values, logo);
    } catch (error) {
      if (error instanceof MissingTemplateVariablesError) {
        throw new ConflictException(error.message);
      }
      throw error;
    }
  }
}
