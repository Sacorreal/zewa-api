import { assertFileAllowed } from '../../utils/files/file-rules';
import { ASSEMBLY_PROXY_RULE } from './assembly-proxy-rules';

describe('ASSEMBLY_PROXY_RULE', () => {
  const pdf = { fileName: 'poder.pdf', contentType: 'application/pdf' };

  it('acepta un PDF y rechaza otros formatos', () => {
    expect(() =>
      assertFileAllowed(ASSEMBLY_PROXY_RULE, { ...pdf, sizeBytes: 1024 }),
    ).not.toThrow();
    expect(() =>
      assertFileAllowed(ASSEMBLY_PROXY_RULE, {
        fileName: 'poder.docx',
        contentType: 'application/msword',
        sizeBytes: 1024,
      }),
    ).toThrow('solo admite PDF');
  });

  it('rechaza poderes de más de 20 MB', () => {
    expect(() =>
      assertFileAllowed(ASSEMBLY_PROXY_RULE, {
        ...pdf,
        sizeBytes: 21 * 1024 ** 2,
      }),
    ).toThrow('20 MB');
  });
});
