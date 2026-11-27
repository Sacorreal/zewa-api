import { BadRequestException, ConflictException } from '@nestjs/common';
import { assertCanAdd, missingRequired } from './assembly-document-rules';
import { AssemblyDocumentType as Type } from './entities/assembly-document.entity';

const pdf = (overrides: Partial<Parameters<typeof assertCanAdd>[2]> = {}) => ({
  fileName: 'documento.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1024,
  ...overrides,
});

describe('assertCanAdd', () => {
  it('devuelve la etiqueta del tipo como nombre', () => {
    expect(assertCanAdd(Type.Minutes, [], pdf())).toBe('Acta de asamblea');
  });

  it('rechaza un segundo documento en un tipo de cantidad única', () => {
    expect(() => assertCanAdd(Type.Minutes, [Type.Minutes], pdf())).toThrow(
      ConflictException,
    );
  });

  it('acepta varios poderes', () => {
    expect(() =>
      assertCanAdd(Type.Proxy, [Type.Proxy, Type.Proxy], pdf()),
    ).not.toThrow();
  });

  it('los poderes solo admiten PDF', () => {
    expect(() =>
      assertCanAdd(
        Type.Proxy,
        [],
        pdf({ fileName: 'poder.docx', contentType: 'application/msword' }),
      ),
    ).toThrow('solo admite PDF');
  });

  it('reconoce el formato por extensión si el navegador no informa el MIME', () => {
    expect(() =>
      assertCanAdd(
        Type.Attendance,
        [],
        pdf({ fileName: 'asistencia.xlsx', contentType: '' }),
      ),
    ).not.toThrow();
  });

  it('acepta grabaciones grandes y rechaza las que superan 5 GB', () => {
    const video = { fileName: 'sesion.mp4', contentType: 'video/mp4' };
    expect(() =>
      assertCanAdd(Type.Recording, [], { ...video, sizeBytes: 3 * 1024 ** 3 }),
    ).not.toThrow();
    expect(() =>
      assertCanAdd(Type.Recording, [], { ...video, sizeBytes: 6 * 1024 ** 3 }),
    ).toThrow('5 GB');
  });

  it('rechaza documentos de más de 20 MB y vacíos', () => {
    expect(() =>
      assertCanAdd(Type.Minutes, [], pdf({ sizeBytes: 21 * 1024 ** 2 })),
    ).toThrow('20 MB');
    expect(() => assertCanAdd(Type.Minutes, [], pdf({ sizeBytes: 0 }))).toThrow(
      'vacío',
    );
  });

  it('el anexo exige nombre y lo usa', () => {
    expect(() => assertCanAdd(Type.Annex, [], pdf({ name: '  ' }))).toThrow(
      'nombre del anexo',
    );
    expect(
      assertCanAdd(
        Type.Annex,
        [],
        pdf({ name: ' Fotos ', fileName: 'x.zip', contentType: '' }),
      ),
    ).toBe('Fotos');
  });

  it('no deja cargar los poderes unificados', () => {
    expect(() => assertCanAdd(Type.ProxiesMerged, [], pdf())).toThrow(
      BadRequestException,
    );
  });
});

describe('missingRequired', () => {
  it('lista los obligatorios faltantes', () => {
    expect(missingRequired([Type.Convocation, Type.Proxy])).toEqual([
      'Matriz listado de asistencia',
      'Acta de asamblea',
    ]);
  });

  it('está vacío con los tres obligatorios', () => {
    expect(
      missingRequired([Type.Convocation, Type.Attendance, Type.Minutes]),
    ).toEqual([]);
  });
});
